import { describe, expect, it } from "vitest";
import { createVault, decryptItem, encryptItem, contentKey, itemFromJson, itemToJson, withPasswordHistory, VaultItem, HISTORY_LIMIT } from "../src/core/vault";
import { base32Decode, parseTotp, totpCode, totpRemaining } from "../src/core/totp";
import { analyzeHealth, passwordScore, isWeak } from "../src/core/health";
import { pwnedCounts, sha1Hex } from "../src/core/pwned";
import { importCsv, newOnly, parseCsv } from "../src/core/csv";
import { equivalentSites, urlMatches } from "../src/core/match";
import { decideCapture, updatedItem } from "../src/core/capture";

const item = (o: Partial<VaultItem> = {}): VaultItem => ({
  title: "GitHub", username: "minh", password: "pw-1", urls: ["https://github.com"], notes: "",
  createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...o,
});

describe("định dạng mục: giữ trường lạ", () => {
  it("mục đăng nhập ghi ra giống hệt bản cũ (không thêm khoá mới)", () => {
    expect(Object.keys(itemToJson(item()))).toEqual(["title", "username", "password", "urls", "notes", "createdAt", "updatedAt"]);
  });

  it("trường và loại mục chưa biết được giữ nguyên qua mã hoá/giải mã", async () => {
    const { vaultKey } = await createVault("mật khẩu dài dài", { memoryKiB: 19456, iterations: 2 });
    const fromFuture = itemFromJson({ ...itemToJson(item()), type: "passport", passkeys: [{ id: "x" }], futureFlag: true });
    expect(fromFuture.extra).toEqual({ type: "passport", passkeys: [{ id: "x" }], futureFlag: true });
    const enc = await encryptItem(vaultKey, "A", { ...fromFuture, notes: "sửa ở bản cũ" });
    const back = await decryptItem(vaultKey, enc);
    expect(back.notes).toBe("sửa ở bản cũ");
    expect(itemToJson(back)).toMatchObject({ type: "passport", passkeys: [{ id: "x" }], futureFlag: true });
  });

  it("các trường mới đọc/ghi đúng", () => {
    const it2 = itemFromJson({ ...itemToJson(item()), type: "card", totp: "JBSWY3DPEHPK3PXP",
      card: { holder: "A", number: "4111", expiry: "01/30", cvv: "123" }, history: [{ password: "old", changedAt: "x" }] });
    expect(it2.type).toBe("card");
    expect(it2.card?.number).toBe("4111");
    expect(it2.history).toEqual([{ password: "old", changedAt: "x" }]);
    expect(it2.extra).toBeUndefined();
  });

  it("so sánh nội dung tính cả trường mới, không tính thời gian", () => {
    expect(contentKey(item())).toBe(contentKey(item({ updatedAt: "2027-01-01T00:00:00Z" })));
    expect(contentKey(item())).not.toBe(contentKey(item({ totp: "JBSWY3DPEHPK3PXP" })));
    expect(contentKey(item({ extra: { a: 1, b: 2 } }))).toBe(contentKey(item({ extra: { b: 2, a: 1 } })));
  });
});

describe("lịch sử mật khẩu", () => {
  it("đổi mật khẩu thì mật khẩu cũ vào đầu lịch sử, tối đa 5", () => {
    let cur = item();
    for (let i = 2; i <= 8; i++) cur = withPasswordHistory(cur, { ...cur, password: `pw-${i}` }, `2026-0${Math.min(i, 9)}-01T00:00:00Z`);
    expect(cur.password).toBe("pw-8");
    expect(cur.history!.map((h) => h.password)).toEqual(["pw-7", "pw-6", "pw-5", "pw-4", "pw-3"]);
    expect(cur.history!.length).toBe(HISTORY_LIMIT);
  });
  it("không đổi mật khẩu thì không thêm; quay lại mật khẩu cũ thì bỏ nó khỏi lịch sử", () => {
    const a = withPasswordHistory(item(), item({ notes: "x" }));
    expect(a.history).toBeUndefined();
    const b = withPasswordHistory(item(), item({ password: "pw-2" }));
    const c = withPasswordHistory(b, { ...b, password: "pw-1" });
    expect(c.history!.map((h) => h.password)).toEqual(["pw-2"]);
  });
});

describe("TOTP (RFC 6238)", () => {
  const ascii = (s: string) => new TextEncoder().encode(s);
  it("vector mẫu SHA-1/256/512, 8 chữ số", async () => {
    const cases: [string, "SHA-1" | "SHA-256" | "SHA-512", number, string][] = [
      ["12345678901234567890", "SHA-1", 59, "94287082"],
      ["12345678901234567890", "SHA-1", 1111111109, "07081804"],
      ["12345678901234567890", "SHA-1", 1234567890, "89005924"],
      ["12345678901234567890", "SHA-1", 20000000000, "65353130"],
      ["12345678901234567890123456789012", "SHA-256", 59, "46119246"],
      ["1234567890123456789012345678901234567890123456789012345678901234", "SHA-512", 59, "90693936"],
    ];
    for (const [secret, algorithm, time, code] of cases)
      expect(await totpCode({ secret: ascii(secret), digits: 8, period: 30, algorithm }, time)).toBe(code);
  });
  it("đọc URI otpauth và base32", async () => {
    expect([...base32Decode("MZXW6===")!]).toEqual([...ascii("foo")]);
    expect(base32Decode("1!")).toBeNull();
    const spec = parseTotp("otpauth://totp/GitHub:minh?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=GitHub&digits=8")!;
    expect(spec.digits).toBe(8);
    expect(await totpCode(spec, 59)).toBe("94287082");
    expect(parseTotp("gezd gnbv gy3t qojq gezd gnbv gy3t qojq")!.digits).toBe(6);
    expect(parseTotp("otpauth://hotp/x?secret=GEZDGNBVGY3TQOJQ")).toBeNull();
    expect(parseTotp("không phải khoá")).toBeNull();
    expect(totpRemaining(spec, 59)).toBe(1);
  });
});

describe("sức khoẻ mật khẩu", () => {
  it("chấm điểm", () => {
    for (const w of ["123456", "Password123!", "matkhau2024", "aaaaaaaaaaaa", "abcdefgh1234", "qwerty"]) expect(isWeak(w), w).toBe(true);
    for (const s of ["q7#Vt2!mXr9$Lp4w", "correct-horse-battery-staple-42", "X9v!kL2@pQ8#zR"]) expect(isWeak(s), s).toBe(false);
    expect(passwordScore("")).toBe(0);
  });
  it("tìm mật khẩu yếu, dùng lại, cũ", () => {
    const now = Date.parse("2027-06-01T00:00:00Z");
    const r = analyzeHealth([
      { id: "a", item: item({ password: "q7#Vt2!mXr9$Lp4w", createdAt: "2027-05-01T00:00:00Z" }) },
      { id: "b", item: item({ password: "q7#Vt2!mXr9$Lp4w", createdAt: "2027-05-01T00:00:00Z" }) },
      { id: "c", item: item({ password: "123456", createdAt: "2027-05-01T00:00:00Z" }) },
      { id: "d", item: item({ password: "X9v!kL2@pQ8#zR", createdAt: "2025-01-01T00:00:00Z" }) },
      { id: "e", item: item({ type: "note", password: "", notes: "x" }) },
    ], now);
    expect(r).toEqual({ weak: ["c"], reused: [["a", "b"]], old: ["d"], total: 4 });
  });
});

describe("kiểm tra mật khẩu bị lộ", () => {
  it("chỉ gửi 5 ký tự đầu của SHA-1 và so khớp trên máy", async () => {
    expect(await sha1Hex("password")).toBe("5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8");
    const urls: string[] = [];
    const fake = async (url: string, init: RequestInit) => {
      urls.push(url);
      expect((init.headers as Record<string, string>)["Add-Padding"]).toBe("true");
      return new Response("1E4C9B93F3F0682250B6CF8331B7EE68FD8:9659365\r\nFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:0\r\n");
    };
    const r = await pwnedCounts(["password", "q7#Vt2!mXr9$Lp4w", "password"], fake);
    expect(r.get("password")).toBe(9659365);
    expect(r.get("q7#Vt2!mXr9$Lp4w")).toBe(0);
    expect(urls.every((u) => /\/range\/[0-9A-F]{5}$/.test(u))).toBe(true);
    expect(urls.length).toBe(2);
  });
});

describe("nhập CSV", () => {
  it("tách CSV có ngoặc kép, xuống dòng trong ô, CRLF, BOM", () => {
    expect(parseCsv('﻿a,b\r\n"x, ""y""","dòng 1\ndòng 2"\r\n')).toEqual([["a", "b"], ['x, "y"', "dòng 1\ndòng 2"]]);
  });

  it("LastPass: đăng nhập, ghi chú bảo mật, thẻ, Wi-Fi, TOTP", () => {
    const csv = [
      "url,username,password,totp,extra,name,grouping,fav",
      "https://github.com/login,minh,pw1,JBSWY3DPEHPK3PXP,ghi chú,GitHub,Dev,0",
      "http://sn,,,,Nội dung bí mật,Ghi chú riêng,,0",
      '"http://sn",,,,"NoteType:Credit Card\nLanguage:en-US\nName on Card:MINH NGUYEN\nType:Visa\nNumber:4111 1111 1111 1111\nSecurity Code:123\nStart Date:,\nExpiration Date:January,2029\nNotes:thẻ chính",Visa,,0',
      '"http://sn",,,,"NoteType:Wi-Fi Password\nSSID:NhaMinh\nPassword:wifi-pass\nConnection Type:WPA2\nNotes:",Wi-Fi nhà,,0',
      ",,,,,,,",
    ].join("\n");
    const r = importCsv(csv, "2026-12-13T00:00:00Z");
    expect(r.format).toBe("lastpass");
    expect(r.skippedRows).toBe(0);
    const [login, note, card, wifi] = r.items;
    expect(login).toMatchObject({ title: "GitHub", username: "minh", password: "pw1", urls: ["https://github.com/login"], notes: "ghi chú", totp: "JBSWY3DPEHPK3PXP" });
    expect(note).toMatchObject({ type: "note", title: "Ghi chú riêng", notes: "Nội dung bí mật", urls: [] });
    expect(card).toMatchObject({ type: "card", title: "Visa", notes: "thẻ chính", card: { holder: "MINH NGUYEN", number: "4111111111111111", expiry: "01/29", cvv: "123" } });
    expect(wifi).toMatchObject({ type: "wifi", password: "wifi-pass", wifi: { ssid: "NhaMinh", security: "WPA2" } });
  });

  it("Chrome, Bitwarden, 1Password/Safari, Firefox", () => {
    expect(importCsv("name,url,username,password,note\nshopee.vn,https://shopee.vn/,minh,pw,").items[0])
      .toMatchObject({ title: "shopee.vn", urls: ["https://shopee.vn/"], username: "minh", password: "pw" });
    const bw = importCsv("folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,Gmail,,,0,https://accounts.google.com,a@gmail.com,pw,otpauth://totp/x?secret=JBSWY3DPEHPK3PXP\n,,note,Mã két,1234,,0,,,,");
    expect(bw.format).toBe("bitwarden");
    expect(bw.items[0]).toMatchObject({ title: "Gmail", username: "a@gmail.com", totp: "otpauth://totp/x?secret=JBSWY3DPEHPK3PXP" });
    expect(bw.items[1]).toMatchObject({ type: "note", title: "Mã két", notes: "1234" });
    const op = importCsv("Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes\nFigma,figma.com,m@x.com,pw,,false,false,,");
    expect(op.format).toBe("1password");
    expect(op.items[0].urls).toEqual(["https://figma.com"]);
    const ff = importCsv('"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"\n"https://netflix.com","m@x.com","pw",,"https://netflix.com","{x}","1","1","1"');
    expect(ff.format).toBe("firefox");
    expect(ff.items[0]).toMatchObject({ title: "netflix.com", username: "m@x.com" });
  });

  it("bỏ mục đã có hoặc lặp lại", () => {
    const existing = [item()];
    const incoming = [item({ urls: ["https://www.github.com/login"] }), item({ username: "khac" }), item({ username: "khac" })];
    const r = newOnly(existing, incoming);
    expect(r.add.length).toBe(1);
    expect(r.duplicates).toBe(2);
  });

  it("file không có cột mật khẩu thì báo lỗi", () => {
    expect(() => importCsv("a,b\n1,2")).toThrow();
  });
});

describe("tên miền tương đương", () => {
  it("chỉ các nhóm đã khai báo", () => {
    expect(urlMatches("https://www.youtube.com/", ["https://accounts.google.com"])).toBe(true);
    expect(urlMatches("https://login.live.com/", ["outlook.com"])).toBe(true);
    expect(urlMatches("https://evilgoogle.com/", ["google.com"])).toBe(false);
    expect(urlMatches("https://google.com.evil.io/", ["google.com"])).toBe(false);
    expect(equivalentSites("icloud.com", "apple.com")).toBe(true);
    expect(equivalentSites("github.com", "gitlab.com")).toBe(false);
  });
});

describe("hỏi lưu khi đăng nhập", () => {
  const entries = [{ id: "1", item: item() }, { id: "2", item: item({ title: "Ghi chú", type: "note", urls: ["https://github.com"] }) }];
  it("đã có, cập nhật, mới", () => {
    expect(decideCapture(entries, "https://github.com/session", "minh", "pw-1")).toEqual({ kind: "same" });
    expect(decideCapture(entries, "https://github.com/session", "MINH ", "pw-2")).toEqual({ kind: "update", id: "1", title: "GitHub" });
    expect(decideCapture(entries, "https://github.com/session", "khac", "pw-2")).toEqual({ kind: "new", title: "github.com" });
    expect(decideCapture(entries, "https://www.gitlab.com/", "minh", "pw-1")).toEqual({ kind: "new", title: "gitlab.com" });
  });
  it("cập nhật giữ mật khẩu cũ trong lịch sử", () => {
    const u = updatedItem(item(), "pw-2", "2026-12-13T00:00:00Z");
    expect(u.password).toBe("pw-2");
    expect(u.history).toEqual([{ password: "pw-1", changedAt: "2026-12-13T00:00:00Z" }]);
  });
});
