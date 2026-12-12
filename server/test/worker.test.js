// Chạy bản Cloudflare Worker (src/worker.js) với một D1 giả lập bằng node:sqlite.
// Không thay được việc thử trên Cloudflare thật, nhưng bắt được lỗi ở lớp nối D1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/worker.js";

function fakeD1() {
  const db = new DatabaseSync(":memory:");
  const run = ({ sql, params }) => {
    const st = db.prepare(sql);
    if (/^\s*(select|pragma)|returning/i.test(sql)) return { results: st.all(...params), meta: { changes: 0 } };
    const r = st.run(...params);
    return { results: [], meta: { changes: Number(r.changes) } };
  };
  return {
    prepare(sql) {
      return { bind: (...params) => ({ sql, params }) };
    },
    async batch(stmts) {
      db.exec("BEGIN");
      try {
        const out = stmts.map((s) => run(s.sql ? s : { sql: s, params: [] }));
        db.exec("COMMIT");
        return out;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

const ITEM = Buffer.alloc(48, 9).toString("base64");

test("Worker + D1: đăng ký, gửi, tải về", async () => {
  const env = { DB: fakeD1() };
  const call = async (method, path, body, token) => {
    const headers = { "content-type": "application/json", "cf-connecting-ip": "1.2.3.4" };
    if (token) headers.authorization = `Bearer ${token}`;
    const res = await worker.fetch(new Request(`https://usafe-sync.example.workers.dev${path}`, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    }), env);
    return { status: res.status, json: await res.json() };
  };
  assert.equal((await call("GET", "/v1/health")).status, 200);
  const kdf = { name: "argon2id", memoryKiB: 32768, iterations: 4, parallelism: 1, salt: Buffer.alloc(16, 1).toString("base64") };
  const authKey = Buffer.alloc(32, 7).toString("base64");
  const wrappedKey = Buffer.alloc(60, 3).toString("base64");
  const reg = await call("POST", "/v1/register", { account: "andy", kdf, wrappedKey, authKey, device: "Chrome" });
  assert.equal(reg.status, 200, JSON.stringify(reg.json));
  const token = reg.json.token;
  const push = await call("POST", "/v1/push", { changes: [{ id: "a1", data: ITEM, baseRev: 0 }] }, token);
  assert.equal(push.status, 200, JSON.stringify(push.json));
  assert.equal(push.json.results[0].ok, true);
  const pull = await call("GET", "/v1/sync?since=0", null, token);
  assert.equal(pull.json.items.length, 1);
  assert.equal(pull.json.items[0].data, ITEM);
  // Máy chủ chỉ nhận một tài khoản khi không đặt mã đăng ký
  const second = await call("POST", "/v1/register", { account: "khac", kdf, wrappedKey, authKey, device: "x" });
  assert.equal(second.status, 403);
});

test("Worker báo lỗi rõ khi chưa gắn D1", async () => {
  const res = await worker.fetch(new Request("https://x.workers.dev/v1/health"), {});
  assert.equal(res.status, 500);
});
