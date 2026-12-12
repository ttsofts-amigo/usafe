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
    const app = createApp(async () => db);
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
    fieldByLabel("Tên tài khoản").value = "Andy";
    fieldByLabel("Master password").value = "sai rồi sai rồi";
    byText("Tạo tài khoản từ kho này")!.click();
    await until(() => document.querySelector(".error")?.textContent?.includes("Sai master password"));
    fieldByLabel("Master password").value = PW;
    byText("Tạo tài khoản từ kho này")!.click();
    await until(() => reload.mock.calls.length);
    const s1: any = one.local.sync;
    expect(s1.config.account).toBe("andy");
    expect(Object.keys(s1.synced)).toHaveLength(1);
    expect(s1.lastSyncAt).toBeTruthy();

    // Sau khi kết nối: hiện trạng thái và nút Đồng bộ ngay
    reload = await openSettings(one);
    expect(document.body.textContent).toContain('tài khoản "andy"');
    byText("Đồng bộ ngay")!.click();
    await until(() => reload.mock.calls.length);

    // Chrome 2 chưa có kho
    const two = makeFakeChrome("https://example.com/");
    reload = await openSettings(two);
    expect(byText("Tạo tài khoản từ kho này")).toBeUndefined();
    fieldByLabel("Địa chỉ máy chủ").value = "http://localhost:8787";
    fieldByLabel("Tên tài khoản").value = "andy";
    fieldByLabel("Master password").value = PW;
    byText("Đăng nhập tài khoản đã có")!.click();
    await until(() => reload.mock.calls.length);
    const key = Uint8Array.from(atob(String(two.session.vaultKey)), (c) => c.charCodeAt(0));
    const items = await decryptAll(key, two.local.vault as any);
    expect(items.map((e) => e.item.password)).toEqual(["bí mật"]);
  }, 30000);
});
