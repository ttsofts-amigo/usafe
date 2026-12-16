// Gợi ý điền trên trang: khi bạn bấm vào ô tên đăng nhập, mật khẩu hoặc mã 2FA, uSafe hiện danh sách
// tài khoản đã lưu cho trang này ngay dưới ô. Chọn một tài khoản thì mới điền.
// Danh sách nằm trong shadow DOM đóng nên trang web không đọc được; mật khẩu chỉ được gửi tới trang
// khi bạn bấm chọn (sự kiện thật từ người dùng, trang không giả lập được).
import { deepInputs, isOtpField, isUserField, visible } from "./fields";
import { t } from "./i18n";
import type { FillOption, FillOptions } from "./inlineBg";

type Kind = "login" | "otp";

let host: HTMLElement | null = null;
let field: HTMLInputElement | null = null;
const dismissed = new WeakSet<HTMLInputElement>();

function kindOf(el: HTMLInputElement): Kind | null {
  if (el.disabled || el.readOnly) return null;
  if (el.type === "password") return "login";
  if (isOtpField(el)) return "otp";
  if (isUserField(el)) return "login";
  return null;
}

function close() {
  host?.remove();
  host = null;
  field = null;
}

function place() {
  if (!host || !field) return;
  if (!field.isConnected || !visible(field)) return close();
  const r = field.getBoundingClientRect();
  const below = innerHeight - r.bottom >= 160 || r.top < 160;
  host.style.setProperty("left", `${Math.max(4, Math.min(r.left, innerWidth - 324))}px`, "important");
  host.style.setProperty("top", below ? `${r.bottom + 4}px` : `${Math.max(4, r.top - 4)}px`, "important");
  host.style.setProperty("transform", below ? "none" : "translateY(-100%)", "important");
}

const setValue = (el: HTMLInputElement, value: string) => {
  el.focus();
  // Dùng setter gốc để các trang dùng React/Vue nhận được giá trị mới.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  el.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
};

/** Điền tài khoản vào nhóm ô của ô đang chọn. */
export function fillLogin(from: HTMLInputElement, username: string, password: string) {
  const scope = from.form ?? (from.getRootNode() as ParentNode);
  const inputs = deepInputs(scope).filter((i) => visible(i) && !i.disabled && !i.readOnly);
  const pw = from.type === "password" ? from
    : inputs.find((i) => i.type === "password" && i.autocomplete !== "new-password") ?? inputs.find((i) => i.type === "password");
  let user: HTMLInputElement | undefined;
  if (from.type !== "password") user = from;
  else {
    const before = inputs.slice(0, inputs.indexOf(pw!)).filter((i) => ["text", "email", "tel", ""].includes(i.type));
    user = [...before].reverse().find((i) => isUserField(i)) ?? before[before.length - 1];
  }
  if (user && username) setValue(user, username);
  if (pw && password) setValue(pw, password);
  (pw ?? user)?.focus();
}

// Ngay sau khi điền, con trỏ chuyển sang ô mật khẩu: không mở lại danh sách lúc đó.
let quietUntil = 0;

async function choose(el: HTMLInputElement, kind: Kind, id: string) {
  close();
  quietUntil = Date.now() + 1500;
  const r = await chrome.runtime.sendMessage({ type: "fill-request", id, otp: kind === "otp" }).catch(() => null) as
    { username?: string; password?: string; code?: string } | null;
  if (!r) return;
  quietUntil = Date.now() + 1500;
  if (kind === "otp" && r.code) setValue(el, r.code);
  else if (kind === "login") fillLogin(el, r.username ?? "", r.password ?? "");
}

const STYLE = (dark: boolean) => `
  :host { all: initial; }
  .box { font: 13px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; width: 320px; max-width: calc(100vw - 8px); box-sizing: border-box;
    border-radius: 10px; box-shadow: 0 6px 24px rgba(0,0,0,.22); overflow: hidden;
    background: ${dark ? "#1c1c1e" : "#fff"}; color: ${dark ? "#f2f2f7" : "#1d1d1f"}; border: 1px solid ${dark ? "#3a3a3c" : "#e3e3e8"}; }
  .head { display: flex; align-items: center; gap: 6px; padding: 6px 8px 4px 10px; font-size: 11px; font-weight: 600; color: ${dark ? "#a1a1a6" : "#6e6e73"}; }
  .logo { width: 16px; height: 16px; border-radius: 4px; background: #2f6fde; color: #fff; display: grid; place-items: center; font-size: 10px; }
  .x { margin-left: auto; border: 0; background: none; color: inherit; cursor: pointer; font: inherit; font-size: 14px; padding: 0 4px; }
  .list { max-height: 220px; overflow-y: auto; padding-bottom: 4px; }
  .row { display: block; width: 100%; text-align: left; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; padding: 7px 10px; }
  .row:hover, .row:focus { background: ${dark ? "#2c2c2e" : "#f0f4fd"}; outline: none; }
  .t { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .u { color: ${dark ? "#a1a1a6" : "#6e6e73"}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .msg { padding: 7px 10px 9px; color: ${dark ? "#a1a1a6" : "#6e6e73"}; }`;

function show(el: HTMLInputElement, kind: Kind, opts: Exclude<FillOptions, null>) {
  close();
  field = el;
  host = document.createElement("usafe-fill");
  host.style.setProperty("position", "fixed", "important");
  host.style.setProperty("z-index", "2147483647", "important");
  const root = host.attachShadow({ mode: "closed" });
  const style = document.createElement("style");
  style.textContent = STYLE(matchMedia("(prefers-color-scheme: dark)").matches);
  const box = document.createElement("div");
  box.className = "box";
  box.setAttribute("role", "listbox");
  // Giữ con trỏ trong ô của trang khi bấm vào danh sách.
  box.addEventListener("mousedown", (e) => e.preventDefault());

  const head = document.createElement("div");
  head.className = "head";
  const logo = document.createElement("span");
  logo.className = "logo";
  logo.textContent = "u";
  const name = document.createElement("span");
  name.textContent = "uSafe";
  const x = document.createElement("button");
  x.className = "x";
  x.textContent = "×";
  x.title = t().inlineClose;
  x.addEventListener("click", () => { dismissed.add(el); close(); });
  head.append(logo, name, x);
  box.append(head);

  const list = document.createElement("div");
  list.className = "list";
  if ("locked" in opts) {
    const row = document.createElement("button");
    row.className = "row";
    row.textContent = t().inlineLocked;
    row.addEventListener("click", async (e) => {
      if (!e.isTrusted) return;
      const ok = await chrome.runtime.sendMessage({ type: "open-popup" }).catch(() => false);
      if (!ok) {
        const msg = document.createElement("div");
        msg.className = "msg";
        msg.textContent = t().inlineUseToolbar;
        row.replaceWith(msg);
      } else close();
    });
    list.append(row);
  } else {
    for (const o of opts.items as FillOption[]) {
      const row = document.createElement("button");
      row.className = "row";
      row.setAttribute("role", "option");
      const title = document.createElement("div");
      title.className = "t";
      title.textContent = kind === "otp" ? `${t().inlineFillCode} · ${o.title}` : o.title;
      const user = document.createElement("div");
      user.className = "u";
      user.textContent = o.username || t().inlineNoUser;
      row.append(title, user);
      row.addEventListener("click", (e) => { if (e.isTrusted) void choose(el, kind, o.id); });
      list.append(row);
    }
  }
  box.append(list);
  root.append(style, box);
  document.documentElement.append(host);
  place();
}

let seq = 0;
async function offer(el: HTMLInputElement) {
  if (dismissed.has(el) || (field === el && host) || Date.now() < quietUntil) return;
  const kind = kindOf(el);
  if (!kind) return;
  const mine = ++seq;
  const opts = await chrome.runtime.sendMessage({ type: "fill-options", otp: kind === "otp" }).catch(() => null) as FillOptions;
  if (mine !== seq || !opts || document.activeElement === null) return;
  if (deepActive() !== el) return;
  // Khi kho đang khoá chỉ nhắc ở ô mật khẩu, để không làm phiền ở mọi ô email.
  if ("locked" in opts ? el.type !== "password" : !opts.items.length) return;
  show(el, kind, opts);
}

/** Ô đang được chọn, kể cả khi nằm trong shadow DOM. */
function deepActive(): Element | null {
  let a: Element | null = document.activeElement;
  while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
  return a;
}

export function startInline() {
  document.addEventListener("focusin", (e) => {
    const el = e.composedPath()[0];
    if (el instanceof HTMLInputElement) void offer(el);
    else if (!(el instanceof Node && host?.contains(el))) close();
  }, true);
  // Bấm lại vào ô đang chọn (sau khi đóng danh sách hoặc vừa mở khoá) thì hiện lại.
  document.addEventListener("click", (e) => {
    const el = e.composedPath()[0];
    if (e.isTrusted && el instanceof HTMLInputElement && el !== field) { dismissed.delete(el); void offer(el); }
  }, true);
  document.addEventListener("focusout", () => setTimeout(() => {
    const a = deepActive();
    if (host && a !== field && !(a && host.contains(a))) close();
  }, 150), true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && host) { if (field) dismissed.add(field); close(); } }, true);
  // Khi bạn gõ, danh sách đóng lại để không che chữ.
  document.addEventListener("input", (e) => { if (e.isTrusted && e.composedPath()[0] === field) close(); }, true);
  addEventListener("scroll", place, true);
  addEventListener("resize", place);
  // Trang tự đặt con trỏ vào ô đăng nhập ngay khi mở.
  const a = deepActive();
  if (a instanceof HTMLInputElement) void offer(a);
}
