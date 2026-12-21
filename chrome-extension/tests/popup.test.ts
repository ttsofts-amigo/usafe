// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeChrome } from "./fakeChrome";

// Tăng tốc test: dùng tham số Argon2id nhỏ thay cho mặc định 64 MiB.
vi.mock("../src/core/crypto", async (orig) => {
  const m: any = await orig();
  return { ...m, DEFAULT_KDF: { memoryKiB: 19456, iterations: 2, parallelism: 1 } };
});

const tick = () => new Promise((r) => setTimeout(r, 0));
async function until<T>(fn: () => T | null | undefined | false, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("hết giờ chờ: " + document.body.textContent);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const byText = (sel: string, text: string) =>
  [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.textContent?.trim() === text);
const inputs = () => [...document.querySelectorAll<HTMLInputElement>("input, textarea")];
const submit = () => document.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));

async function openPopup(fake: ReturnType<typeof makeFakeChrome>) {
  (globalThis as any).chrome = fake.chrome;
  document.body.innerHTML = `<main id="app"></main>`;
  vi.resetModules();
  await import("../src/popup");
  await tick();
}

// Màn hình đầu mặc định là tạo tài khoản; chuyển sang "chỉ dùng trên máy này".
async function chooseLocalOnly() {
  await until(() => byText("h1", "Chào mừng đến với uSafe"));
  document.querySelectorAll<HTMLButtonElement>("button.choice")[0].click();
  await until(() => byText("h1", "Tạo kho mật khẩu"));
}

describe("popup", () => {
  beforeEach(() => {
    Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
    (globalThis as any).confirm = () => true;
  });

  it("Chrome dùng tiếng Anh thì giao diện bằng tiếng Anh", async () => {
    const fake = makeFakeChrome("https://accounts.example.com/login", "en-US");
    await openPopup(fake);
    await until(() => byText("h1", "Welcome to uSafe"));
    expect(document.documentElement.lang).toBe("en");
    document.querySelectorAll<HTMLButtonElement>("button.choice")[0].click();
    await until(() => byText("h1", "Create your vault"));
    const [pw, pw2, ack] = inputs();
    pw.value = pw2.value = "a long sentence I remember";
    submit();
    await until(() => document.querySelector(".error")?.textContent === "Please tick the confirmation box above.");
    ack.checked = true;
    submit();
    await until(() => document.body.textContent?.includes("Your vault is empty"));
    byText("button", "+")!.click();
    await until(() => byText("h1", "Add entry"));
    const [, user, pass] = inputs();
    user.value = "andy";
    pass.value = "secret-1";
    submit();
    await until(() => document.body.textContent?.includes("For accounts.example.com"));
    (document.querySelector(".fill-row") as HTMLElement).click();
    await until(() => fake.scriptCalls.length);
  });

  it("Chrome dùng ngôn ngữ khác (không phải tiếng Việt) thì dùng tiếng Anh", async () => {
    await openPopup(makeFakeChrome("https://accounts.example.com/login", "fr"));
    await until(() => byText("h1", "Welcome to uSafe"));
  });

  it("tạo kho, thêm mục, điền vào đúng trang, khoá và mở lại", async () => {
    const fake = makeFakeChrome("https://accounts.example.com/login");

    // 1. Lần đầu: màn hình tạo kho
    await openPopup(fake);
    await chooseLocalOnly();
    const [pw, pw2, ack] = inputs();
    pw.value = "ngắn";
    pw2.value = "ngắn";
    submit();
    await until(() => document.querySelector(".error")?.textContent?.includes("ít nhất"));
    pw.value = pw2.value = "một câu dài dễ nhớ";
    ack.checked = true;
    submit();
    await until(() => document.body.textContent?.includes("Kho đang trống"));
    const stored: any = fake.local.vault;
    expect(stored.format).toBe("pmvault");
    expect(fake.session.vaultKey).toBeTruthy();
    // Mặc định "không bao giờ tự khoá": không hẹn giờ khoá, khoá kho được cất trên máy.
    expect(fake.alarms.autolock).toBeUndefined();
    expect(fake.local.keptKey).toBe(fake.session.vaultKey);

    // 2. Thêm mục cho trang đang mở (địa chỉ được điền sẵn)
    byText("button", "+")!.click();
    await until(() => byText("h1", "Thêm mục"));
    const [title, user, pass, urls] = inputs();
    expect(title.value).toBe("accounts.example.com");
    expect(urls.value).toBe("https://accounts.example.com");
    user.value = "andy";
    pass.value = "Mật-khẩu-bí-mật-1";
    submit();
    await until(() => document.body.textContent?.includes("Cho accounts.example.com"));
    expect(JSON.stringify(fake.local.vault)).not.toContain("Mật-khẩu-bí-mật-1"); // đã mã hoá
    expect(JSON.stringify(fake.local.vault)).not.toContain("andy");

    // 3. Bấm Điền: chèn script vào đúng tab, chỉ khung chính
    (document.querySelector(".fill-row") as HTMLElement).click();
    await until(() => fake.scriptCalls.length);
    const call = fake.scriptCalls[0];
    expect(call.target).toEqual({ tabId: 7, frameIds: [0] });
    expect(call.args).toEqual(["accounts.example.com", "andy", "Mật-khẩu-bí-mật-1"]);
    expect(call.func.name).toBe("fillCredentials");

    // 4. Khoá rồi mở lại popup: phải nhập master password
    byText("button", "🔒")!.click();
    await until(() => byText("h1", "uSafe đang khoá"));
    expect(fake.session.vaultKey).toBeUndefined();
    expect(fake.local.keptKey).toBeUndefined();
    await openPopup(fake);
    await until(() => byText("h1", "uSafe đang khoá"));
    inputs()[0].value = "sai mật khẩu";
    submit();
    await until(() => document.querySelector(".error")?.textContent === "Sai master password.");
    inputs()[0].value = "một câu dài dễ nhớ";
    submit();
    await until(() => document.body.textContent?.includes("tìm trong 1 mục"));

    // 5. Tắt Chrome rồi mở lại (bộ nhớ phiên mất): vẫn mở, không phải nhập master password.
    for (const k of Object.keys(fake.session)) delete fake.session[k];
    await openPopup(fake);
    await until(() => document.body.textContent?.includes("tìm trong 1 mục"));
  }, 30000);

  it("mục của trang khác không có nút Điền và không điền được", async () => {
    const fake = makeFakeChrome("https://github.com.evil.io/login");
    await openPopup(fake);
    await chooseLocalOnly();
    const [pw, pw2, ack] = inputs();
    pw.value = pw2.value = "một câu dài dễ nhớ";
    ack.checked = true;
    submit();
    await until(() => document.body.textContent?.includes("Kho đang trống"));
    byText("button", "+")!.click();
    await until(() => byText("h1", "Thêm mục"));
    const [title, , , urls] = inputs();
    title.value = "GitHub";
    urls.value = "github.com";
    submit();
    await until(() => document.body.textContent?.includes("Chưa có mục nào cho trang này"));
    expect(document.querySelector(".fill-row")).toBeNull();
  }, 30000);

  it("tự khoá khi đã quá thời gian", async () => {
    const fake = makeFakeChrome("https://example.com/");
    await openPopup(fake);
    await chooseLocalOnly();
    const [pw, pw2, ack] = inputs();
    pw.value = pw2.value = "một câu dài dễ nhớ";
    ack.checked = true;
    submit();
    await until(() => document.body.textContent?.includes("Kho đang trống"));
    fake.session.lockAt = Date.now() - 1;
    await openPopup(fake);
    await until(() => byText("h1", "uSafe đang khoá"));
    expect(fake.session.vaultKey).toBeUndefined();
  }, 30000);

  it("thêm thẻ thanh toán và ghi chú bảo mật; thẻ có nút điền và chép số", async () => {
    const fake = makeFakeChrome("https://shop.example.com/checkout");
    await openPopup(fake);
    await chooseLocalOnly();
    const [pw, pw2, ack] = inputs();
    pw.value = pw2.value = "một câu dài dễ nhớ";
    ack.checked = true;
    submit();
    await until(() => document.body.textContent?.includes("Kho đang trống"));
    byText("button", "+")!.click();
    await until(() => byText("h1", "Thêm mục"));
    const sel = document.querySelector("select")!;
    sel.value = "card";
    sel.dispatchEvent(new Event("change"));
    await until(() => document.body.textContent?.includes("Số thẻ"));
    const [title, holder, number, exp, cvv] = inputs();
    title.value = "Visa";
    holder.value = "MINH NGUYEN";
    number.value = "4111 1111 1111 1111";
    exp.value = "01/29";
    cvv.value = "123";
    submit();
    // Chưa gõ tìm kiếm thì không liệt kê cả kho.
    await until(() => document.body.textContent?.includes("tìm trong 1 mục"));
    expect(document.body.textContent).not.toContain("•••• 1111");
    const search = document.querySelector<HTMLInputElement>("input[type=search]")!;
    search.value = "visa";
    search.dispatchEvent(new Event("input"));
    await until(() => document.body.textContent?.includes("•••• 1111"));
    (document.querySelector('button[title="Điền thẻ"]') as HTMLButtonElement).click();
    await until(() => fake.scriptCalls.length);
    expect(fake.scriptCalls[0].target).toEqual({ tabId: 7, allFrames: true });
    expect(fake.scriptCalls[0].args).toEqual(["shop.example.com", { holder: "MINH NGUYEN", number: "4111111111111111", expiry: "01/29", cvv: "123" }]);

    byText("button", "+")!.click();
    await until(() => byText("h1", "Thêm mục"));
    const sel2 = document.querySelector("select")!;
    sel2.value = "note";
    sel2.dispatchEvent(new Event("change"));
    await until(() => document.body.textContent?.includes("Nội dung"));
    const [ntitle, content] = inputs();
    ntitle.value = "Mã két sắt";
    content.value = "1234";
    submit();
    await until(() => document.querySelector("input[type=search]"));
    const search2 = document.querySelector<HTMLInputElement>("input[type=search]")!;
    search2.value = "két";
    search2.dispatchEvent(new Event("input"));
    await until(() => document.body.textContent?.includes("Mã két sắt"));
    expect(JSON.stringify(fake.local.vault)).not.toContain("1234");
  }, 30000);

  it("sửa mục không làm mất trường lạ; đổi mật khẩu thì vào lịch sử; 2FA được chép khi điền", async () => {
    const fake = makeFakeChrome("https://github.com/login");
    (globalThis as any).chrome = fake.chrome;
    vi.resetModules();
    const vault = await import("../src/core/vault");
    const storage = await import("../src/storage");
    const { file, vaultKey } = await vault.createVault("một câu dài dễ nhớ");
    const future = vault.itemFromJson({ title: "GitHub", username: "minh", password: "cu", urls: ["https://github.com"], notes: "",
      createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", totp: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", passkeys: [{ id: "k" }] });
    await storage.saveVault(await vault.upsertItem(file, vaultKey, "A", future));
    await storage.rememberKey(vaultKey);
    await openPopup(fake);
    await until(() => document.querySelector(".fill-row"));
    (document.querySelector(".fill-row") as HTMLElement).click();
    await until(() => (navigator.clipboard.writeText as any).mock.calls.length);
    expect((navigator.clipboard.writeText as any).mock.calls[0][0]).toMatch(/^\d{6}$/);

    await openPopup(fake);
    await until(() => document.querySelector(".item .title"));
    (document.querySelector('.fill-row button[title="Sửa mục"]') as HTMLElement).click();
    await until(() => byText("h1", "Sửa mục"));
    const pass = inputs().find((i) => i.type === "password")!;
    pass.value = "moi";
    submit();
    await until(() => document.body.textContent?.includes("tìm trong 1 mục"));
    const [e] = await vault.decryptAll(vaultKey, (await storage.loadVault())!);
    expect(e.item.password).toBe("moi");
    expect(e.item.history?.map((h) => h.password)).toEqual(["cu"]);
    expect(e.item.totp).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(e.item.extra).toEqual({ passkeys: [{ id: "k" }] });
  }, 30000);
});
