// Kiểm tra máy chủ: node --test
import { test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { sqliteDb } from "../src/node.js";

const b64 = (n, fill) => Buffer.alloc(n, fill).toString("base64");
const KDF = { name: "argon2id", memoryKiB: 32768, iterations: 4, parallelism: 1, salt: b64(16, 1) };
const WRAPPED = b64(60, 2);
const AUTH = b64(32, 3);
const ITEM = (n) => b64(80, n);

function setup(opts = {}) {
  let t = Date.parse("2026-12-12T00:00:00Z");
  const raw = sqliteDb(":memory:");
  // Giống D1: mỗi câu lệnh tối đa 100 tham số.
  const db = { batch: (stmts) => {
    for (const st of stmts) if ((st.params?.length ?? 0) > 100) throw new Error("too many SQL variables");
    return raw.batch(stmts);
  } };
  const handle = createApp(async () => db, { now: () => t, ...opts });
  const call = async (method, path, body, token, ip = "1.2.3.4", headers = {}) => {
    const res = await handle(new Request(`http://x${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    }), ip);
    return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
  };
  return { call, advance: (ms) => { t += ms; } };
}

async function registered(opts) {
  const s = setup(opts);
  const r = await s.call("POST", "/v1/register", { account: "Andy", kdf: KDF, wrappedKey: WRAPPED, authKey: AUTH, device: "Chrome", signupCode: opts?.signupCode });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { ...s, token: r.body.token };
}

test("đăng ký, đăng nhập, sai mật khẩu", async () => {
  const { call, token } = await registered();
  assert.ok(token);
  // Không có mã đăng ký thì chỉ được một tài khoản
  const again = await call("POST", "/v1/register", { account: "other", kdf: KDF, wrappedKey: WRAPPED, authKey: AUTH });
  assert.equal(again.status, 403);
  // Tên tài khoản được đưa về chữ thường
  const ok = await call("POST", "/v1/login", { account: " andy ", authKey: AUTH, device: "iPhone" });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body.kdf, KDF);
  assert.equal(ok.body.wrappedKey, WRAPPED);
  const bad = await call("POST", "/v1/login", { account: "andy", authKey: b64(32, 9) });
  assert.equal(bad.status, 401);
  const unknown = await call("POST", "/v1/login", { account: "nobody", authKey: AUTH });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.body.error, bad.body.error);
});

test("mã đăng ký cho phép thêm tài khoản", async () => {
  const { call } = await registered({ signupCode: "bi-mat-123" });
  const wrong = await call("POST", "/v1/register", { account: "b", kdf: KDF, wrappedKey: WRAPPED, authKey: AUTH, signupCode: "sai" });
  assert.equal(wrong.status, 400); // tên quá ngắn được kiểm tra trước
  const wrong2 = await call("POST", "/v1/register", { account: "bob", kdf: KDF, wrappedKey: WRAPPED, authKey: AUTH, signupCode: "sai" });
  assert.equal(wrong2.status, 403);
  const ok = await call("POST", "/v1/register", { account: "bob", kdf: KDF, wrappedKey: WRAPPED, authKey: AUTH, signupCode: "bi-mat-123" });
  assert.equal(ok.status, 200);
  const dup = await call("POST", "/v1/register", { account: "bob", kdf: KDF, wrappedKey: WRAPPED, authKey: AUTH, signupCode: "bi-mat-123" });
  assert.equal(dup.status, 409);
});

test("prelogin không để lộ tài khoản nào tồn tại", async () => {
  const { call } = await registered();
  const real = await call("POST", "/v1/prelogin", { account: "andy" });
  assert.deepEqual(real.body.kdf, KDF);
  const fake1 = await call("POST", "/v1/prelogin", { account: "ghost" });
  const fake2 = await call("POST", "/v1/prelogin", { account: "ghost" });
  const fake3 = await call("POST", "/v1/prelogin", { account: "ghost2" });
  assert.equal(fake1.body.kdf.salt, fake2.body.kdf.salt);
  assert.notEqual(fake1.body.kdf.salt, fake3.body.kdf.salt);
  assert.equal(Buffer.from(fake1.body.kdf.salt, "base64").length, 16);
});

test("tạm khoá sau 10 lần sai, mở lại sau 15 phút", async () => {
  const { call, advance } = await registered();
  for (let i = 0; i < 10; i++) assert.equal((await call("POST", "/v1/login", { account: "andy", authKey: b64(32, 9) })).status, 401);
  assert.equal((await call("POST", "/v1/login", { account: "andy", authKey: AUTH })).status, 429);
  advance(15 * 60_000);
  assert.equal((await call("POST", "/v1/login", { account: "andy", authKey: AUTH })).status, 200);
});

test("gửi, tải về, xung đột và mục đã xoá", async () => {
  const { call, token } = await registered();
  const p1 = await call("POST", "/v1/push", { changes: [{ id: "A", data: ITEM(1), baseRev: 0 }, { id: "B", data: ITEM(2), baseRev: 0 }] }, token);
  assert.equal(p1.status, 200);
  assert.deepEqual(p1.body.results.map((r) => r.ok), [true, true]);
  const rev1 = p1.body.seq;

  const all = await call("GET", "/v1/sync?since=0", null, token);
  assert.equal(all.body.items.length, 2);
  assert.equal(all.body.seq, rev1);

  // Thiết bị 2 sửa A dựa trên rev1: được nhận
  const p2 = await call("POST", "/v1/push", { changes: [{ id: "A", data: ITEM(3), baseRev: rev1 }] }, token);
  assert.equal(p2.body.results[0].ok, true);
  // Thiết bị 1 vẫn nghĩ A ở rev1: bị từ chối, nhận bản hiện tại
  const p3 = await call("POST", "/v1/push", { changes: [{ id: "A", data: ITEM(4), baseRev: rev1 }] }, token);
  assert.equal(p3.body.results[0].ok, false);
  assert.equal(p3.body.results[0].current.data, ITEM(3));
  // Mục mới trùng id đã có cũng bị từ chối
  const p4 = await call("POST", "/v1/push", { changes: [{ id: "B", data: ITEM(5), baseRev: 0 }] }, token);
  assert.equal(p4.body.results[0].ok, false);

  // Xoá B
  const del = await call("POST", "/v1/push", { changes: [{ id: "B", data: null, baseRev: rev1 }] }, token);
  assert.equal(del.body.results[0].ok, true);
  const since = await call("GET", `/v1/sync?since=${rev1}`, null, token);
  assert.deepEqual(since.body.items.map((i) => [i.id, i.deleted]), [["A", false], ["B", true]]);
  assert.equal(since.body.items[1].data, null);
});

test("chia trang không cắt ngang một lần gửi", async () => {
  const { call, token } = await registered();
  for (let round = 0; round < 3; round++) {
    const changes = Array.from({ length: 400 }, (_, i) => ({ id: `R${round}-${i}`, data: ITEM(7), baseRev: 0 }));
    assert.equal((await call("POST", "/v1/push", { changes }, token)).status, 200);
  }
  let since = 0, seen = 0, pages = 0;
  for (;;) {
    const r = await call("GET", `/v1/sync?since=${since}`, null, token);
    seen += r.body.items.length;
    pages++;
    since = r.body.seq;
    if (!r.body.more) break;
  }
  assert.equal(seen, 1200);
  assert.ok(pages >= 2);
});

test("đổi mật khẩu chính huỷ mọi phiên cũ", async () => {
  const { call, token } = await registered();
  const other = (await call("POST", "/v1/login", { account: "andy", authKey: AUTH, device: "iPhone" })).body.token;
  const NEW_AUTH = b64(32, 5);
  const wrong = await call("POST", "/v1/account/password", { authKey: b64(32, 9), newAuthKey: NEW_AUTH, kdf: KDF, wrappedKey: WRAPPED }, token);
  assert.equal(wrong.status, 401);
  const r = await call("POST", "/v1/account/password",
    { authKey: AUTH, newAuthKey: NEW_AUTH, kdf: { ...KDF, salt: b64(16, 6) }, wrappedKey: b64(60, 7) }, token);
  assert.equal(r.status, 200);
  assert.equal(r.body.keyVersion, 2);
  assert.equal((await call("GET", "/v1/sync", null, other)).status, 401);
  assert.equal((await call("GET", "/v1/sync", null, token)).status, 401);
  assert.equal((await call("GET", "/v1/sync", null, r.body.token)).status, 200);
  assert.equal((await call("POST", "/v1/login", { account: "andy", authKey: AUTH })).status, 401);
  assert.equal((await call("POST", "/v1/login", { account: "andy", authKey: NEW_AUTH })).status, 200);
});

test("thiết bị, đăng xuất, xoá tài khoản", async () => {
  const { call, token } = await registered();
  const other = (await call("POST", "/v1/login", { account: "andy", authKey: AUTH, device: "iPhone" })).body.token;
  const acct = await call("GET", "/v1/account", null, token);
  assert.equal(acct.body.devices.length, 2);
  assert.equal(acct.body.devices.filter((d) => d.current).length, 1);
  await call("POST", "/v1/account/logout-others", {}, token);
  assert.equal((await call("GET", "/v1/sync", null, other)).status, 401);
  await call("POST", "/v1/push", { changes: [{ id: "A", data: ITEM(1), baseRev: 0 }] }, token);
  assert.equal((await call("POST", "/v1/account/delete", { authKey: b64(32, 9) }, token)).status, 401);
  assert.equal((await call("POST", "/v1/account/delete", { authKey: AUTH }, token)).status, 200);
  assert.equal((await call("POST", "/v1/login", { account: "andy", authKey: AUTH })).status, 401);
});

test("phiên hết hạn sau 90 ngày không dùng", async () => {
  const { call, token, advance } = await registered();
  advance(89 * 86_400_000);
  assert.equal((await call("GET", "/v1/sync", null, token)).status, 200); // dùng lại thì gia hạn
  advance(89 * 86_400_000);
  assert.equal((await call("GET", "/v1/sync", null, token)).status, 200);
  advance(91 * 86_400_000);
  assert.equal((await call("GET", "/v1/sync", null, token)).status, 401);
});

test("kiểm tra dữ liệu đầu vào và CORS", async () => {
  const { call, token } = await registered();
  assert.equal((await call("POST", "/v1/push", { changes: [{ id: "x y", data: ITEM(1), baseRev: 0 }] }, token)).status, 400);
  assert.equal((await call("POST", "/v1/push", { changes: [{ id: "A", data: "không-phải-base64", baseRev: 0 }] }, token)).status, 400);
  assert.equal((await call("POST", "/v1/push", { changes: [{ id: "A", data: ITEM(1), baseRev: 0 }, { id: "A", data: ITEM(1), baseRev: 0 }] }, token)).status, 400);
  assert.equal((await call("POST", "/v1/register", { account: "zz", kdf: { ...KDF, memoryKiB: 1024 }, wrappedKey: WRAPPED, authKey: AUTH })).status, 400);
  assert.equal((await call("GET", "/v1/sync", null, "sai-token-sai-token-sai")).status, 401);
  assert.equal((await call("GET", "/v1/nope")).status, 404);

  const ext = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
  const ok = await call("GET", "/v1/health", null, null, "1.2.3.4", { origin: ext });
  assert.equal(ok.headers.get("access-control-allow-origin"), ext);
  const evil = await call("GET", "/v1/health", null, null, "1.2.3.4", { origin: "https://evil.example" });
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
});

test("thông báo lỗi theo ngôn ngữ của máy gọi (Accept-Language)", async () => {
  const { call } = await registered();
  const body = { account: "andy", authKey: b64(32, 9) };
  const en = await call("POST", "/v1/login", body, null, "5.6.7.8", { "accept-language": "en-US,en;q=0.9" });
  assert.equal(en.status, 401);
  assert.equal(en.body.error, "Wrong account name or master password.");
  const vi = await call("POST", "/v1/login", body, null, "5.6.7.8", { "accept-language": "vi-VN,vi;q=0.9,en;q=0.8" });
  assert.equal(vi.body.error, "Sai tên tài khoản hoặc mật khẩu chính.");
  const none = await call("POST", "/v1/login", body, null, "5.6.7.8"); // không nói ngôn ngữ: giữ tiếng Việt như trước
  assert.equal(none.body.error, "Sai tên tài khoản hoặc mật khẩu chính.");
  const fr = await call("GET", "/v1/khong-co", undefined, null, "5.6.7.8", { "accept-language": "fr-FR" });
  assert.equal(fr.status, 404);
  assert.equal(fr.body.error, "Not found.");
});

test("máy chủ mở: ai cũng đăng ký được, giới hạn theo IP và dung lượng", async () => {
  const { call, token } = await registered({ openSignup: true, maxAccountBytes: 300 });
  assert.equal((await call("GET", "/v1/health")).body.signup, "open");
  const reg = (account, ip) => call("POST", "/v1/register", { account, kdf: KDF, wrappedKey: WRAPPED, authKey: AUTH, device: "x" }, undefined, ip);
  // "Andy" đã tạo từ 1.2.3.4: thêm 4 tài khoản nữa là đủ 5.
  for (const a of ["minh@x.com", "lan@y.vn", "c-3", "d-4"]) assert.equal((await reg(a, "1.2.3.4")).status, 200);
  assert.equal((await reg("e-5", "1.2.3.4")).status, 429);
  assert.equal((await reg("e-5", "5.6.7.8")).status, 200);
  assert.equal((await reg("minh@x.com", "5.6.7.8")).status, 409);
  // Dung lượng: mỗi mục 108 ký tự, tối đa 300.
  const push = (changes) => call("POST", "/v1/push", { changes }, token);
  assert.equal((await push([{ id: "A", data: ITEM(1), baseRev: 0 }, { id: "B", data: ITEM(2), baseRev: 0 }])).status, 200);
  assert.equal((await push([{ id: "C", data: ITEM(3), baseRev: 0 }])).status, 413);
  // Sửa mục đã có thì không tính thêm.
  const pulled = await call("GET", "/v1/sync?since=0", undefined, token);
  const revA = pulled.body.items.find((i) => i.id === "A").rev;
  assert.equal((await push([{ id: "A", data: ITEM(4), baseRev: revA }])).status, 200);
});

test("máy chủ một chủ báo kiểu đăng ký", async () => {
  const { call } = setup();
  assert.equal((await call("GET", "/v1/health")).body.signup, "owner");
  assert.equal((await setup({ signupCode: "x" }).call("GET", "/v1/health")).body.signup, "code");
});

test("đẩy một lần nhiều mục (vượt giới hạn 100 tham số của D1) và xung đột hàng loạt", async () => {
  const { call, token } = await registered({ maxAccountBytes: 20_000_000 });
  const ids = Array.from({ length: 300 }, (_, i) => `id-${String(i).padStart(4, "0")}`);
  const first = await call("POST", "/v1/push", { changes: ids.map((id) => ({ id, baseRev: 0, data: ITEM(1) })) }, token);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.ok(first.body.results.every((r) => r.ok));
  // Gửi lại với baseRev cũ: cả 300 mục bị từ chối và máy chủ trả bản hiện tại của từng mục.
  const again = await call("POST", "/v1/push", { changes: ids.map((id) => ({ id, baseRev: 0, data: ITEM(2) })) }, token);
  assert.equal(again.status, 200, JSON.stringify(again.body));
  assert.ok(again.body.results.every((r) => !r.ok && r.current?.data === ITEM(1)));
  const pulled = await call("GET", "/v1/sync?since=0", null, token);
  assert.equal(pulled.status, 200, JSON.stringify(pulled.body));
});
