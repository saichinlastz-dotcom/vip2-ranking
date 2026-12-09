// ランキングのPDFを pdf/ に作る（build.mjs の最後から自動で呼ばれる。単独でも実行できる）
//   node web/build-pdf.mjs          … まだないPDFと、各ランキングの最新週だけ作る
//   node web/build-pdf.mjs --all    … すべて作り直す（改名・脱退の修正を過去のPDFにも反映したいとき）
// しくみ: web フォルダを一時的なローカルサーバーで配信し、Edge（または Chrome）で
// 印刷ページ（index.html#/print/種類/日付）を開いてPDFに保存する。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const run = promisify(execFile); // 同期実行だと同じプロセスのサーバーが止まるので非同期で呼ぶ
import { fileURLToPath } from "node:url";

const WEB = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(WEB, "pdf");
const ALL = process.argv.includes("--all");

// ---- ブラウザを探す ----
const candidates = [
  process.env.PDF_BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter(Boolean);
const browser = candidates.find((p) => fs.existsSync(p));
if (!browser) {
  console.log("PDF: Edge / Chrome が見つからないため、PDFは作りませんでした（環境変数 PDF_BROWSER で場所を指定できます）。");
  process.exit(0);
}

// ---- 作るPDFの一覧 ----
const data = JSON.parse(fs.readFileSync(path.join(WEB, "data.json"), "utf8"));
const jobs = []; // { name, hash, latest }
for (const kind of ["power", "arena"]) {
  (data[kind] ?? []).forEach((p, i, a) => jobs.push({ name: `${kind}-${p.date}`, hash: `print/${kind}/${p.date}`, latest: i === a.length - 1 }));
}
(data.vs ?? []).forEach((v, i, a) => jobs.push({ name: `vs-${v.start}`, hash: `print/vs/${v.start}`, latest: i === a.length - 1 }));
if (data.season1) jobs.push({ name: `season1-${data.season1.powerDate}`, hash: "print/season1", latest: true });

fs.mkdirSync(OUT, { recursive: true });
const todo = jobs.filter((j) => ALL || j.latest || !fs.existsSync(path.join(OUT, `${j.name}.pdf`)));

// ---- 一時的なローカルサーバー ----
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(WEB, p);
  if (!f.startsWith(WEB)) { res.writeHead(403).end(); return; }
  fs.readFile(f, (e, b) => {
    if (e) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }).end(b);
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/index.html`;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pdf-profile-")); // 普段使いのブラウザと干渉しないよう別プロファイル

let made = 0;
const failed = [];
try {
  for (const j of todo) {
    const file = path.join(OUT, `${j.name}.pdf`);
    try {
      await run(browser, [
        "--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`,
        "--no-pdf-header-footer", "--virtual-time-budget=8000",
        `--print-to-pdf=${file}`, `${base}#/${j.hash}`,
      ], { timeout: 60000 });
      if (!fs.existsSync(file) || fs.statSync(file).size < 2000) throw new Error("PDFが空です");
      made++;
    } catch (e) {
      failed.push(`${j.name}（${e.message}）`);
    }
  }
} finally {
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

// ---- 画面がボタンを出すための一覧 ----
const exist = jobs.map((j) => j.name).filter((n) => fs.existsSync(path.join(OUT, `${n}.pdf`)));
fs.writeFileSync(path.join(OUT, "index.json"), JSON.stringify(exist));

console.log(`PDF: ${made}件作成しました（pdf/ に全${exist.length}件）`);
if (failed.length) {
  console.log(`PDF: 作れなかったもの（${failed.length}件）:`);
  for (const f of failed) console.log(`  - ${f}`);
}
