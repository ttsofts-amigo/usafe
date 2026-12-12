// Hàm này được Chrome chèn vào trang (chỉ khung chính) khi bạn bấm "Điền".
// Nó phải tự chứa mọi thứ, không dùng biến bên ngoài.
export type FillResult = "filled" | "username-only" | "password-only" | "no-fields" | "wrong-site";

export function fillCredentials(expectedHost: string, username: string, password: string): FillResult {
  // Trang có thể đã chuyển sang địa chỉ khác giữa lúc bạn bấm và lúc điền.
  if (location.hostname.toLowerCase() !== expectedHost) return "wrong-site";

  const visible = (el: HTMLInputElement) => {
    if (el.disabled || el.readOnly) return false;
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return (r.width > 0 || r.height > 0) && st.visibility !== "hidden" && st.display !== "none";
  };

  const setValue = (el: HTMLInputElement, value: string) => {
    el.focus();
    // Dùng setter gốc để các trang dùng React/Vue nhận được giá trị mới.
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const inputs = Array.from(document.querySelectorAll("input")).filter(visible);
  const pw = inputs.find((i) => i.type === "password" && i.autocomplete !== "new-password") ?? inputs.find((i) => i.type === "password");
  const isUserField = (i: HTMLInputElement) =>
    ["text", "email", "tel", ""].includes(i.type) &&
    (i.autocomplete === "username" || i.type === "email" || /user|login|email|account|tài khoản/i.test(`${i.name} ${i.id} ${i.placeholder} ${i.getAttribute("aria-label") ?? ""}`));

  let user: HTMLInputElement | undefined;
  if (pw) {
    // Ô tên đăng nhập: ô chữ hiện gần nhất đứng trước ô mật khẩu, ưu tiên trong cùng form.
    const before = inputs.slice(0, inputs.indexOf(pw)).filter((i) => ["text", "email", "tel", ""].includes(i.type));
    const sameForm = before.filter((i) => i.form === pw.form);
    const candidates = sameForm.length ? sameForm : before;
    user = [...candidates].reverse().find((i) => i.autocomplete === "username" || i.type === "email") ??
      candidates[candidates.length - 1];
  } else {
    user = inputs.find(isUserField);
  }

  if (user && username) setValue(user, username);
  if (pw && password) setValue(pw, password);
  if (pw && user && username) return "filled";
  if (pw) return "password-only";
  if (user && username) return "username-only";
  return "no-fields";
}
