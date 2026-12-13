// Content script: chạy trên mọi trang (khung chính) để hỏi lưu mật khẩu khi bạn đăng nhập.
// Chỉ đọc ô mật khẩu ngay lúc bạn gửi form đăng nhập; không đọc nội dung khác của trang.
// Mật khẩu được gửi cho phần nền của uSafe (trong Chrome), không gửi ra ngoài.
import { t } from "./i18n";

export interface CaptureMessage { type: "login-submitted"; username: string; password: string }
export interface PromptInfo { kind: "new" | "update" | "locked"; host: string; title: string }

const visible = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};

/** Tìm tên đăng nhập và mật khẩu trong form (hoặc cả trang nếu không có form). */
export function readCredentials(root: ParentNode): { username: string; password: string } | null {
  const inputs = Array.from(root.querySelectorAll("input"));
  const pws = inputs.filter((i) => i.type === "password" && i.value);
  if (!pws.length) return null;
  // Form đổi mật khẩu: mật khẩu mới thường là ô "new-password", hoặc hai ô cuối trùng nhau.
  const fresh = pws.filter((i) => i.autocomplete === "new-password");
  const password = (fresh.length ? fresh[fresh.length - 1] : pws.length >= 2 && pws[pws.length - 1].value === pws[pws.length - 2].value
    ? pws[pws.length - 1] : pws[0]).value;
  const before = inputs.slice(0, inputs.indexOf(pws[0])).filter((i) => ["text", "email", "tel", ""].includes(i.type) && i.value.trim());
  const user = [...before].reverse().find((i) => i.autocomplete === "username" || i.type === "email" || /user|login|email|account|tài khoản/i.test(`${i.name} ${i.id}`))
    ?? before[before.length - 1]
    ?? inputs.find((i) => i.autocomplete === "username" && i.value.trim());
  return { username: user?.value.trim() ?? "", password };
}

let lastSent = "";
function send(root: ParentNode) {
  const cred = readCredentials(root);
  if (!cred) return;
  const sig = `${cred.username}\u0000${cred.password}`;
  if (sig === lastSent) return;
  lastSent = sig;
  const msg: CaptureMessage = { type: "login-submitted", ...cred };
  chrome.runtime.sendMessage(msg).then((p: PromptInfo | null) => p && showPrompt(p), () => {});
}

function listen() {
  // Gửi form thật.
  document.addEventListener("submit", (e) => send(e.target as HTMLFormElement), true);
  // Trang dùng JavaScript (không gửi form): bấm nút hoặc Enter trong ô mật khẩu.
  document.addEventListener("click", (e) => {
    const b = (e.target as Element | null)?.closest?.("button, input[type=submit], input[type=button], [role=button]");
    if (!b) return;
    const form = b.closest("form");
    const scope: ParentNode = form ?? document;
    if (Array.from(scope.querySelectorAll<HTMLInputElement>("input[type=password]")).some((i) => i.value && visible(i))) send(scope);
  }, true);
  document.addEventListener("keydown", (e) => {
    const el = e.target as HTMLInputElement | null;
    if (e.key === "Enter" && el?.type === "password" && el.value) send(el.form ?? document);
  }, true);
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
  // Đăng nhập xong trang thường chuyển sang trang khác: hỏi nền xem còn lời hỏi lưu nào cho tab này không.
  chrome.runtime.sendMessage({ type: "capture-pending" }).then((p: PromptInfo | null) => p && showPrompt(p), () => {});
}
