// Kiểm tra định tuyến của Worker trang giới thiệu: node --test test/ (sau khi chạy node build.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../dist/worker.js";

const get = (path, method = "GET") => worker.fetch(new Request("https://usafe.amigostudio.app" + path, { method }));

test("trang chính, tiếng Anh, quyền riêng tư", async () => {
  for (const [path, lang] of [["/", "vi"], ["/en/", "en"], ["/privacy", "vi"]]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.match(r.headers.get("content-type"), /text\/html/);
    assert.match(await r.text(), new RegExp(`<html lang="${lang}">`));
    assert.match(r.headers.get("content-security-policy"), /default-src 'none'/);
  }
});

test("chuyển hướng về địa chỉ gọn", async () => {
  for (const [from, to] of [["/privacy/", "/privacy"], ["/en", "/en/"], ["/index.html", "/"], ["/privacy/index.html", "/privacy"], ["/en/index.html", "/en/"]]) {
    const r = await get(from);
    assert.equal(r.status, 301, from);
    assert.equal(r.headers.get("location"), "https://usafe.amigostudio.app" + to, from);
  }
});

test("file tĩnh và trang không có", async () => {
  const font = await get("/fonts/bvp-800-vietnamese.woff2");
  assert.equal(font.status, 200);
  assert.equal(font.headers.get("content-type"), "font/woff2");
  assert.match(font.headers.get("cache-control"), /immutable/);
  assert.ok((await font.arrayBuffer()).byteLength > 5000);
  const missing = await get("/khong-co");
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /Không có trang này/);
  assert.equal((await get("/", "POST")).status, 405);
});
