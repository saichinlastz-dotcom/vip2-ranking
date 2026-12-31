// 同盟メール作成ページ
// mail-data.json（03_events/alliance-mail-daily.md から作ったひな形）を読み込み、
// その週に変わる要素（冒頭のお知らせ、同盟イベントの曜日・時刻、大統領府の攻守、追加の連絡）を反映した件名・本文を作る。
"use strict";

const DAYS = ["月", "火", "水", "木", "金", "土", "日"];
const JS_DAY = ["日", "月", "火", "水", "木", "金", "土"]; // Date#getUTCDay() の並び
const LIMIT = 3000;
const EVENT_MARK = "{同盟イベント}";
const NEXT_WEEK_MARK = "{来週の同盟イベント}";
const STORE_PREFIX = "lastz-mail-events:";

let mails = [];
let defaultEvents = [];
const notes = {}; // イベント名 → メールに添える一言
let state = null;

const $app = document.getElementById("app");
const $days = document.getElementById("days");

// ---- 日付（Date の UTC 部分を JST として扱う） ----

// 送る対象の日: JSTで11:00より前ならその日、11:00以降なら翌日（前日の夜に送る想定）
function targetBase() {
  const jst = new Date(Date.now() + 9 * 3600 * 1000);
  if (jst.getUTCHours() >= 11) jst.setUTCDate(jst.getUTCDate() + 1);
  return jst;
}

// 送る対象の日から見て、いちばん近い（今日以降の）その曜日の日付
function dateFor(day) {
  const base = targetBase();
  for (let i = 0; i < 7; i++) {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() + i);
    if (JS_DAY[d.getUTCDay()] === day) return d;
  }
  return base;
}

function addDays(date, n) {
  const d = new Date(date);
  d.setUTCDate(d.getUTCDate() + n);
  return d;
}

const ymd = (d) => d.toISOString().slice(0, 10);
const md = (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;

// そのメールで扱う週の月曜日。日曜のメールは「来週の予定」を載せるので翌日の月曜。
function weekMonday(day, date) {
  return day === "日" ? addDays(date, 1) : addDays(date, -DAYS.indexOf(day));
}

// ---- 週ごとの同盟イベント（端末に保存） ----

function cloneDefaults() {
  return defaultEvents.map((e) => ({ day: e.day, time: e.time, name: e.name }));
}

function loadWeek(key) {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_PREFIX + key));
    if (Array.isArray(saved)) return { list: saved, custom: true };
  } catch { /* 読めなければ基本の予定 */ }
  return { list: cloneDefaults(), custom: false };
}

function saveWeek() {
  try {
    localStorage.setItem(STORE_PREFIX + state.weekKey, JSON.stringify(state.week));
    state.custom = true;
  } catch { /* 保存できない端末ではその場だけ */ }
}

function resetWeek() {
  try { localStorage.removeItem(STORE_PREFIX + state.weekKey); } catch { /* なし */ }
  state.week = cloneDefaults();
  state.custom = false;
}

// 過ぎた週の保存を消す
function cleanupOldWeeks() {
  try {
    const thisMonday = ymd(weekMonday(JS_DAY[targetBase().getUTCDay()], targetBase()));
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith(STORE_PREFIX) && k.slice(STORE_PREFIX.length) < thisMonday) localStorage.removeItem(k);
    }
  } catch { /* なし */ }
}

function sortedEvents(list) {
  return list
    .filter((e) => e.name.trim())
    .slice()
    .sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || (a.time || "99").localeCompare(b.time || "99"));
}

function eventLine(e) {
  return e.time ? `${e.time} JST ${e.name.trim()}` : `${e.name.trim()}（時刻は決まりしだい連絡します）`;
}

// その曜日の「【◯曜の同盟イベント】」。イベントがなければ空文字。
function dayEventSection(day) {
  const list = sortedEvents(state.week).filter((e) => e.day === day);
  if (!list.length) return "";
  const lines = [`【${day}曜の同盟イベント】`, ...list.map((e) => "- " + eventLine(e))];
  const added = new Set();
  for (const e of list) {
    const note = notes[e.name.trim()];
    if (note && !added.has(note)) { lines.push(note); added.add(note); }
  }
  lines.push("時刻は状況により前後します。");
  return lines.join("\n");
}

// 日曜の「【来週の同盟イベント（予定）】」。曜日ごとに1行にまとめる。
function nextWeekSection() {
  const list = sortedEvents(state.week);
  if (!list.length) return "";
  const lines = ["【来週の同盟イベント（予定）】"];
  for (const day of DAYS) {
    const items = list.filter((e) => e.day === day);
    if (items.length) lines.push(`- ${day}曜 ${items.map(eventLine).join("／")}`);
  }
  return lines.join("\n");
}

// ---- ひな形の読み取りと組み立て ----

function parse(body) {
  const paras = body.split(/\n{2,}/).map((p) => p.split("\n"));
  let hasAttack = false;
  let hasDefend = false;
  for (const lines of paras) {
    const head = lines[0];
    if (head.startsWith("【役割分担")) {
      if (head.includes("攻撃")) hasAttack = true;
      if (head.includes("守る")) hasDefend = true;
    }
  }
  return { paras, hasRoles: hasAttack && hasDefend };
}

function newState(day) {
  const mail = mails.find((m) => m.day === day);
  const date = dateFor(day);
  const monday = weekMonday(day, date);
  const weekKey = ymd(monday);
  const { list, custom } = loadWeek(weekKey);
  return {
    day, mail, date, monday, weekKey,
    parsed: parse(mail.body),
    week: list, custom,
    role: "both", header: "", notice: "",
  };
}

function compose() {
  const { parsed, role, header, notice, day } = state;
  const out = [];
  for (const lines of parsed.paras) {
    const head = lines[0];
    if (head.startsWith("【役割分担") && role !== "both") {
      if (role === "attack" && head.includes("守る")) continue;
      if (role === "defend" && head.includes("攻撃")) continue;
    }
    const text = lines.join("\n");
    if (text.trim() === EVENT_MARK) {
      const s = dayEventSection(day);
      if (s) out.push(s);
      continue;
    }
    if (text.trim() === NEXT_WEEK_MARK) {
      const s = nextWeekSection();
      if (s) out.push(s);
      continue;
    }
    out.push(text);
  }
  const h = header.trim();
  if (h) out.splice(1, 0, "【お知らせ】\n" + h); // あいさつ（最初の段落）の直後
  const n = notice.trim();
  if (n) out.splice(out.length - 1, 0, "【連絡】\n" + n); // 締めの一言の前
  return out.join("\n\n");
}

// ---- 画面 ----

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "value") e.value = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of children) if (c != null) e.append(c);
  return e;
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = el("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
  const label = button.textContent;
  button.textContent = "コピーしました";
  button.classList.add("done");
  setTimeout(() => {
    button.textContent = label;
    button.classList.remove("done");
  }, 1500);
}

function renderDays() {
  $days.replaceChildren(
    ...DAYS.map((d) =>
      el("button", { class: state.day === d ? "active" : "", onclick: () => select(d) }, d)
    )
  );
}

function select(day) {
  state = newState(day);
  history.replaceState(null, "", "#" + encodeURIComponent(day));
  renderDays();
  render();
}

// 今週の同盟イベントの編集欄
function eventEditor(update) {
  const box = el("div", { class: "events" });
  const isSunday = state.day === "日";
  const sunday = addDays(state.monday, 6);
  const status = el("p", { class: "hint week-status" });

  const refreshStatus = () => {
    status.textContent = state.custom
      ? "この週だけの予定に変更済みです（この端末に保存）。"
      : "基本の予定のままです。";
  };

  const draw = () => {
    box.replaceChildren();
    state.week.forEach((e, i) => {
      const row = el("div", { class: "event-row" + (!isSunday && e.day === state.day ? " here" : "") });
      const daySel = el("select", {
        "aria-label": "曜日",
        onchange: (ev) => {
          e.day = ev.target.value;
          row.classList.toggle("here", !isSunday && e.day === state.day);
          changed();
        },
      }, ...DAYS.map((d) => el("option", { value: d, selected: d === e.day }, d)));
      const time = el("input", {
        type: "time", value: e.time, "aria-label": "時刻（JST）",
        oninput: (ev) => { e.time = ev.target.value; changed(); },
      });
      const name = el("input", {
        type: "text", value: e.name, list: "event-names", "aria-label": "イベント名",
        oninput: (ev) => { e.name = ev.target.value; changed(); },
      });
      const del = el("button", {
        class: "icon", title: "この週はなし", "aria-label": "この週はなし",
        onclick: () => { state.week.splice(i, 1); changed(); draw(); },
      }, "×");
      row.append(daySel, time, name, del);
      box.append(row);
    });
    if (!state.week.length) box.append(el("p", { class: "hint" }, "この週の同盟イベントはありません。"));
    refreshStatus();
  };

  const changed = () => { saveWeek(); refreshStatus(); update(); };

  const names = [...new Set(defaultEvents.map((e) => e.name))];
  const wrap = el("div", {},
    el("h3", {}, `${isSunday ? "来週の" : ""}同盟イベント（${md(state.monday)}〜${md(sunday)} の週）`),
    el("p", { class: "hint" },
      isSunday
        ? "日曜のメールには、来週の予定がまとめて入ります。ずれる予定があれば曜日・時刻（JST）を直してください。"
        : `曜日・時刻（JST）がずれたら直してください。${state.day}曜のイベント（色付きの行）が、このメールに入ります。ない週は × で消します。`),
    box,
    el("datalist", { id: "event-names" }, ...names.map((n) => el("option", { value: n }))),
    el("div", { class: "event-actions" },
      el("button", {
        class: "reset",
        onclick: () => {
          state.week.push({ day: isSunday ? "月" : state.day, time: "21:00", name: "" });
          changed();
          draw();
          [...box.querySelectorAll(".event-row input[type=text]")].pop()?.focus();
        },
      }, "＋ イベントを追加"),
      el("button", { class: "reset", onclick: () => { resetWeek(); draw(); update(); } }, "基本の予定に戻す")
    ),
    status
  );
  draw();
  return wrap;
}

function freeText(title, hint, placeholder, key, update) {
  return [
    el("h3", {}, title),
    el("p", { class: "hint" }, hint),
    el("textarea", {
      rows: "3",
      placeholder,
      oninput: (ev) => { state[key] = ev.target.value; update(); },
    }),
  ];
}

function render() {
  const { mail, parsed, date } = state;
  const dateLabel = `${md(date)}（${state.day}）`;

  const subjectOut = el("input", { type: "text", readonly: true, value: mail.subject });
  const bodyOut = el("textarea", { class: "output", readonly: true });
  const count = el("span", { class: "count" });
  const update = () => {
    const body = compose();
    bodyOut.value = body;
    const n = [...body].length;
    count.textContent = `${n} / ${LIMIT}文字`;
    count.classList.toggle("over", n > LIMIT);
  };

  const inputs = el("section", { class: "card" },
    el("h2", {}, `${dateLabel} ${mail.heading.replace(/^.曜\s*/, "")}`),
    el("p", { class: "hint" }, "今週変わるところだけ直してください。変更がなければ、そのまま下でコピーできます。")
  );

  inputs.append(...freeText(
    "冒頭のお知らせ（任意）",
    "書いた内容は「【お知らせ】」として、最初のあいさつのすぐ後に入ります。全員に先に読んでほしいことを書きます。",
    "- 例：今週は土曜の敵軍撃破に全員参加をお願いします",
    "header", update
  ));

  inputs.append(eventEditor(update));

  if (parsed.hasRoles) {
    inputs.append(el("h3", {}, "大統領府の攻守"));
    const group = el("div", { class: "radio-group" });
    for (const [value, label] of [["both", "両方載せる"], ["attack", "攻撃する側"], ["defend", "守る側"]]) {
      group.append(el("label", {},
        el("input", {
          type: "radio", name: "role", value, checked: state.role === value,
          onchange: () => { state.role = value; update(); },
        }),
        label
      ));
    }
    inputs.append(group);
  }

  inputs.append(...freeText(
    "追加の連絡（任意）",
    "書いた内容は「【連絡】」として最後のあいさつの前に入ります。1行ずつ「- 」で始めると読みやすくなります。",
    "- 例：略奪の対象は最新のルールを確認してください",
    "notice", update
  ));
  inputs.append(el("p", {}, el("button", { class: "reset", onclick: () => select(state.day) }, "お知らせ・連絡の入力を消す")));

  const output = el("section", { class: "card" },
    el("h2", {}, "件名"),
    subjectOut,
    el("div", { class: "copy-row" }, el("button", { class: "copy", onclick: (ev) => copyText(subjectOut.value, ev.target) }, "件名をコピー")),
    el("h2", {}, "本文"),
    el("div", { class: "copy-row" }, el("button", { class: "copy", onclick: (ev) => copyText(bodyOut.value, ev.target) }, "本文をコピー"), count),
    bodyOut
  );

  $app.replaceChildren(inputs, output);
  update();
}

async function main() {
  try {
    const res = await fetch("mail-data.json", { cache: "no-cache" });
    const data = await res.json();
    mails = data.mails;
    defaultEvents = data.events || [];
    for (const e of defaultEvents) if (e.note && !notes[e.name]) notes[e.name] = e.note;
    if (data.updated) document.getElementById("updated").textContent = `ひな形の最終更新: ${data.updated}`;
    cleanupOldWeeks();
    const fromHash = decodeURIComponent(location.hash.slice(1));
    select(DAYS.includes(fromHash) ? fromHash : JS_DAY[targetBase().getUTCDay()]);
  } catch (err) {
    $app.replaceChildren(el("p", { class: "muted" }, "ひな形を読み込めませんでした。ページを再読み込みしてください。"));
    console.error(err);
  }
}

main();
