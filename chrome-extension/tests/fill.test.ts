// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { fillCard, fillCredentials } from "../src/fill";

// jsdom không tính kích thước; coi mọi ô đang hiện là có kích thước.
HTMLElement.prototype.getBoundingClientRect = function () {
  return { width: 100, height: 20, x: 0, y: 0, top: 0, left: 0, right: 100, bottom: 20, toJSON() {} } as DOMRect;
};

const host = () => location.hostname; // jsdom mặc định "localhost"

describe("điền mật khẩu vào trang", () => {
  beforeEach(() => { document.body.innerHTML = ""; });

  it("điền cả tên đăng nhập và mật khẩu, phát sự kiện input", () => {
    document.body.innerHTML = `<form><input id="q" type="search"><input id="u" name="email" type="email"><input id="p" type="password"></form>`;
    let events = 0;
    document.getElementById("p")!.addEventListener("input", () => events++);
    expect(fillCredentials(host(), "andy@example.com", "secret")).toBe("filled");
    expect((document.getElementById("u") as HTMLInputElement).value).toBe("andy@example.com");
    expect((document.getElementById("p") as HTMLInputElement).value).toBe("secret");
    expect((document.getElementById("q") as HTMLInputElement).value).toBe("");
    expect(events).toBe(1);
  });

  it("chọn ô tên đăng nhập gần ô mật khẩu nhất, bỏ qua ô ẩn", () => {
    document.body.innerHTML = `
      <input id="news" type="text" name="newsletter">
      <form><input id="hidden" type="text" style="display:none"><input id="u" type="text" name="login"><input id="p" type="password"></form>`;
    expect(fillCredentials(host(), "andy", "pw")).toBe("filled");
    expect((document.getElementById("u") as HTMLInputElement).value).toBe("andy");
    expect((document.getElementById("hidden") as HTMLInputElement).value).toBe("");
    expect((document.getElementById("news") as HTMLInputElement).value).toBe("");
  });

  it("trang đăng nhập hai bước: chỉ có ô tên", () => {
    document.body.innerHTML = `<form><input id="u" type="email" autocomplete="username"></form>`;
    expect(fillCredentials(host(), "andy@example.com", "pw")).toBe("username-only");
    expect((document.getElementById("u") as HTMLInputElement).value).toBe("andy@example.com");
  });

  it("không điền nếu trang đã đổi sang tên miền khác", () => {
    document.body.innerHTML = `<input id="u" type="email"><input id="p" type="password">`;
    expect(fillCredentials("bank.example", "andy", "pw")).toBe("wrong-site");
    expect((document.getElementById("p") as HTMLInputElement).value).toBe("");
  });

  it("không có ô nào thì báo", () => {
    document.body.innerHTML = `<p>Xin chào</p>`;
    expect(fillCredentials(host(), "andy", "pw")).toBe("no-fields");
  });
});

describe("điền thẻ thanh toán", () => {
  const card = { holder: "NGUYEN VAN MINH", number: "4111111111111111", expiry: "04/29", cvv: "123" };
  beforeEach(() => { document.body.innerHTML = ""; });

  it("điền theo autocomplete, tháng/năm tách riêng", () => {
    document.body.innerHTML = `<form>
      <input id="n" autocomplete="cc-name"><input id="c" autocomplete="cc-number">
      <select id="m" autocomplete="cc-exp-month"><option value="">--</option><option value="04">04</option></select>
      <input id="y" autocomplete="cc-exp-year"><input id="v" type="password" name="cvc"></form>`;
    expect(fillCard(host(), card)).toBe(true);
    const v = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
    expect([v("n"), v("c"), v("m"), v("v")]).toEqual(["NGUYEN VAN MINH", "4111111111111111", "04", "123"]);
    expect(["29", "2029"]).toContain(v("y"));
  });

  it("không điền khi trang khác tên miền", () => {
    document.body.innerHTML = `<input autocomplete="cc-number">`;
    expect(fillCard("evil.example", card)).toBe(false);
  });
});
