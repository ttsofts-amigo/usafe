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
    // "Mở khoá và lưu": đánh dấu lưu ngay sau khi mở khoá, và gia hạn lời hỏi.
    (fake.session.capturePending as any)[7].at -= 60_000;
    expect(await bg.markAutoSave(7)).toBe(true);
    expect((fake.session.capturePending as any)[7]).toMatchObject({ autoSave: true });
    expect(Date.now() - (fake.session.capturePending as any)[7].at).toBeLessThan(1000);
    expect(await bg.markAutoSave(9)).toBe(false);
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

describe("bắt đăng nhập khó hơn", () => {
  it("tên miền gốc", async () => {
    const { siteOf } = await import("../src/core/match");
    expect(siteOf("login.shop.com.vn")).toBe("shop.com.vn");
    expect(siteOf("accounts.github.com")).toBe("github.com");
    expect(siteOf("www.bbc.co.uk")).toBe("bbc.co.uk");
    expect(siteOf("github.io")).toBe("github.io");
    expect(siteOf("127.0.0.1")).toBe("127.0.0.1");
  });

  it("form nằm trong shadow DOM", async () => {
    const { readCredentials } = await import("../src/capture");
    document.body.innerHTML = `<div id="host"></div>`;
    const sr = document.getElementById("host")!.attachShadow({ mode: "open" });
    sr.innerHTML = `<input name="user" value="minh"><input type="password" value="pw-s">`;
    expect(readCredentials(document)).toEqual({ username: "minh", password: "pw-s" });
  });

  it("điền vào nhóm ô của ô đang chọn", async () => {
    const { fillLogin } = await import("../src/inline");
    document.body.innerHTML = `<form><input id="u" name="email"><input id="p" type="password"></form>`;
    // jsdom không tính kích thước: coi mọi ô là đang hiện.
    for (const el of document.querySelectorAll("input")) el.getBoundingClientRect = () => ({ width: 100, height: 20 }) as DOMRect;
    fillLogin(document.getElementById("u") as HTMLInputElement, "minh", "pw");
    expect((document.getElementById("u") as HTMLInputElement).value).toBe("minh");
    expect((document.getElementById("p") as HTMLInputElement).value).toBe("pw");
  });
});

describe("nền: hai bước, tên miền con, gợi ý điền", () => {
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
    return { vault, storage, key: created.vaultKey, bg: await import("../src/captureBg"), inline: await import("../src/inlineBg") };
  }

  it("đăng nhập hai bước giữ tên đăng nhập của bước đầu; hỏi được trên tên miền con khác", async () => {
    const { bg } = await setup();
    await bg.rememberUsername(7, "https://accounts.shop.vn/step1", "minh@x.com");
    await bg.onSubmitted(7, "https://accounts.shop.vn/step2", "", "pw-1");
    expect((fake.session.capturePending as any)[7].username).toBe("minh@x.com");
    expect(await bg.promptFor(7, "https://www.shop.vn/home")).toMatchObject({ kind: "new" });
    expect(await bg.promptFor(7, "https://shop.com/")).toBeNull();
    // Tên đăng nhập của trang khác không dùng nhầm.
    await bg.rememberUsername(8, "https://evil.com/", "ke-gian");
    await bg.onSubmitted(8, "https://github.com/login", "", "pw-2");
    expect((fake.session.capturePending as any)[8].username).toBe("");
  });

  it("gợi ý chỉ có tên; mật khẩu chỉ trả cho đúng trang; khoá thì báo khoá", async () => {
    const { vault, storage, key, inline } = await setup();
    let file = (await storage.loadVault())!;
    file = await vault.upsertItem(file, key, "a", { title: "GitHub", username: "minh", password: "pw", urls: ["https://github.com"], notes: "", totp: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", createdAt: "", updatedAt: "" });
    file = await vault.upsertItem(file, key, "b", { title: "Khác", username: "x", password: "y", urls: ["https://other.com"], notes: "", createdAt: "", updatedAt: "" });
    await storage.saveVault(file);
    expect(await inline.fillOptions("https://github.com/login", false)).toEqual({ items: [{ id: "a", title: "GitHub", username: "minh" }] });
    expect(JSON.stringify(await inline.fillOptions("https://github.com/login", false))).not.toContain("pw");
    expect(await inline.fillRequest("https://github.com/login", "a", false)).toEqual({ username: "minh", password: "pw" });
    expect(await inline.fillRequest("https://evil.com/", "a", false)).toBeNull();
    expect(await inline.fillRequest("https://github.com/login", "b", false)).toBeNull();
    expect((await inline.fillRequest("https://github.com/login", "a", true) as any).code).toMatch(/^\d{6}$/);
    await storage.saveSettings({ ...(await storage.loadSettings()), inlineFill: false });
    expect(await inline.fillOptions("https://github.com/login", false)).toBeNull();
    await storage.saveSettings({ ...(await storage.loadSettings()), inlineFill: true });
    await storage.lock();
    expect(await inline.fillOptions("https://github.com/login", false)).toEqual({ locked: true });
    expect(await inline.fillRequest("https://github.com/login", "a", false)).toBeNull();
  });
});

describe("chế độ khoá", () => {
  it("khoá khi tắt Chrome / sau N phút: không cất khoá trên máy; đổi chế độ áp dụng ngay", async () => {
    const fake = makeFakeChrome("https://github.com/");
    (globalThis as any).chrome = fake.chrome;
    vi.resetModules();
    const storage = await import("../src/storage");
    const key = new Uint8Array(32).fill(7);
    await storage.rememberKey(key);
    expect(fake.local.keptKey).toBeTruthy();
    await storage.saveSettings({ ...(await storage.loadSettings()), lockMode: "restart" });
    await storage.applyLockMode();
    expect(fake.local.keptKey).toBeUndefined();
    expect(fake.alarms.autolock).toBeUndefined();
    for (const k of Object.keys(fake.session)) delete fake.session[k];
    expect(await storage.peekKey()).toBeNull();
    await storage.saveSettings({ ...(await storage.loadSettings()), lockMode: "timeout", autoLockMinutes: 5 });
    await storage.rememberKey(key);
    expect(fake.local.keptKey).toBeUndefined();
    expect(fake.alarms.autolock.when).toBeGreaterThan(Date.now());
    (fake.session as any).lockAt = Date.now() - 1;
    expect(await storage.getKey()).toBeNull();
  });
});
