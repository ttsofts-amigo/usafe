// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeFakeChrome } from "./fakeChrome";

vi.mock("../src/core/crypto", async (orig) => {
  const m: any = await orig();
  return { ...m, DEFAULT_KDF: { memoryKiB: 19456, iterations: 2, parallelism: 1 } };
});

describe("đọc form đăng nhập trên trang", () => {
  it("tên đăng nhập + mật khẩu, form đổi mật khẩu, không có mật khẩu", async () => {
    const { readCredentials } = await import("../src/capture");
    document.body.innerHTML = `<form><input name="q"><input type="email" name="email" value="minh@x.com"><input type="password" value="pw-1"></form>`;
    expect(readCredentials(document.querySelector("form")!)).toEqual({ username: "minh@x.com", password: "pw-1" });
    document.body.innerHTML = `<form><input name="login" value="minh"><input type="password" value="cu"><input type="password" value="moi"><input type="password" value="moi"></form>`;
    expect(readCredentials(document.querySelector("form")!)).toEqual({ username: "minh", password: "moi" });
    document.body.innerHTML = `<form><input type="password" autocomplete="current-password" value="cu"><input type="password" autocomplete="new-password" value="moi2"></form>`;
    expect(readCredentials(document.querySelector("form")!)?.password).toBe("moi2");
    document.body.innerHTML = `<form><input name="q" value="tìm"><input type="password" value=""></form>`;
    expect(readCredentials(document.querySelector("form")!)).toBeNull();
  });
});

describe("hỏi lưu ở nền", () => {
  let fake: ReturnType<typeof makeFakeChrome>;
  beforeEach(() => {
    fake = makeFakeChrome("https://github.com/login");
    (globalThis as any).chrome = fake.chrome;
    vi.resetModules();
  });

  async function setup(unlocked = true) {
    const vault = await import("../src/core/vault");
    const storage = await import("../src/storage");
    const created = await vault.createVault("mật khẩu dài dài");
    await storage.saveVault(created.file);
    if (unlocked) await storage.rememberKey(created.vaultKey);
    return { vault, storage, key: created.vaultKey, bg: await import("../src/captureBg") };
  }

  it("mới, rồi cập nhật (mật khẩu cũ vào lịch sử), rồi đã có", async () => {
    const { vault, storage, key, bg } = await setup();
    expect(await bg.onSubmitted(7, "https://github.com/login", "minh", "pw-1")).toEqual({ kind: "new", host: "github.com", title: "github.com" });
    expect(await bg.decide(7, "save")).toEqual({ ok: true, kind: "new" });
    let items = await vault.decryptAll(key, (await storage.loadVault())!);
    expect(items.map((e) => e.item)).toMatchObject([{ title: "github.com", username: "minh", password: "pw-1", urls: ["https://github.com"] }]);

    expect(await bg.onSubmitted(7, "https://www.github.com/session", "minh", "pw-2")).toMatchObject({ kind: "update", title: "github.com" });
    expect(await bg.decide(7, "save")).toEqual({ ok: true, kind: "update" });
    items = await vault.decryptAll(key, (await storage.loadVault())!);
    expect(items.length).toBe(1);
    expect(items[0].item.password).toBe("pw-2");
    expect(items[0].item.history?.[0].password).toBe("pw-1");

    expect(await bg.onSubmitted(7, "https://github.com/login", "minh", "pw-2")).toBeNull();
    expect(fake.session.capturePending).toEqual({});
  });

  it("đang khoá: hỏi sau khi mở khoá; lưu bị từ chối khi chưa mở", async () => {
    const { storage, bg } = await setup(false);
    expect(await bg.onSubmitted(7, "https://github.com/login", "minh", "pw-1")).toEqual({ kind: "locked", host: "github.com", title: "github.com" });
    expect(await bg.decide(7, "save")).toEqual({ ok: false, locked: true });
    // Chuyển trang trong cùng tên miền vẫn hỏi; sang trang khác thì không.
    expect(await bg.promptFor(7, "https://github.com/dashboard")).toMatchObject({ kind: "locked" });
    expect(await bg.promptFor(7, "https://evil.com/")).toBeNull();
    expect(storage).toBeTruthy();
  });

  it("không bao giờ cho trang này; tắt hỏi lưu", async () => {
    const { storage, bg } = await setup();
    await bg.onSubmitted(7, "https://www.shopee.vn/buyer/login", "minh", "pw");
    expect(await bg.decide(7, "never")).toEqual({ ok: true });
    expect((await storage.loadSettings()).neverSave).toEqual(["shopee.vn"]);
    expect(await bg.onSubmitted(7, "https://shopee.vn/", "minh", "pw")).toBeNull();
    await storage.saveSettings({ ...(await storage.loadSettings()), captureLogins: false });
    expect(await bg.onSubmitted(7, "https://github.com/", "minh", "pw")).toBeNull();
  });

  it("lời hỏi hết hạn sau 3 phút", async () => {
    const { bg } = await setup();
    await bg.onSubmitted(7, "https://github.com/login", "minh", "pw-1");
    (fake.session.capturePending as any)[7].at -= bg.PENDING_TTL_MS + 1;
    expect(await bg.promptFor(7)).toBeNull();
  });
});
