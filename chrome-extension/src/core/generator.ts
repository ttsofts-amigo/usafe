// Tạo mật khẩu ngẫu nhiên bằng crypto.getRandomValues, chọn ký tự đều nhau (không lệch).
import { t } from "../i18n";

export interface GeneratorOptions {
  length: number;
  lower: boolean;
  upper: boolean;
  digits: boolean;
  symbols: boolean;
  avoidAmbiguous: boolean;
}

export const DEFAULT_GENERATOR: GeneratorOptions = {
  length: 20, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: true,
};

const SETS = {
  lower: "abcdefghijklmnopqrstuvwxyz",
  upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  digits: "0123456789",
  symbols: "!@#$%^&*()-_=+[]{};:,.?/",
};
const AMBIGUOUS = new Set("Il1O0o");

/** Số nguyên ngẫu nhiên đều trong [0, max). Loại bỏ giá trị dư để không lệch. */
export function randomInt(max: number): number {
  if (max < 1 || max > 0x100000000) throw new RangeError("max");
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % max;
  }
}

export function generatePassword(o: GeneratorOptions = DEFAULT_GENERATOR): string {
  const groups = (Object.keys(SETS) as (keyof typeof SETS)[])
    .filter((k) => o[k])
    .map((k) => [...SETS[k]].filter((c) => !(o.avoidAmbiguous && AMBIGUOUS.has(c))).join(""));
  if (groups.length === 0) throw new RangeError(t().needCharset);
  const length = Math.max(Math.min(Math.floor(o.length), 128), Math.max(groups.length, 8));
  const all = groups.join("");
  const chars = groups.map((g) => g[randomInt(g.length)]); // mỗi loại ít nhất một ký tự
  while (chars.length < length) chars.push(all[randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
