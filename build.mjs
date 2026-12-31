// archive/ のCSVを読み込み、Webアプリ用の data.json を作るスクリプト
// 使い方: node web/build.mjs   （lastz フォルダで実行）
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const WEB = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(WEB, "..");
// 戦力系データ（同じCSV形式）: キー → フォルダ・数値列・表示名
const POWER_KINDS = {
  power: { dir: path.join(ROOT, "archive", "personal-power"), col: "個人戦力(M)", label: "個人戦力" },
  arena: { dir: path.join(ROOT, "archive", "arena-power"), col: "競技場戦力(M)", label: "競技場戦力" },
};
const VS_DIR = path.join(ROOT, "archive", "vs-ranking");

// 前週から戦力がこれ以上変わったら読み取りミスの疑いとして警告する
const WARN_RISE = 0.2; // +20%
const WARN_DROP = 0.05; // -5%

const warnings = [];

function readCsv(file) {
  const text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const header = parseLine(lines[0]);
  return lines.slice(1).map((l) => {
    const cells = parseLine(l);
    return Object.fromEntries(header.map((h, i) => [h.trim(), (cells[i] ?? "").trim()]));
  });
}

// ダブルクォート対応の簡易CSVパーサ
function parseLine(line) {
  const out = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

// 表記ゆれを吸収するキー（全角半角・大文字小文字・空白・アクセント記号を無視）
function normKey(name) {
  return name
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

// 別名の照合用キー。normKey と同じだが空白は区別する（空白が1つ以上あるかどうかで別の名前）。
// 例: 「ERUM A」（ERUMA2世の改名）を別名に書いても、R4 の「ERUMA」は巻き込まない。
function aliasKey(name) {
  return name
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

// aliases.csv: 別名 → 正式名
const aliasMap = new Map();
const aliasFile = path.join(WEB, "aliases.csv");
if (fs.existsSync(aliasFile)) {
  for (const r of readCsv(aliasFile)) {
    if (r["別名"] && r["正式名"]) aliasMap.set(aliasKey(r["別名"]), normKey(r["正式名"]));
  }
}
const keyOf = (name) => aliasMap.get(aliasKey(name)) ?? normKey(name);
// シーズン1の締め切り（12/26）のあとに脱退した人（departed.csv にも載せる）。詳しくは SEASON1.leftAfterClose
const LEFT_AFTER_CLOSE = ["シコウThird", "xoxomm2"];

function listDirs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
}
function findCsv(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".csv")).map((f) => path.join(dir, f));
}
const ymd = (s) => `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;

// 同じ表に同じ名前が複数いるときは別人として扱う。
// 上の行（順位が高い方）を本人とし、2人目以降は「名前（2）」のように番号を付ける。
function splitSameNames(rows, where) {
  const count = new Map();
  for (const r of rows) {
    const n = (count.get(r.key) ?? 0) + 1;
    count.set(r.key, n);
    if (n > 1) {
      const orig = r.name;
      r.key = `${r.key}#${n}`;
      r.name = `${orig}（${n}）`;
      warnings.push(`${where}: 同じ名前「${orig}」が${n}人目のため別人「${r.name}」として扱いました`);
    }
  }
  return rows;
}

// ---- 個人戦力・競技場戦力 ----
function loadPower({ dir, col, label }) {
  const list = [];
  for (const d of listDirs(dir)) {
    if (!/^\d{8}$/.test(d)) { warnings.push(`${label}: フォルダ名が YYYYMMDD ではないためスキップ: ${d}`); continue; }
    const files = findCsv(path.join(dir, d));
    if (files.length === 0) { warnings.push(`${label}: CSVがありません: ${d}`); continue; }
    const rows = readCsv(files[0]).map((r) => ({
      rank: Number(r["順位"]),
      name: r["アカウント名"],
      key: keyOf(r["アカウント名"]),
      hq: Number(r["HQレベル"]),
      power: Number(r[col]),
    }));
    list.push({ date: ymd(d), rows: splitSameNames(rows, `${label} ${ymd(d)}`) });
  }
  return list;
}
const powerData = Object.fromEntries(Object.entries(POWER_KINDS).map(([k, def]) => [k, loadPower(def)]));
const power = powerData.power;
const arena = powerData.arena;

// ---- 同盟対決（VS） ----
const vs = [];
for (const d of listDirs(VS_DIR)) {
  const m = d.match(/^(\d{8})-(\d{4})$/);
  if (!m) { warnings.push(`VS: フォルダ名が YYYYMMDD-MMDD ではないためスキップ: ${d}`); continue; }
  const files = findCsv(path.join(VS_DIR, d));
  if (files.length === 0) { warnings.push(`VS: CSVがありません: ${d}`); continue; }
  const start = ymd(m[1]);
  let endYear = Number(m[1].slice(0, 4));
  if (m[2] < m[1].slice(4)) endYear += 1; // 年またぎ
  const end = `${endYear}-${m[2].slice(0, 2)}-${m[2].slice(2)}`;
  const rows = readCsv(files[0]).map((r) => ({
    rank: Number(r["順位"]),
    name: r["アカウント名"],
    key: keyOf(r["アカウント名"]),
    points: Number(r["ポイント"]),
  }));
  vs.push({ start, end, rows: splitSameNames(rows, `VS ${start}`) });
}

// ---- メンバー一覧（表示名は最新の個人戦力での名前を優先） ----
const members = {};
const touch = (row, when) => {
  const m = (members[row.key] ??= { name: row.name, names: new Set(), last: "" });
  m.names.add(row.name);
  if (when >= m.last) { m.name = row.name; m.last = when; }
};
for (const v of vs) for (const r of v.rows) touch(r, v.end);
for (const p of arena) for (const r of p.rows) touch(r, p.date + "~");
for (const p of power) for (const r of p.rows) touch(r, p.date + "~~"); // 同日なら個人戦力の名前を優先

// departed.csv: 脱退したメンバー（表示名で書く。「オリゴ糖（2）」のような番号付きもそのまま書ける）
const departed = new Set();
const departedFile = path.join(WEB, "departed.csv");
if (fs.existsSync(departedFile)) {
  for (const r of readCsv(departedFile)) if (r["アカウント名"]) departed.add(normKey(r["アカウント名"]));
}
const isDeparted = (key, name) => departed.has(normKey(name)) || departed.has(keyOf(name)) || departed.has(key);

const matchedDeparted = new Set();
for (const [k, m] of Object.entries(members)) {
  if (m.names.size > 1) warnings.push(`名前を同一人物として統合: ${[...m.names].join(" / ")}`);
  const left = isDeparted(k, m.name);
  if (left) { matchedDeparted.add(normKey(m.name)); matchedDeparted.add(k); }
  members[k] = left ? { name: m.name, left: true } : { name: m.name };
}
for (const d of departed) if (!matchedDeparted.has(d)) warnings.push(`departed.csv の名前がデータに見つかりません: ${d}`);
const latestPower = power.at(-1);
if (latestPower) {
  for (const r of latestPower.rows) if (members[r.key]?.left && !LEFT_AFTER_CLOSE.map(keyOf).includes(r.key)) warnings.push(`departed.csv にある「${r.name}」が最新（${latestPower.date}）の個人戦力にいます。再加入なら departed.csv から消してください`);
}

// ---- チェック ----
for (const [kind, list] of Object.entries(powerData)) {
  const { label } = POWER_KINDS[kind];
  for (const p of list) {
    const seen = new Set();
    for (const r of p.rows) {
      if (!Number.isFinite(r.power) || !Number.isFinite(r.rank)) warnings.push(`${label} ${p.date}: 数値が読めない行: ${r.name}`);
      if (seen.has(r.key)) warnings.push(`${label} ${p.date}: 同じ名前が2回あります: ${r.name}`);
      seen.add(r.key);
    }
  }
  for (let i = 1; i < list.length; i++) {
    const prev = new Map(list[i - 1].rows.map((r) => [r.key, r]));
    for (const r of list[i].rows) {
      const p = prev.get(r.key);
      if (!p) continue;
      const ratio = (r.power - p.power) / p.power;
      if (ratio > WARN_RISE || ratio < -WARN_DROP)
        warnings.push(`${label} ${list[i].date}: ${r.name} の戦力が ${p.power}M → ${r.power}M（${(ratio * 100).toFixed(1)}%）。読み取りミスか確認してください`);
    }
  }
}
for (const v of vs) {
  const seen = new Set();
  for (const r of v.rows) {
    if (seen.has(r.key)) warnings.push(`VS ${v.start}: 同じ名前が2回あります: ${r.name}`);
    seen.add(r.key);
  }
}
// 個人戦力と競技場戦力の名簿の食い違い（同じ日付どうし）
for (const a of arena) {
  const p = power.find((x) => x.date === a.date);
  if (!p) continue;
  const pk = new Set(p.rows.map((r) => r.key));
  const ak = new Set(a.rows.map((r) => r.key));
  const onlyA = a.rows.filter((r) => !pk.has(r.key)).map((r) => r.name);
  const onlyP = p.rows.filter((r) => !ak.has(r.key)).map((r) => r.name);
  if (onlyA.length) warnings.push(`${a.date}: 競技場戦力にだけいる名前: ${onlyA.join(", ")}`);
  if (onlyP.length) warnings.push(`${a.date}: 個人戦力にだけいる名前: ${onlyP.join(", ")}`);
}
const latest = power.at(-1);
if (latest && vs.length) {
  const inPower = new Set(latest.rows.map((r) => r.key));
  const lastVs = vs.at(-1);
  const missing = lastVs.rows.filter((r) => !inPower.has(r.key) && !members[r.key]?.left).map((r) => r.name);
  if (missing.length)
    warnings.push(`最新VS（${lastVs.start}〜）にいて最新の個人戦力（${latest.date}）にいない名前: ${missing.join(", ")}\n    → 改名・読み取りミスなら aliases.csv に「別名,正式名」、脱退なら departed.csv に名前を追加してください（12/5以降の新規加入なら対応不要）`);
}

// ---- シーズン1 決算報酬（区分の計算。2026-12-28 確定） ----
// 基準: 総合点 = 個人戦力順位点×0.4 + 同盟対決順位点×0.6（R3〜R1が対象）
// 順位点は100点満点（1位=100点、最下位=0点）。順位は同盟全体（R5・R4を含む）での順位。
const SEASON1 = {
  final: true, // 確定済み（2026-12-28 決定: 12/26 までのデータで締め切り）。以降のデータ追加では区分は変わらない
  end: "2026-12-26", // 個人戦力はこの日までの最新データを使う（締め切り: 12/26 9:00 JST = 00:00 UTC）
  vsFrom: "2026-11-23", // この日以降に始まった同盟対決を累計する
  vsTo: "2026-12-21", // この日までに始まった同盟対決まで（12/21〜12/26週が最後）
  // 特別賞: R4（giver）がコア報酬をR3〜R1の受賞者（receiver）に譲る。giverTier はコアを譲ったR4の区分
  // （2026-12-31 決定: 譲ったR4は貢献。空いたメイン枠はR3〜R1の次点に繰り上げ。処理は app.js の s1Assign）
  // 告知: 05_announcements/2026-12-28_season1-special-award.md / 2026-12-31_season1-special-award-2.md
  // 締め切り（12/26）のあとに脱退した人。区分を確定したときの点数を変えないよう、計算（順位点）には残し、
  // 区分の対象からは外す。空いた枠は次の順位の人に繰り上げる（2026-12-31 決定。処理は app.js の s1Assign）
  leftAfterClose: LEFT_AFTER_CLOSE,
  special: [
    { giver: "Maro167cm", receiver: "ﾊﾟｲｾﾝ", giverTier: "contrib", reason: "HQ25以下で同盟対決の累計が最も多い人。HQに関係なく、毎日の同盟対決で同盟に貢献する、みんなの見本となる活躍でした" },
    { giver: "xoxomm", receiver: "인천이네", giverTier: "contrib", reason: "シーズン1を通して競技場戦力で常に同盟の上位をキープし、改造車の戦力ランキングで同盟トップ。シーズン2以降も、同盟のトップ戦力としての活躍を期待しています ／ 시즌 1 내내 아레나 전투력에서 항상 동맹 상위권을 유지했고, 개조 차량 전투력은 동맹 1위입니다. 시즌 2 이후에도 동맹의 최상위 전력으로 활약해 주시길 기대합니다" },
  ],
  wPower: 0.4,
  wVs: 0.6,
  core: 10, // コアメンバー枠（R4確定分を含む）
  coreFromR3: 2, // R3〜R1から選ぶコア枠（R4が全員いるとき）。不在のR4がいれば、その人数だけR3〜R1のコア枠を繰り上げる
  main: 30,
};
const nameOf0 = (k) => members[k]?.name ?? k;
function buildSeason1() {
  const base = power.filter((p) => p.date <= SEASON1.end).at(-1);
  if (!base) return null;
  // season1.csv: 役職（R5/R4）,アカウント名
  const roles = new Map();
  const roleFile = path.join(WEB, "season1.csv");
  if (fs.existsSync(roleFile)) {
    for (const r of readCsv(roleFile)) {
      const role = (r["役職"] ?? "").toUpperCase();
      if (!r["アカウント名"] || !["R5", "R4"].includes(role)) continue;
      roles.set(keyOf(r["アカウント名"]), role);
    }
  }
  const leftAfter = new Set(SEASON1.leftAfterClose.map(keyOf));
  const pool = base.rows.filter((r) => !members[r.key]?.left || leftAfter.has(r.key));
  const poolKeys = new Set(pool.map((r) => r.key));
  for (const [k] of roles) if (!poolKeys.has(k)) warnings.push(`シーズン1: season1.csv の「${k}」が個人戦力（${base.date}）にいません`);
  const nR5 = [...roles.values()].filter((v) => v === "R5").length;
  const nR4 = [...roles.values()].filter((v) => v === "R4").length;
  if (nR5 !== 1 || nR4 !== 8) warnings.push(`シーズン1: season1.csv は R5 が1人・R4 が8人の想定です（今は R5 ${nR5}人 / R4 ${nR4}人）`);

  const weeks = vs.filter((v) => v.start >= SEASON1.vsFrom && v.start <= SEASON1.vsTo);
  const vsSum = new Map();
  for (const w of weeks) for (const r of w.rows) vsSum.set(r.key, (vsSum.get(r.key) ?? 0) + r.points);
  const notInPool = [...vsSum.keys()].filter((k) => !poolKeys.has(k) && !members[k]?.left);
  if (notInPool.length) warnings.push(`シーズン1: 同盟対決にいるが個人戦力（${base.date}）にいないため対象外: ${notInPool.map(nameOf0).join(", ")}`);

  // 同値は同順位（1,2,2,4…）。点数 = 100×(N−順位)/(N−1)
  const N = pool.length;
  const rankBy = (val) => {
    const sorted = [...pool].sort((a, b) => val(b) - val(a));
    const rank = new Map();
    sorted.forEach((r, i) => rank.set(r.key, i > 0 && val(r) === val(sorted[i - 1]) ? rank.get(sorted[i - 1].key) : i + 1));
    return rank;
  };
  const score = (rank) => (N > 1 ? (100 * (N - rank)) / (N - 1) : 100);
  const r2 = (v) => Math.round(v * 100) / 100;
  const pRank = rankBy((r) => r.power);
  const vRank = rankBy((r) => vsSum.get(r.key) ?? 0);

  const rows = pool.map((r) => {
    const ps = score(pRank.get(r.key));
    const vsc = score(vRank.get(r.key));
    return {
      key: r.key,
      power: r.power,
      powerRank: pRank.get(r.key),
      powerScore: r2(ps),
      vsPoints: vsSum.get(r.key) ?? 0,
      vsRank: vRank.get(r.key),
      vsScore: r2(vsc),
      total: r2(ps * SEASON1.wPower + vsc * SEASON1.wVs),
    };
  });
  // 総合点の高い順。盟主・R4の除外と区分の割り当ては画面側（app.js の s1Assign）で行う
  rows.sort((a, b) => b.total - a.total || a.powerRank - b.powerRank);
  const pick = (role) => [...roles].filter(([k, v]) => v === role && poolKeys.has(k)).map(([k]) => k);
  // 個人戦力のデータにいないR4（一時的な不在など）の枠は、R3〜R1のコア枠に繰り上げる
  const r4Absent = [...roles].filter(([k, v]) => v === "R4" && !poolKeys.has(k)).map(([k]) => k);
  const coreFromR3 = Math.max(SEASON1.coreFromR3, SEASON1.core - pick("R4").length);
  for (const s of SEASON1.special) {
    if (!poolKeys.has(keyOf(s.giver))) warnings.push(`シーズン1: 特別賞の「${s.giver}」が個人戦力（${base.date}）にいません`);
    if (!poolKeys.has(keyOf(s.receiver))) warnings.push(`シーズン1: 特別賞の「${s.receiver}」が個人戦力（${base.date}）にいません`);
  }
  return {
    ...SEASON1,
    coreFromR3,
    r4Absent,
    powerDate: base.date,
    weeks: weeks.map((w) => ({ start: w.start, end: w.end })),
    n: N,
    r5: pick("R5"), // season1.csv の盟主・R4
    r4: pick("R4"),
    leftAfter: [...leftAfter].filter((k) => poolKeys.has(k)),
    special: SEASON1.special.map((s) => ({ giver: keyOf(s.giver), receiver: keyOf(s.receiver), giverTier: s.giverTier, reason: s.reason })),
    rows,
  };
}
const season1 = buildSeason1();

// ---- 出力 ----
const out = { generatedAt: new Date().toISOString(), members, power, arena, vs, season1 };
fs.writeFileSync(path.join(WEB, "data.json"), JSON.stringify(out));

console.log(`data.json を作成しました（個人戦力 ${power.length}週分 / 競技場戦力 ${arena.length}週分 / VS ${vs.length}週分 / メンバー ${Object.keys(members).length}人）`);
if (warnings.length) {
  console.log(`\n確認してほしい点（${warnings.length}件）:`);
  for (const w of warnings) console.log(`  - ${w}`);
}

// ---- ランキングのPDF（pdf/）。Edge / Chrome がなければ作らずに終わる ----
console.log("");
try {
  execFileSync(process.execPath, [path.join(WEB, "build-pdf.mjs"), ...process.argv.slice(2)], { stdio: "inherit" });
} catch {
  console.log("PDF: 作成中にエラーが出ました。node web/build-pdf.mjs を単独で実行して確認してください。");
}
