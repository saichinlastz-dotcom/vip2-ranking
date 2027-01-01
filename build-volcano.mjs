// 03_events/volcano-war.md から web/volcano.html を作るスクリプト。
// 使い方（lastz フォルダで）: node web/build-volcano.mjs
// - 「## 」の章ごとにカードにする。
// - 「TODO:」は「未確定」の目印に置きかえる。
// - 「未確認事項」の章（TODO の一覧）はページに載せない。
// - 画像 ![説明](../assets/images/xxx.png) は web/img/ にコピーして載せる。
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "03_events", "volcano-war.md");
const out = join(here, "volcano.html");
const SKIP_SECTION = /未確認事項/;

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function inline(text) {
  let s = esc(text);
  s = s.replace(/`TODO:`/g, "TODO:");
  s = s.replace(/TODO:\s*/g, '<span class="tbd">未確定</span> ');
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  s = s.replace(/(^|[\s（(])(https?:\/\/[^\s<）)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  return s;
}

const md = readFileSync(src, "utf8").replace(/\r\n/g, "\n").split("\n");
let title = "火山争奪戦";
let updated = "";
const html = [];
let inCard = false;
let skipping = false;
let list = null; // "ul" | "ol"
let table = null; // 行の配列

function closeList() { if (list) { html.push(`</${list}>`); list = null; } }
function closeTable() {
  if (!table) return;
  const cells = (row) => row.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const [head, , ...body] = table;
  html.push('<div class="table-wrap"><table><thead><tr>');
  html.push(cells(head).map((c) => `<th>${inline(c)}</th>`).join(""));
  html.push("</tr></thead><tbody>");
  for (const r of body) {
    const cs = cells(r);
    const hl = cs.some((c) => c.includes("この同盟の担当")) ? ' class="ours"' : "";
    html.push(`<tr${hl}>` + cs.map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>");
  }
  html.push("</tbody></table></div>");
  table = null;
}
function closeBlocks() { closeList(); closeTable(); }
function closeCard() { closeBlocks(); if (inCard) { html.push("</section>"); inCard = false; } }

for (const line of md) {
  if (line.startsWith("# ")) { title = line.slice(2).trim(); continue; }
  if (line.startsWith("## ")) {
    closeCard();
    skipping = SKIP_SECTION.test(line);
    if (skipping) continue;
    html.push(`<section class="card"><h2>${inline(line.slice(3).trim())}</h2>`);
    inCard = true;
    continue;
  }
  if (skipping) continue;
  if (line.startsWith("> ")) {
    closeBlocks();
    const m = line.match(/最終更新:\s*(\d{4}-\d{2}-\d{2})/);
    if (m) updated = m[1];
    html.push(`<p class="meta">${inline(line.slice(2))}</p>`);
    continue;
  }
  if (line.startsWith("### ")) { closeBlocks(); html.push(`<h3>${inline(line.slice(4))}</h3>`); continue; }
  if (line.startsWith("|")) { closeList(); (table ??= []).push(line); continue; }
  closeTable();
  let m;
  if ((m = line.match(/^- (.*)/))) {
    if (list !== "ul") { closeList(); html.push("<ul>"); list = "ul"; }
    html.push(`<li>${inline(m[1])}</li>`);
    continue;
  }
  if ((m = line.match(/^\d+\. (.*)/))) {
    if (list !== "ol") { closeList(); html.push("<ol>"); list = "ol"; }
    html.push(`<li>${inline(m[1])}</li>`);
    continue;
  }
  closeList();
  if (!line.trim()) continue;
  const img = line.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
  if (img) {
    // md からの相対パスの画像を web/img/ にコピーして載せる
    const name = basename(img[2]);
    mkdirSync(join(here, "img"), { recursive: true });
    copyFileSync(resolve(dirname(src), img[2]), join(here, "img", name));
    html.push(`<figure><img src="img/${encodeURI(name)}" alt="${esc(img[1])}" loading="lazy"></figure>`);
    continue;
  }
  const bold = line.match(/^\*\*(.+)\*\*$/);
  html.push(bold ? `<h4>${inline(bold[1])}</h4>` : `<p>${inline(line)}</p>`);
}
closeCard();

const page = `<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)} | Last Z</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@400;700&display=swap">
  <link rel="stylesheet" href="style.css">
  <link rel="stylesheet" href="doc.css">
</head>
<body>
  <!-- このファイルは build-volcano.mjs が 03_events/volcano-war.md から自動生成します。手で編集しないでください。 -->
  <header class="site-header">
    <h1>${esc(title)}</h1>
    <nav class="tabs">
      <a href="./">ランキング</a>
      <a href="volcano.html" class="active">火山争奪戦</a>
    </nav>
  </header>
  <main class="doc">
${html.join("\n")}
  </main>
  <footer class="site-footer">
    <p>時刻は JST（日本時間）と UTC（サーバー時刻）を併記しています。</p>
    ${updated ? `<p>最終更新: ${updated}</p>` : ""}
  </footer>
</body>
</html>
`;
writeFileSync(out, page);
console.log(`volcano.html を作成しました（最終更新: ${updated || "不明"}）`);
