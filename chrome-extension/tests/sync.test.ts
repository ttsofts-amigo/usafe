// Đồng bộ giữa hai "thiết bị" giả, qua đúng mã máy chủ trong thư mục server/ (SQLite trong bộ nhớ).
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
// @ts-ignore: mã máy chủ viết bằng JavaScript thuần
import { createApp } from "../../server/src/app.js";
// @ts-ignore
import { sqliteDb } from "../../server/src/node.js";
import { deriveAuthKey, deriveMasterKey, toBase64 } from "../src/core/crypto";
import { createVault, decryptAll, deleteItem, newItemId, nowIso, unlockVault, upsertItem, VaultFile, VaultItem } from "../src/core/vault";
import {
  SyncApi, SyncAuthError, SyncError, SyncState, SyncStore, changePasswordSynced, createAccount, emptySyncState, loginAccount,
  normalizeServer, syncOnce,
} from "../src/core/sync";

const vectors = JSON.parse(readFileSync(fileURLToPath(new URL("../../test-vectors/vectors.json", import.meta.url)), "utf8"));
const FAST = { memoryKiB: 19456, iterations: 2 };
const SERVER = "https://sync.example";
const PW = "mật khẩu chính dài";

function makeServer(opts: Record<string, unknown> = {}) {
  const db = sqliteDb(":memory:");
  const handle = createApp(async () => db, opts);
  const fetchFn = (url: string, init: RequestInit) => handle(new Request(url, init), "10.0.0.1");
  return { fetchFn, db };
}

/** Một thiết bị: kho + trạng thái đồng bộ lưu trong bộ nhớ, có khoá ghi. */
class Device {
  file: VaultFile | null = null;
  state: SyncState = emptySyncState();
  key: Uint8Array | null = null;
  private chain = Promise.resolve();
  constructor(readonly name: string, readonly fetchFn: any) {}
  store: SyncStore = {
    withLock: <T>(fn: () => Promise<T>) => {
      const run = this.chain.then(fn);
      this.chain = run.then(() => {}, () => {});
      return run;
    },
    load: async () => ({ file: this.file && structuredClone(this.file), state: structuredClone(this.state) }),
    save: async (f, s) => { this.file = structuredClone(f); this.state = structuredClone(s); },
    saveState: async (s) => { this.state = structuredClone(s); },
  };
  api() { return new SyncApi(SERVER, this.state.config?.token ?? null, this.fetchFn); }
  async create(pw = PW) {
    const v = await createVault(pw, FAST);
    this.file = v.file;
    this.key = v.vaultKey;
  }
  async add(title: string, password = "pw-" + title, at = nowIso()) {
    const id = newItemId();
    await this.put(id, { title, username: "andy", password, urls: [`${title}.com`], notes: "", createdAt: at, updatedAt: at });
    return id;
  }
  async put(id: string, item: VaultItem) { this.file = await upsertItem(this.file!, this.key!, id, item); }
  async edit(id: string, patch: Partial<VaultItem>) {
    const cur = (await this.items()).find((e) => e.id === id)!.item;
    await this.put(id, { ...cur, ...patch });
  }
  remove(id: string) { this.file = deleteItem(this.file!, id); }
  sync() { return syncOnce(this.store, this.key!, this.fetchFn); }
  async items() { return (await decryptAll(this.key!, this.file!)).sort((a, b) => a.item.title.localeCompare(b.item.title)); }
  async titles() { return (await this.items()).map((e) => e.item.title); }
}

async function twoDevices(serverOpts?: Record<string, unknown>) {
  const s = makeServer(serverOpts);
  const a = new Device("Chrome", s.fetchFn);
  await a.create();
  await a.add("github");
  await a.add("gmail");
  const created = await createAccount({ api: a.api(), file: a.file!, password: PW, account: "andy", device: "Chrome" });
  a.state = created.state;
  await a.sync();
  const b = new Device("iPhone", s.fetchFn);
  const joined = await loginAccount({ api: b.api(), password: PW, account: "andy", device: "iPhone", local: null });
  b.file = joined.file; b.key = joined.vaultKey; b.state = joined.state;
  await b.sync();
  return { s, a, b };
}

describe("khoá đăng nhập máy chủ", () => {
  it("khớp test vector (HKDF-SHA256 của pyca/cryptography)", async () => {
    const master = await deriveMasterKey(vectors.password, vectors.vault.kdf);
    expect(toBase64(await deriveAuthKey(master))).toBe(vectors.authKey);
  });

  it("địa chỉ máy chủ phải là https", () => {
    expect(normalizeServer("https://a.example/sync/ ")).toBe("https://a.example/sync");
    expect(normalizeServer("http://localhost:8787")).toBe("http://localhost:8787");
    expect(() => normalizeServer("http://a.example")).toThrow(SyncError);
    expect(() => normalizeServer("https://user:pw@a.example")).toThrow(SyncError);
  });
});

describe("đồng bộ hai thiết bị", () => {
  it("thiết bị mới đăng nhập nhận đủ các mục; máy chủ không thấy nội dung", async () => {
    const { s, a, b } = await twoDevices();
    expect(await b.titles()).toEqual(["github", "gmail"]);
    expect(b.key).toEqual(a.key);
    // B mở được kho bằng cùng master password
    expect(await unlockVault(b.file!, PW)).toEqual(a.key);
    // Không có chữ nào của nội dung mục hay mật khẩu chính trong cơ sở dữ liệu
    const dump = JSON.stringify((await s.db.batch([{ sql: "SELECT * FROM items" }, { sql: "SELECT * FROM accounts" }])).map((r: any) => r.rows));
    for (const secret of ["github", "pw-gmail", "andy@", PW]) expect(dump).not.toContain(secret);
  }, 30000);

  it("sửa mục khác nhau ở hai nơi: cả hai cùng có", async () => {
    const { a, b } = await twoDevices();
    const [gh] = (await a.items()).map((e) => e.id);
    await a.edit(gh, { password: "mới-từ-chrome" });
    await b.add("zalo");
    await a.sync(); await b.sync(); await a.sync();
    expect(await a.titles()).toEqual(["github", "gmail", "zalo"]);
    expect(await b.titles()).toEqual(["github", "gmail", "zalo"]);
    expect((await b.items())[0].item.password).toBe("mới-từ-chrome");
  }, 30000);

  it("cùng sửa một mục: giữ bản mới hơn, bản kia thành mục xung đột", async () => {
    const { a, b } = await twoDevices();
    const id = (await a.items())[0].id;
    await a.edit(id, { password: "chrome-sửa-trước", updatedAt: "2026-12-12T10:00:00Z" });
    await b.edit(id, { password: "iphone-sửa-sau", updatedAt: "2026-12-12T11:00:00Z" });
    const ra = await a.sync();
    const rb = await b.sync();
    await a.sync();
    expect(ra.conflicts + rb.conflicts).toBe(1);
    for (const d of [a, b]) {
      const list = await d.items();
      expect(list.find((e) => e.id === id)!.item.password).toBe("iphone-sửa-sau");
      const copy = list.find((e) => e.item.title.startsWith("github (bản xung đột"))!;
      expect(copy.item.password).toBe("chrome-sửa-trước");
      expect(list.length).toBe(3);
    }
  }, 30000);

  it("một nơi xoá, nơi kia sửa: giữ bản sửa", async () => {
    const { a, b } = await twoDevices();
    const id = (await a.items())[0].id;
    a.remove(id);
    await b.edit(id, { notes: "vẫn cần" });
    await a.sync(); await b.sync(); await a.sync();
    for (const d of [a, b]) expect((await d.items()).find((e) => e.id === id)?.item.notes).toBe("vẫn cần");
  }, 30000);

  it("xoá được đồng bộ sang máy kia", async () => {
    const { a, b } = await twoDevices();
    const id = (await a.items())[1].id;
    a.remove(id);
    await a.sync(); await b.sync();
    expect(await b.titles()).toEqual(["github"]);
    expect(b.state.synced[id].data).toBeNull();
  }, 30000);

  it("sửa tiếp trước khi kịp tải lại bản vừa gửi: không tạo xung đột giả", async () => {
    const { a } = await twoDevices();
    const id = (await a.items())[0].id;
    await a.edit(id, { notes: "lần 1" });
    // Một thiết bị khác ghi xen giữa, nên lần tải sau sẽ trả lại bản "lần 1" của chính A.
    const c = new Device("Khác", a.fetchFn);
    const j = await loginAccount({ api: c.api(), password: PW, account: "andy", device: "Khác", local: null });
    c.file = j.file; c.key = j.vaultKey; c.state = j.state;
    await a.sync();
    await c.add("khác");
    await c.sync();
    await a.edit(id, { notes: "lần 2" });
    const r = await a.sync();
    expect(r.conflicts).toBe(0);
    expect((await a.items()).filter((e) => e.item.title.includes("xung đột"))).toEqual([]);
  }, 30000);

  it("máy đã có kho riêng đăng nhập: các mục được gộp, mở bằng mật khẩu của tài khoản", async () => {
    const { a, b: _b, s } = await twoDevices();
    const c = new Device("Máy cũ", s.fetchFn);
    await c.create("mật khẩu khác hẳn");
    await c.add("bank");
    const j = await loginAccount({ api: c.api(), password: PW, account: "andy", device: "Máy cũ", local: { file: c.file!, vaultKey: c.key! } });
    c.file = j.file; c.key = j.vaultKey; c.state = j.state;
    await c.sync(); await a.sync();
    expect(await c.titles()).toEqual(["bank", "github", "gmail"]);
    expect(await a.titles()).toEqual(["bank", "github", "gmail"]);
    expect(await unlockVault(c.file!, PW)).toEqual(a.key);
  }, 30000);

  it("đổi master password: máy kia phải đăng nhập lại bằng mật khẩu mới", async () => {
    const { a, b } = await twoDevices();
    const NEW = "mật khẩu mới còn dài hơn";
    await expect(changePasswordSynced({ api: a.api(), file: a.file!, state: a.state, oldPassword: "sai", newPassword: NEW })).rejects.toThrow("Sai mật khẩu hiện tại");
    const r = await changePasswordSynced({ api: a.api(), file: a.file!, state: a.state, oldPassword: PW, newPassword: NEW });
    a.file = r.file; a.state = r.state;
    await a.sync();
    expect(await unlockVault(a.file, NEW)).toEqual(a.key);

    await expect(b.sync()).rejects.toBeInstanceOf(SyncAuthError);
    expect(b.state.needsLogin).toBe(true);
    await expect(loginAccount({ api: b.api(), password: PW, account: "andy", device: "iPhone", local: { file: b.file!, vaultKey: b.key! } }))
      .rejects.toThrow("Sai tên tài khoản");
    const j = await loginAccount({ api: b.api(), password: NEW, account: "andy", device: "iPhone", local: { file: b.file!, vaultKey: b.key! } });
    b.file = j.file; b.state = j.state;
    await b.sync();
    expect(await unlockVault(b.file!, NEW)).toEqual(a.key);
    expect(await b.titles()).toEqual(["github", "gmail"]);
  }, 30000);

  it("máy chủ gửi dữ liệu không giải mã được: dừng, không đụng vào kho", async () => {
    const { a, s } = await twoDevices();
    const before = structuredClone(a.file);
    const id = a.file!.items[0].id;
    await s.db.batch([{ sql: "UPDATE accounts SET seq = seq + 1" }, { sql: "UPDATE items SET data = ?, rev = (SELECT seq FROM accounts) WHERE id = ?", params: [a.file!.items[1].data, id] }]);
    await expect(a.sync()).rejects.toThrow("không mở được bằng khoá kho");
    expect(a.file).toEqual(before);
    expect(a.state.lastError).toContain("không mở được");
  }, 30000);

  it("mạng lỗi giữa chừng: lần sau đồng bộ tiếp đúng", async () => {
    const { a, b } = await twoDevices();
    await a.add("mới");
    let fail = true;
    const flaky = vi.fn((url: string, init: RequestInit) => {
      if (fail && init.method === "POST") { fail = false; return Promise.reject(new Error("mất mạng")); }
      return a.fetchFn(url, init);
    });
    await expect(syncOnce(a.store, a.key!, flaky)).rejects.toThrow("Không kết nối được");
    await syncOnce(a.store, a.key!, flaky);
    await b.sync();
    expect(await b.titles()).toEqual(["github", "gmail", "mới"]);
  }, 30000);

  it("nhiều mục (hơn một trang) vẫn đủ", async () => {
    const s = makeServer();
    const a = new Device("A", s.fetchFn);
    await a.create();
    for (let i = 0; i < 1200; i++) await a.add(`site${String(i).padStart(4, "0")}`);
    a.state = (await createAccount({ api: a.api(), file: a.file!, password: PW, account: "andy", device: "A" })).state;
    const r = await a.sync();
    expect(r.pushed).toBe(1200);
    const b = new Device("B", s.fetchFn);
    const j = await loginAccount({ api: b.api(), password: PW, account: "andy", device: "B", local: null });
    b.file = j.file; b.key = j.vaultKey; b.state = j.state;
    await b.sync();
    expect(b.file!.items.length).toBe(1200);
  }, 60000);
});
