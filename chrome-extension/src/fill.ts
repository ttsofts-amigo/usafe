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

/** Điền thẻ thanh toán. Chạy trong mọi khung của tab (cổng thanh toán hay nằm trong iframe),
 *  nhưng chỉ điền khi trang chính đúng là trang người dùng đang mở. Tự chứa, không dùng biến bên ngoài. */
export function fillCard(expectedTopHost: string, card: { holder: string; number: string; expiry: string; cvv: string }): boolean {
  const ancestors = (location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins;
  const top = ancestors && ancestors.length ? new URL(ancestors[ancestors.length - 1]).hostname : location.hostname;
  if (top.toLowerCase() !== expectedTopHost) return false;

  const visible = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const st = getComputedStyle(el);
    return (r.width > 0 || r.height > 0) && st.visibility !== "hidden" && st.display !== "none";
  };
  const fields = Array.from(document.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input, select"))
    .filter((el) => !el.disabled && visible(el) && !(el instanceof HTMLInputElement && (el.readOnly || ["hidden", "checkbox", "radio", "submit", "button", "password"].includes(el.type) && !/cvc|cvv|csc/i.test(el.name + el.id))));
  const label = (el: HTMLElement) => `${el.getAttribute("autocomplete") ?? ""} ${el.getAttribute("name") ?? ""} ${el.id} ${el.getAttribute("placeholder") ?? ""} ${el.getAttribute("aria-label") ?? ""}`.toLowerCase();
  const find = (ac: string, re: RegExp) => fields.find((el) => (el.getAttribute("autocomplete") ?? "").toLowerCase().split(/\s+/).includes(ac)) ?? fields.find((el) => re.test(label(el)));

  const set = (el: HTMLInputElement | HTMLSelectElement | undefined, value: string) => {
    if (!el || !value) return false;
    if (el instanceof HTMLSelectElement) {
      const opt = Array.from(el.options).find((o) => o.value === value || o.value === String(Number(value)) || o.text.trim() === value || o.text.trim() === String(Number(value)) || o.value.endsWith(value) && value.length >= 2);
      if (!opt) return false;
      el.value = opt.value;
    } else {
      el.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (setter) setter.call(el, value); else el.value = value;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  };

  const [mm = "", yy = ""] = card.expiry.split(/\D+/);
  const number = find("cc-number", /card.?num|cardnumber|cc-?num|số thẻ|so-the/);
  const filled = set(number as HTMLInputElement | undefined, card.number);
  set(find("cc-name", /name.?on.?card|card.?holder|cc-?name|tên chủ thẻ/), card.holder);
  const exp = find("cc-exp", /^(?!.*(month|year|mm|yy)).*(exp|hết hạn)/);
  if (exp && !(exp instanceof HTMLSelectElement)) set(exp, `${mm}/${yy}`);
  else {
    set(find("cc-exp-month", /exp.*(month|mm)|month/), mm);
    const year = find("cc-exp-year", /exp.*(year|yy)|year/);
    set(year, year instanceof HTMLSelectElement || (year as HTMLInputElement | undefined)?.maxLength === 4 ? `20${yy}` : yy);
  }
  set(find("cc-csc", /cvc|cvv|csc|security.?code|mã bảo mật/), card.cvv);
  return filled;
}
