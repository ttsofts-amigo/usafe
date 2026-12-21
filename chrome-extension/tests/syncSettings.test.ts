// @vitest-environment jsdom
// Trang cài đặt: kết nối đồng bộ trên Chrome thứ nhất, đăng nhập trên Chrome thứ hai, qua máy chủ thật (SQLite trong bộ nhớ).
import { describe, expect, it, vi } from "vitest";
// @ts-ignore: mã máy chủ viết bằng JavaScript thuần
import { createApp } from "../../server/src/app.js";
import { makeFakeChrome } from "./fakeChrome";
import { createVault, decryptAll, newItemId, nowIso, upsertItem } from "../src/core/vault";
import { toBase64 } from "../src/core/crypto";

const PW = "một câu dài dễ nhớ";

// Môi trường jsdom không nạp được node:sqlite theo cách thường, nên lấy trực tiếp (giống server/src/node.js).
function memoryDb() {
  const { DatabaseSync } = (process as any).getBuiltinModule("node:sqlite");
  const db = new DatabaseSync(":memory:");
  return {
    async batch(stmts: { sql: string; params?: unknown[] }[]) {
      db.exec("BEGIN");
      try {
        const out = stmts.map(({ sql, params = [] }) => {
          const st = db.prepare(sql);
          if (/^\s*SELECT\b/i.test(sql)) return { rows: st.all(...params), changes: 0 };
          return { rows: [], changes: Number(st.run(...params).changes) };
        });
        db.exec("COMMIT");
        return out;
      } catch (e) { db.exec("ROLLBACK"); throw e; }
    },
  };
}

async function until<T>(fn: () => T | null | undefined | false, ms = 15000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error("hết giờ chờ: " + document.body.textContent);
    await new Promise((r) => setTimeout(r, 20));
  }
}
const byText = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((e) => e.textContent?.trim() === text);
const fieldByLabel = (label: string) =>
  [...document.querySelectorAll("label.field")].find((l) => l.querySelector("span")?.textContent === label)!.querySelector("input")!;

async function openSettings(fake: ReturnType<typeof makeFakeChrome>) {
  (globalThis as any).chrome = fake.chrome;
  vi.resetModules();
  const { syncSection } = await import("../src/syncSettings");
  const reload = vi.fn();
  document.body.replaceChildren(await syncSection(reload));
  return reload;
}

describe("cài đặt đồng bộ", () => {
  it("tạo tài khoản ở Chrome 1, đăng nhập ở Chrome 2 và nhận đủ mục", async () => {
    const db = memoryDb();
    const app = createApp(async () => db, { openSignup: true });
    (globalThis as any).fetch = (url: string, init: RequestInit) => app(new Request(url, init), "10.0.0.1");
    (globalThis as any).confirm = () => true;

    // Chrome 1 có sẵn kho 1 mục, đang mở khoá
    const one = makeFakeChrome("https://example.com/");
    const v = await createVault(PW, { memoryKiB: 19456, iterations: 2 });
    const t = nowIso();
    one.local.vault = await upsertItem(v.file, v.vaultKey, newItemId(),
      { title: "GitHub", username: "andy", password: "bí mật", urls: ["github.com"], notes: "", createdAt: t, updatedAt: t });
    one.session.vaultKey = toBase64(v.vaultKey);
    one.session.lockAt = Date.now() + 60_000;

    let reload = await openSettings(one);
    fieldByLabel("Địa chỉ máy chủ").value = "http://localhost:8787";
    fieldByLabel("Email").value = "Andy@x.com";
    fieldByLabel("Master password").value = "sai rồi sai rồi";
    byText("Bật đồng bộ")!.click();
    await until(() => document.querySelector(".error")?.textContent?.includes("Sai master password"));
    fieldByLabel("Master password").value = PW;
    byText("Bật đồng bộ")!.click();
    await until(() => reload.mock.calls.length);
    const s1: any = one.local.sync;
    expect(s1.config.account).toBe("andy@x.com");
    expect(Object.keys(s1.synced)).toHaveLength(1);
    expect(s1.lastSyncAt).toBeTruthy();

    // Sau khi kết nối: hiện trạng thái và nút Đồng bộ ngay
    reload = await openSettings(one);
    expect(document.body.textContent).toContain('tài khoản "andy@x.com"');
    byText("Đồng bộ ngay")!.click();
    await until(() => reload.mock.calls.length);
    // Mã QR để thêm iPhone
    byText("Thêm iPhone")!.click();
    expect(document.querySelector<HTMLImageElement>("img.qr")!.src).toMatch(/^data:image\/gif;base64,/);

    // Chrome 2 chưa có kho
    const two = makeFakeChrome("https://example.com/");
    reload = await openSettings(two);
    expect(byText("Bật đồng bộ")).toBeUndefined();
    fieldByLabel("Địa chỉ máy chủ").value = "http://localhost:8787";
    fieldByLabel("Email").value = "andy@x.com";
    fieldByLabel("Master password").value = PW;
    byText("Đăng nhập tài khoản đã có")!.click();
    await until(() => reload.mock.calls.length);
    const key = Uint8Array.from(atob(String(two.session.vaultKey)), (c) => c.charCodeAt(0));
    const items = await decryptAll(key, two.local.vault as any);
    expect(items.map((e) => e.item.password)).toEqual(["bí mật"]);

    // Chrome 3 có kho riêng (mật khẩu khác), đang mở: "Bật đồng bộ" bằng mật khẩu tài khoản thì đăng nhập và gộp.
    const three = makeFakeChrome("https://example.com/");
    const v3 = await createVault("mật khẩu khác hẳn", { memoryKiB: 19456, iterations: 2 });
    three.local.vault = await upsertItem(v3.file, v3.vaultKey, newItemId(),
      { title: "Shopee", username: "lan", password: "pw-3", urls: ["shopee.vn"], notes: "", createdAt: t, updatedAt: t });
    three.session.vaultKey = toBase64(v3.vaultKey);
    three.session.lockAt = Date.now() + 60_000;
    reload = await openSettings(three);
    fieldByLabel("Địa chỉ máy chủ").value = "http://localhost:8787";
    fieldByLabel("Email").value = "andy@x.com";
    fieldByLabel("Master password").value = PW;
    byText("Bật đồng bộ")!.click();
    await until(() => reload.mock.calls.length);
    const key3 = Uint8Array.from(atob(String(three.session.vaultKey)), (c) => c.charCodeAt(0));
    expect((await decryptAll(key3, three.local.vault as any)).map((e) => e.item.password).sort()).toEqual(["bí mật", "pw-3"]);

    // Chrome 4 có kho cùng mật khẩu với tài khoản: email đã có tài khoản (409) thì đăng nhập và gộp.
    const four = makeFakeChrome("https://example.com/");
    const v4 = await createVault(PW, { memoryKiB: 19456, iterations: 2 });
    four.local.vault = await upsertItem(v4.file, v4.vaultKey, newItemId(),
      { title: "Tiki", username: "an", password: "pw-4", urls: ["tiki.vn"], notes: "", createdAt: t, updatedAt: t });
    reload = await openSettings(four);
    fieldByLabel("Địa chỉ máy chủ").value = "http://localhost:8787";
    fieldByLabel("Email").value = "andy@x.com";
    fieldByLabel("Master password").value = PW;
    byText("Bật đồng bộ")!.click();
    await until(() => reload.mock.calls.length);
    const key4 = Uint8Array.from(atob(String(four.session.vaultKey)), (c) => c.charCodeAt(0));
    expect((await decryptAll(key4, four.local.vault as any)).map((e) => e.item.password).sort()).toEqual(["bí mật", "pw-3", "pw-4"]);
  }, 60000);

  it("màn hình đầu của popup: một bước tạo kho, tạo tài khoản và bật đồng bộ", async () => {
    const db = memoryDb();
    const app = createApp(async () => db, { openSignup: true });
    (globalThis as any).fetch = (url: string, init: RequestInit) => app(new Request(url, init), "10.0.0.1");
    const until = async (fn: () => unknown) => {
      for (let i = 0; i < 1000 && !fn(); i++) await new Promise((r) => setTimeout(r, 20));
      if (!fn()) throw new Error("hết giờ chờ: " + document.body.textContent);
    };
    const open = async (fake: ReturnType<typeof makeFakeChrome>) => {
      (globalThis as any).chrome = fake.chrome;
      document.body.innerHTML = `<main id="app"></main>`;
      vi.resetModules();
      await import("../src/popup");
    };
    const fill = (email: string) => {
      const [mail, pw, pw2, ack] = [...document.querySelectorAll<HTMLInputElement>("input")];
      mail.value = email;
      pw.value = pw2.value = PW;
      ack.checked = true;
      document.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    };

    const one = makeFakeChrome("https://example.com/");
    await open(one);
    await until(() => document.querySelectorAll("button.choice").length === 3);
    document.querySelectorAll<HTMLButtonElement>("button.choice")[1].click();
    await until(() => document.querySelector("h1")?.textContent === "Tạo tài khoản uSafe");
    fill("khong-phai-email");
    await until(() => document.querySelector(".error")?.textContent === "Nhập email hợp lệ.");
    fill("andy@example.com");
    await until(() => document.body.textContent?.includes("Kho đang trống"));
    const state: any = one.local.sync;
    expect(state.config.account).toBe("andy@example.com");
    expect(one.local.vault).toBeTruthy();

    // Máy khác dùng lại email đó để tạo mới (mật khẩu khác) thì báo đã có tài khoản, không để lại kho dở.
    const two = makeFakeChrome("https://example.com/");
    await open(two);
    await until(() => document.querySelectorAll("button.choice").length === 3);
    document.querySelectorAll<HTMLButtonElement>("button.choice")[1].click();
    await until(() => document.querySelector("h1")?.textContent === "Tạo tài khoản uSafe");
    const [mail, pw, pw2, ack] = [...document.querySelectorAll<HTMLInputElement>("input")];
    mail.value = "andy@example.com";
    pw.value = pw2.value = "một mật khẩu hoàn toàn khác";
    ack.checked = true;
    document.querySelector("form")!.dispatchEvent(new Event("submit", { cancelable: true }));
    await until(() => document.querySelector(".error")?.textContent?.includes("đã có tài khoản"));
    expect(two.local.vault).toBeUndefined();
  }, 60000);
});
