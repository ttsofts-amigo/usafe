// Content script: chạy trên mọi trang để hỏi lưu mật khẩu khi bạn đăng nhập, và gợi ý điền khi bạn quay lại.
// Chỉ đọc các ô đăng nhập (tên đăng nhập, mật khẩu); không đọc nội dung khác của trang.
// Mật khẩu được gửi cho phần nền của uSafe (trong Chrome), không gửi ra ngoài.
import { t } from "./i18n";
import { startInline } from "./inline";
import { deepInputs, isUserField, TEXTISH, USER_HINT } from "./fields";
export { deepInputs, isOtpField, isUserField } from "./fields";

export interface CaptureMessage { type: "login-submitted"; username: string; password: string }
export interface PromptInfo { kind: "new" | "update" | "locked"; host: string; title: string }

/** Tìm tên đăng nhập và mật khẩu trong form (hoặc cả trang nếu không có form). */
export function readCredentials(root: ParentNode): { username: string; password: string } | null {
  const inputs = deepInputs(root);
  const pws = inputs.filter((i) => i.type === "password" && i.value);
  if (!pws.length) return null;
  // Form đổi mật khẩu: mật khẩu mới thường là ô "new-password", hoặc hai ô cuối trùng nhau.
  const fresh = pws.filter((i) => i.autocomplete === "new-password");
  const password = (fresh.length ? fresh[fresh.length - 1] : pws.length >= 2 && pws[pws.length - 1].value === pws[pws.length - 2].value
    ? pws[pws.length - 1] : pws[0]).value;
  const before = inputs.slice(0, inputs.indexOf(pws[0])).filter((i) => TEXTISH.includes(i.type) && i.value.trim());
  const user = [...before].reverse().find((i) => i.autocomplete === "username" || i.type === "email" || USER_HINT.test(`${i.name} ${i.id}`))
    ?? before[before.length - 1]
    ?? inputs.find((i) => i.autocomplete === "username" && i.value.trim());
  return { username: user?.value.trim() ?? "", password };
}

/** Phạm vi để tìm các ô cùng nhóm với một ô: form của nó, hoặc shadow root / cả trang. */
const scopeOf = (el: HTMLInputElement): ParentNode => el.form ?? (el.getRootNode() as ParentNode);

const targetInput = (e: Event) => {
  const t = e.composedPath()[0];
  return t instanceof HTMLInputElement ? t : null;
};

// ---------- Bắt đăng nhập ----------
// Không chỉ dựa vào sự kiện submit: nhiều trang đăng nhập bằng JavaScript, nút là thẻ <a> hay <div>,
// xoá ô mật khẩu trước khi chuyển trang, hoặc tách tên đăng nhập và mật khẩu ra hai bước.
// Vì vậy uSafe nhớ lần nhập gần nhất trên trang, và gửi khi thấy dấu hiệu đăng nhập.
let typed: { username: string; password: string } | null = null;
let typedUser = "";
let lastSent = "";
let lastUserSent = "";

function flush() {
  if (!typed?.password) return;
  const cred = { username: typed.username || typedUser, password: typed.password };
  const sig = `${cred.username}\u0000${cred.password}`;
  if (sig === lastSent) return;
  lastSent = sig;
  const msg: CaptureMessage = { type: "login-submitted", ...cred };
  chrome.runtime.sendMessage(msg).catch(() => {});
}

function sendUsername() {
  if (!typedUser || typed?.password || typedUser === lastUserSent) return;
  lastUserSent = typedUser;
  chrome.runtime.sendMessage({ type: "username-seen", username: typedUser }).catch(() => {});
}

function noteInput(el: HTMLInputElement) {
  if (el.type === "password") {
    const cred = readCredentials(scopeOf(el));
    if (cred) typed = { username: cred.username || typedUser, password: cred.password };
    else if (!el.value) typed = null;
  } else if (isUserField(el) && el.value.trim()) {
    typedUser = el.value.trim();
    if (typed && !typed.username) typed.username = typedUser;
  }
}

const TOGGLE = /show|hide|toggle|reveal|eye|visib|hiện|ẩn|xem mật khẩu/i;

function listen() {
  const onInput = (e: Event) => { const el = targetInput(e); if (el && e.isTrusted) noteInput(el); };
  document.addEventListener("input", onInput, true);
  document.addEventListener("change", onInput, true);
  // Gửi form thật.
  document.addEventListener("submit", (e) => {
    const cred = readCredentials(e.target as HTMLFormElement);
    if (cred) typed = { username: cred.username || typedUser, password: cred.password };
    if (typed) flush(); else sendUsername();
  }, true);
  // Bấm nút (kể cả thẻ <a>, <div role=button>…). Bỏ qua nút hiện/ẩn mật khẩu.
  document.addEventListener("click", (e) => {
    if (!e.isTrusted) return;
    const el = e.composedPath()[0];
    if (!(el instanceof Element)) return;
    const b = el.closest("button, input[type=submit], input[type=button], input[type=image], a, [role=button], [role=link]")
      ?? (getComputedStyle(el).cursor === "pointer" ? el : null);
    if (!b || b instanceof HTMLInputElement && !["submit", "button", "image"].includes(b.type)) return;
    if (TOGGLE.test(`${b.getAttribute("aria-label") ?? ""} ${b.getAttribute("title") ?? ""} ${b.className} ${b.id}`)) return;
    if (typed) flush(); else sendUsername();
  }, true);
  document.addEventListener("keydown", (e) => {
    const el = targetInput(e);
    if (e.key !== "Enter" || !el || !e.isTrusted) return;
    noteInput(el);
    if (typed) flush(); else if (isUserField(el)) sendUsername();
  }, true);
  // Trang chuyển đi (kể cả khi trang tự xoá ô mật khẩu trước đó).
  addEventListener("pagehide", () => flush());
}

// ---------- Banner hỏi lưu (trong shadow DOM đóng, trang web không đọc được) ----------
let host: HTMLElement | null = null;

function showPrompt(p: PromptInfo) {
  host?.remove();
  host = document.createElement("usafe-prompt");
  const root = host.attachShadow({ mode: "closed" });
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const style = document.createElement("style");
  style.textContent = `
    :host { all: initial; position: fixed; top: 16px; right: 16px; z-index: 2147483647; }
    .box { font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; width: 380px; max-width: calc(100vw - 32px); box-sizing: border-box; padding: 14px;
      border-radius: 12px; box-shadow: 0 8px 28px rgba(0,0,0,.25); background: ${dark ? "#1c1c1e" : "#fff"};
      color: ${dark ? "#f2f2f7" : "#1d1d1f"}; border: 1px solid ${dark ? "#3a3a3c" : "#e3e3e8"}; }
    .head { display: flex; gap: 8px; align-items: center; font-weight: 600; margin-bottom: 10px; }
    .logo { width: 22px; height: 22px; border-radius: 6px; background: #2f6fde; color: #fff; display: grid; place-items: center; font-size: 13px; }
    .actions { display: flex; gap: 6px; align-items: center; margin-top: 12px; }
    .actions .link { margin-right: auto; font-size: 12px; }
    button { font: inherit; border-radius: 8px; padding: 6px 10px; cursor: pointer; border: 1px solid ${dark ? "#3a3a3c" : "#e3e3e8"};
      background: ${dark ? "#2c2c2e" : "#f6f6f8"}; color: inherit; }
    button.primary { background: #2f6fde; border-color: #2f6fde; color: #fff; font-weight: 600; }
    button.link { border: 0; background: none; color: ${dark ? "#a1a1a6" : "#6e6e73"}; padding: 6px 4px; }`;
  const box = document.createElement("div");
  box.className = "box";
  box.setAttribute("role", "dialog");
  const head = document.createElement("div");
  head.className = "head";
  const logo = document.createElement("span");
  logo.className = "logo";
  logo.textContent = "u";
  const text = document.createElement("span");
  text.textContent = p.kind === "update" ? t().captureUpdateTitle(p.title) : p.kind === "new" ? t().captureNewTitle(p.host) : t().captureLocked(p.host);
  head.append(logo, text);
  const actions = document.createElement("div");
  actions.className = "actions";
  const button = (label: string, cls: string, decision: string) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.className = cls;
    b.addEventListener("click", async () => {
      host?.remove();
      host = null;
      const r = await chrome.runtime.sendMessage({ type: "capture-decision", decision }).catch(() => null) as { ok?: boolean; kind?: string } | null;
      if (r?.ok && decision === "save") toastInPage(r.kind === "update" ? t().captureUpdated : t().captureSaved);
    });
    return b;
  };
  actions.append(button(t().captureNever, "link", "never"), button(t().captureNotNow, "", "dismiss"));
  if (p.kind !== "locked") actions.append(button(p.kind === "update" ? t().captureUpdate : t().captureSave, "primary", "save"));
  else {
    // Kho đang khoá: mở popup để nhập master password, uSafe lưu ngay sau khi mở khoá.
    const b = document.createElement("button");
    b.textContent = t().captureUnlockSave;
    b.className = "primary";
    b.addEventListener("click", async (e) => {
      if (!e.isTrusted) return;
      const ok = await chrome.runtime.sendMessage({ type: "capture-unlock-save" }).catch(() => false);
      if (ok) { host?.remove(); host = null; }
      else { text.textContent = t().captureUseToolbar(p.host); b.remove(); }
    });
    actions.append(b);
  }
  box.append(head, actions);
  root.append(style, box);
  document.documentElement.append(host);
}

function toastInPage(msg: string) {
  const el = document.createElement("usafe-toast");
  const root = el.attachShadow({ mode: "closed" });
  const s = document.createElement("div");
  s.textContent = msg;
  s.setAttribute("style", "all:initial;position:fixed;top:16px;right:16px;z-index:2147483647;font:13px system-ui,sans-serif;background:#1d1d1f;color:#fff;padding:8px 12px;border-radius:8px");
  root.append(s);
  document.documentElement.append(el);
  setTimeout(() => el.remove(), 2500);
}

// Chạy khi được Chrome chèn vào trang (không chạy trong môi trường test).
if (typeof chrome !== "undefined" && chrome.runtime?.id && typeof document !== "undefined" && !(globalThis as { __USAFE_TEST__?: boolean }).__USAFE_TEST__) {
  listen();
  startInline();
  if (window === window.top) {
    chrome.runtime.onMessage.addListener((msg, sender) => {
      if (sender.id === chrome.runtime.id && msg?.type === "show-prompt" && msg.prompt) showPrompt(msg.prompt as PromptInfo);
    });
    // Đăng nhập xong trang thường chuyển sang trang khác: hỏi nền xem còn lời hỏi lưu nào cho tab này không.
    // Hỏi thêm một lần sau đó, phòng khi trang cũ chưa kịp báo xong.
    const ask = () => chrome.runtime.sendMessage({ type: "capture-pending" }).then((p: PromptInfo | null) => p && showPrompt(p), () => {});
    void ask();
    setTimeout(() => { if (!host) void ask(); }, 1500);
  }
}
