// Đóng gói extension vào thư mục dist/. Chạy: npm run build
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });
await build({
  entryPoints: ["src/popup.ts", "src/options.ts", "src/background.ts"],
  outdir: "dist",
  bundle: true,
  format: "esm",
  target: "chrome116",
  minify: false,
  sourcemap: false,
  legalComments: "none",
});
// Content script không được là ES module: đóng gói riêng dạng IIFE.
await build({
  entryPoints: ["src/capture.ts"],
  outdir: "dist",
  bundle: true,
  format: "iife",
  target: "chrome116",
  legalComments: "none",
});
cpSync("public", "dist", { recursive: true });
for (const f of ["popup.html", "options.html", "popup.css"]) cpSync(`src/${f}`, `dist/${f}`);
console.log("Đã đóng gói vào dist/");
