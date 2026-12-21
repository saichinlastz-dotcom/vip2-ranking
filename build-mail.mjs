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
const EVENT_MARK = "{同盟イベント}";
const NEXT_WEEK_MARK = "{来週の同盟イベント}";

const mails = [];
let events = null;
for (const section of md.split(/^## /m).slice(1)) {
  const heading = section.split("\n")[0].trim(); // 例: 月曜 1日目 改造車強化

  if (heading.startsWith("同盟イベントの基本の予定")) {
    events = parseEventTable(section, heading);
    continue;
  }

  const day = heading[0];
  if (!DAYS.includes(day)) continue;
  const blocks = [...section.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1].replace(/\n+$/, ""));
  if (blocks.length < 2) throw new Error(`「${heading}」に件名と本文のコードブロックがありません`);
  const body = blocks[1];
  const mark = day === "日" ? NEXT_WEEK_MARK : EVENT_MARK;
  if (!body.split("\n").some((line) => line.trim() === mark)) {
    throw new Error(`「${heading}」の本文に ${mark} の行がありません（同盟イベントを入れる位置）`);
  }
  mails.push({ day, heading, subject: blocks[0].trim(), body });
}

if (!events) throw new Error("「## 同盟イベントの基本の予定」の表が見つかりません");

const missing = DAYS.filter((d) => !mails.some((m) => m.day === d));
if (missing.length) throw new Error(`ひな形が見つからない曜日: ${missing.join("・")}`);
mails.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day));

const updated = (md.match(/最終更新:\s*(\d{4}-\d{2}-\d{2})/) || [])[1] || "";
fs.writeFileSync(OUT, JSON.stringify({ updated, events, mails }, null, 2) + "\n");

for (const e of events) console.log(`イベント: ${e.day} ${e.time} JST ${e.name}${e.note ? "（一言あり）" : ""}`);
for (const m of mails) console.log(`${m.day}: ${m.subject}（ひな形 ${[...m.body].length}文字）`);
console.log(`→ ${path.relative(process.cwd(), OUT)} を書き出しました`);

// | 曜日 | 時刻 | イベント | メールに添える一言 | の表を読む
function parseEventTable(section, heading) {
  const rows = section
    .split("\n")
    .filter((line) => line.trim().startsWith("|"))
    .map((line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim()));
  const list = [];
  for (const [i, cells] of rows.entries()) {
    if (i === 0 || cells.every((c) => /^:?-+:?$/.test(c))) continue; // 見出し行と区切り行
    const [day, timeCell = "", name = "", note = ""] = cells;
    if (!DAYS.includes(day)) throw new Error(`「${heading}」の曜日が読めません: ${day}`);
    const time = (timeCell.match(/^(\d{1,2}):(\d{2})/) || []).slice(1);
    if (time.length !== 2) throw new Error(`「${heading}」の時刻が読めません（例: 21:00 JST）: ${timeCell}`);
    if (!/JST/.test(timeCell)) throw new Error(`「${heading}」の時刻は JST で書いてください: ${timeCell}`);
    if (!name) throw new Error(`「${heading}」にイベント名のない行があります`);
    list.push({ day, time: `${time[0].padStart(2, "0")}:${time[1]}`, name, note });
  }
  if (!list.length) throw new Error(`「${heading}」の表にイベントがありません`);
  return list;
}
