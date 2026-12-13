// Một lần khi mở trang: chữ thật của mục mật khẩu "xáo" dần thành chuỗi đã mã hoá mà máy chủ nhận.
// Không chạy khi máy đặt giảm chuyển động; khi đó (hoặc khi tắt JavaScript) chuỗi mã hoá hiện sẵn.
(() => {
  const el = document.querySelector("[data-cipher]");
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const target = el.textContent.trim();
  const plain = el.getAttribute("data-plain") || "";
  const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const start = plain.padEnd(target.length, " ").slice(0, target.length);
  const order = [...target].map((_, i) => i).sort(() => Math.random() - 0.5);
  const settleAt = new Array(target.length);
  order.forEach((idx, n) => { settleAt[idx] = n / target.length; });
  const DURATION = 1600;
  const DELAY = 600;
  let t0 = null;
  el.textContent = start;
  const frame = (now) => {
    t0 ??= now;
    const p = Math.min(1, Math.max(0, (now - t0 - DELAY) / DURATION));
    let out = "";
    for (let i = 0; i < target.length; i++) {
      const s = settleAt[i];
      if (p >= s + 0.12) out += target[i];
      else if (p >= s) out += B64[(Math.random() * 64) | 0];
      else out += start[i];
    }
    el.textContent = out;
    if (p < 1) requestAnimationFrame(frame);
    else el.textContent = target;
  };
  requestAnimationFrame(frame);
})();
