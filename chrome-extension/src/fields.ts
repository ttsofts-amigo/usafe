// Nhận ra các ô đăng nhập trên trang. Dùng chung cho phần bắt đăng nhập và phần gợi ý điền.

export const visible = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
};

/** Mọi ô input dưới root, kể cả trong shadow DOM mở (nhiều trang dựng form bằng web component). */
export function deepInputs(root: ParentNode): HTMLInputElement[] {
  const out: HTMLInputElement[] = [];
  const walk = (r: ParentNode) => {
    for (const el of Array.from(r.querySelectorAll("*"))) {
      if (el instanceof HTMLInputElement) out.push(el);
      const sr = (el as HTMLElement).shadowRoot;
      if (sr) walk(sr);
    }
  };
  walk(root);
  return out;
}

export const TEXTISH = ["text", "email", "tel", ""];
export const USER_HINT = /user|login|email|e-mail|account|phone|mobile|identifier|tài khoản|tên đăng nhập|điện thoại|sđt/i;
const hints = (i: HTMLInputElement) => `${i.name} ${i.id} ${i.placeholder} ${i.getAttribute("aria-label") ?? ""}`;

/** Ô có vẻ là ô tên đăng nhập / email. */
export const isUserField = (i: HTMLInputElement) =>
  TEXTISH.includes(i.type) && (/username|email/.test(i.autocomplete) || i.type === "email" || USER_HINT.test(hints(i)));

/** Ô nhập mã 2FA. */
export const isOtpField = (i: HTMLInputElement) =>
  ["text", "tel", "number", ""].includes(i.type) && (i.autocomplete === "one-time-code" ||
    /otp|one.?time|2fa|totp|mfa|two.?factor|verification.?code|auth.?code|security.?code|mã xác (thực|minh)|authenticator/i.test(hints(i)));

