// 03_events/alliance-mail-daily.md（曜日別の同盟メールのひな形）から、
// メール作成ページ用の mail-data.json を作るスクリプト。
// 使い方: lastz フォルダで `node web/build-mail.mjs`
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(WEB, "..", "03_events", "alliance-mail-daily.md");
const OUT = path.join(WEB, "mail-data.json");

const md = fs.readFileSync(SRC, "utf8").replace(/^﻿/, "").replace(/\r\n/g, "\n");
const DAYS = ["月", "火", "水", "木", "金", "土", "日"];

const mails = [];
for (const section of md.split(/^## /m).slice(1)) {
  const heading = section.split("\n")[0].trim(); // 例: 月曜 1日目 改造車強化
  const day = heading[0];
  if (!DAYS.includes(day)) continue;
  const blocks = [...section.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1].replace(/\n+$/, ""));
  if (blocks.length < 2) throw new Error(`「${heading}」に件名と本文のコードブロックがありません`);
  mails.push({ day, heading, subject: blocks[0].trim(), body: blocks[1] });
}

const missing = DAYS.filter((d) => !mails.some((m) => m.day === d));
if (missing.length) throw new Error(`ひな形が見つからない曜日: ${missing.join("・")}`);
mails.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));

const updated = (md.match(/最終更新:\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || "";
fs.writeFileSync(OUT, JSON.stringify({ updated, mails }, null, 2) + "\n");

for (const m of mails) console.log(`${m.day}: ${m.subject}（本文 ${[...m.body].length}文字）`);
console.log(`→ ${path.relative(process.cwd(), OUT)} を書き出しました`);
