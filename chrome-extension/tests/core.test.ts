import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { argon2idRaw, deriveMasterKey, encodeUtf8, fromBase64, toBase64, DecryptError } from "../src/core/crypto";
import {
  changeMasterPassword, createVault, decryptAll, deleteItem, encryptItem, parseVaultFile, unlockVault, upsertItem, VaultItem,
} from "../src/core/vault";
import { hostOf, urlMatches } from "../src/core/match";
import { generatePassword, randomInt } from "../src/core/generator";

const vectors = JSON.parse(
  readFileSync(fileURLToPath(new URL("../../test-vectors/vectors.json", import.meta.url)), "utf8"),
);
const FAST = { memoryKiB: 19456, iterations: 2 }; // tham số nhỏ cho test nhanh

describe("test vector dùng chung (tạo bằng libsodium + pyca/cryptography)", () => {
  it("Argon2id khớp libsodium", async () => {
    const v = vectors.kdfSmall;
    const key = await argon2idRaw(encodeUtf8(v.password), encodeUtf8(v.salt), v.memoryKiB, v.iterations);
    expect(toBase64(key)).toBe(v.key);
  });

  it("khoá chủ từ master password tiếng Việt khớp", async () => {
    const key = await deriveMasterKey(vectors.password, vectors.vault.kdf);
    expect(toBase64(key)).toBe(vectors.masterKey);
  });

  it("mật khẩu gõ dạng NFD vẫn ra cùng khoá", async () => {
    const key = await deriveMasterKey(vectors.password.normalize("NFD"), vectors.vault.kdf);
    expect(toBase64(key)).toBe(vectors.masterKey);
  });

  it("mở vault mẫu và đọc đúng các mục", async () => {
    const file = parseVaultFile(vectors.vault);
    const key = await unlockVault(file, vectors.password);
    expect(toBase64(key)).toBe(vectors.vaultKey);
    const items = await decryptAll(key, file);
    expect(items).toEqual(vectors.items.map((x: any) => ({ id: x.id, item: x.item })));
  });

  it("sai mật khẩu thì báo lỗi", async () => {
    await expect(unlockVault(parseVaultFile(vectors.vault), "sai")).rejects.toBeInstanceOf(DecryptError);
  });
});

describe("vault", () => {
  const item: VaultItem = {
    title: "Ngân hàng", username: "andy", password: "p@ss", urls: ["https://bank.example"],
    notes: "", createdAt: "2026-12-12T00:00:00Z", updatedAt: "2026-12-12T00:00:00Z",
  };

  it("tạo, thêm, sửa, xoá, mở lại", async () => {
    const { file, vaultKey } = await createVault("mật khẩu dài 123", FAST);
    let f = await upsertItem(file, vaultKey, "ID-1", item);
    f = await upsertItem(f, vaultKey, "ID-2", { ...item, title: "Thứ hai" });
    f = await upsertItem(f, vaultKey, "ID-1", { ...item, password: "mới" });
    const roundTrip = parseVaultFile(JSON.parse(JSON.stringify(f)));
    const key2 = await unlockVault(roundTrip, "mật khẩu dài 123");
    const all = await decryptAll(key2, roundTrip);
    expect(all.map((x) => [x.id, x.item.password])).toEqual([["ID-2", "p@ss"], ["ID-1", "mới"]]);
    expect(deleteItem(roundTrip, "ID-2").items.map((x) => x.id)).toEqual(["ID-1"]);
  });

  it("mỗi lần mã hoá dùng nonce mới", async () => {
    const { vaultKey } = await createVault("x".repeat(12), FAST);
    const a = await encryptItem(vaultKey, "A", item);
    const b = await encryptItem(vaultKey, "A", item);
    expect(a.data).not.toBe(b.data);
  });

  it("không cho đổi chỗ bản mã giữa hai mục (AAD gắn với id)", async () => {
    const { file, vaultKey } = await createVault("x".repeat(12), FAST);
    const f = await upsertItem(file, vaultKey, "A", item);
    const swapped = { ...f, items: [{ id: "B", data: f.items[0].data }] };
    await expect(decryptAll(vaultKey, swapped)).rejects.toBeInstanceOf(DecryptError);
  });

  it("bản mã bị sửa một bit thì báo lỗi", async () => {
    const { file, vaultKey } = await createVault("x".repeat(12), FAST);
    const f = await upsertItem(file, vaultKey, "A", item);
    const raw = fromBase64(f.items[0].data);
    raw[20] ^= 1;
    await expect(decryptAll(vaultKey, { ...f, items: [{ id: "A", data: toBase64(raw) }] })).rejects.toBeInstanceOf(DecryptError);
  });

  it("đổi master password giữ nguyên dữ liệu, mật khẩu cũ hết dùng được", async () => {
    const { file, vaultKey } = await createVault("cũ cũ cũ cũ", FAST);
    const f = await upsertItem(file, vaultKey, "A", item);
    const g = await changeMasterPassword(f, "cũ cũ cũ cũ", "mới mới mới");
    expect(g.kdf.salt).not.toBe(f.kdf.salt);
    await expect(unlockVault(g, "cũ cũ cũ cũ")).rejects.toBeInstanceOf(DecryptError);
    const k = await unlockVault(g, "mới mới mới");
    expect((await decryptAll(k, g))[0].item).toEqual(item);
  });

  it("từ chối file lạ hoặc tham số nguy hiểm", () => {
    expect(() => parseVaultFile({ format: "khác" })).toThrow();
    expect(() => parseVaultFile({ ...vectors.vault, version: 2 })).toThrow();
    expect(() => parseVaultFile({ ...vectors.vault, kdf: { ...vectors.vault.kdf, memoryKiB: 8 } })).toThrow();
    expect(() => parseVaultFile({ ...vectors.vault, kdf: { ...vectors.vault.kdf, memoryKiB: 1 << 30 } })).toThrow();
    expect(() => parseVaultFile({ ...vectors.vault, items: [{ id: "../x", data: "" }] })).toThrow();
  });
});

describe("so khớp tên miền", () => {
  it("hostOf", () => {
    expect(hostOf("github.com")).toBe("github.com");
    expect(hostOf(" https://Accounts.Google.com/login ")).toBe("accounts.google.com");
    expect(hostOf("javascript:alert(1)")).toBeNull();
    expect(hostOf("")).toBeNull();
  });

  it("khớp đúng tên miền và tên miền con", () => {
    expect(urlMatches("https://github.com/login", ["github.com"])).toBe(true);
    expect(urlMatches("https://gist.github.com/", ["https://github.com"])).toBe(true);
    expect(urlMatches("https://www.example.com/", ["example.com"])).toBe(true);
    expect(urlMatches("https://example.com/", ["https://www.example.com"])).toBe(true);
  });

  it("không khớp trang giả mạo", () => {
    expect(urlMatches("https://github.com.evil.io/", ["github.com"])).toBe(false);
    expect(urlMatches("https://evilgithub.com/", ["github.com"])).toBe(false);
    expect(urlMatches("https://github.com/", ["gist.github.com"])).toBe(false);
    expect(urlMatches("file:///etc/passwd", ["github.com"])).toBe(false);
  });

  it("trang http chỉ khớp khi đã lưu địa chỉ http", () => {
    expect(urlMatches("http://router.local/", ["router.local"])).toBe(false);
    expect(urlMatches("http://router.local/", ["http://router.local"])).toBe(true);
  });
});

describe("tạo mật khẩu", () => {
  it("đủ độ dài và đủ loại ký tự", () => {
    for (let i = 0; i < 200; i++) {
      const p = generatePassword({ length: 16, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: true });
      expect(p).toHaveLength(16);
      expect(p).toMatch(/[a-z]/);
      expect(p).toMatch(/[A-Z]/);
      expect(p).toMatch(/[0-9]/);
      expect(p).toMatch(/[^A-Za-z0-9]/);
      expect(p).not.toMatch(/[Il1O0o]/);
    }
  });

  it("chỉ chữ số", () => {
    expect(generatePassword({ length: 10, lower: false, upper: false, digits: true, symbols: false, avoidAmbiguous: false })).toMatch(/^\d{10}$/);
  });

  it("randomInt phân bố đều (kiểm tra thô)", () => {
    const counts = new Array(6).fill(0);
    for (let i = 0; i < 60000; i++) counts[randomInt(6)]++;
    for (const c of counts) expect(Math.abs(c - 10000)).toBeLessThan(600);
  });
});

describe("hai ngôn ngữ", () => {
  it("bản tiếng Anh có đủ mọi khoá của bản tiếng Việt, không khoá nào rỗng", async () => {
    const { t } = await import("../src/i18n");
    const g = globalThis as any;
    const saved = g.chrome;
    try {
      g.chrome = { i18n: { getUILanguage: () => "vi" } };
      const viMsgs = t();
      g.chrome = { i18n: { getUILanguage: () => "en-GB" } };
      const enMsgs = t();
      expect(enMsgs).not.toBe(viMsgs);
      expect(Object.keys(enMsgs).sort()).toEqual(Object.keys(viMsgs).sort());
      for (const [k, v] of Object.entries(enMsgs)) {
        const text = typeof v === "function" ? (v as (...a: unknown[]) => string)(1, 2, 3) : v;
        expect(String(text).trim(), k).not.toBe("");
      }
      expect(enMsgs.unlock).toBe("Unlock");
      g.chrome = { i18n: { getUILanguage: () => "vi-VN" } };
      expect(t().unlock).toBe("Mở khoá");
    } finally {
      g.chrome = saved;
    }
  });
});
