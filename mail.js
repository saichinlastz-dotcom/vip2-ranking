// 同盟メール作成ページ
// mail-data.json（03_events/alliance-mail-daily.md から作ったひな形）を読み込み、
// その週に変わる要素（同盟イベント、大統領府の攻守、追加の連絡）を反映した件名・本文を作る。
"use strict";

const DAYS = ["月", "火", "水", "木", "金", "土", "日"];
const JS_DAY = ["日", "月", "火", "水", "木", "金", "土"]; // Date#getUTCDay() の並び
const LIMIT = 3000;

let mails = [];
let state = null;

const $app = document.getElementById("app");
const $days = document.getElementById("days");

// 送る対象の日: JSTで11:00より前ならその日、11:00以降なら翌日（前日の夜に送る想定）
function defaultTarget() {
  const jst = new Date(Date.now() + 9 * 3600 * 1000);
  if (jst.getUTCHours() >= 11) jst.setUTCDate(jst.getUTCDate() + 1);
  return jst;
}

function dateFor(day) {
  // 送る対象の日から見て、いちばん近い（今日以降の）その曜日の日付
  const base = new Date(Date.now() + 9 * 3600 * 1000);
  if (base.getUTCHours() >= 11) base.setUTCDate(base.getUTCDate() + 1);
  for (let i = 0; i < 7; i++) {
    const d = new Date(base);
    d.setUTCDate(base.getUTCDate() + i);
    if (JS_DAY[d.getUTCDay()] === day) return d;
  }
  return base;
}

function parse(body) {
  const paras = body.split(/\n{2,}/).map((p) => p.split("\n"));
  const events = [];
  let hasAttack = false;
  let hasDefend = false;
  paras.forEach((lines, p) => {
    const head = lines[0];
    if (head.startsWith("■") && head.includes("同盟イベント")) {
      lines.forEach((line, i) => {
        if (i > 0 && line.startsWith("- ")) events.push({ key: `${p}-${i}`, section: head.slice(1), original: line.slice(2) });
      });
    }
    if (head.startsWith("■役割分担")) {
      if (head.includes("攻撃")) hasAttack = true;
      if (head.includes("守る")) hasDefend = true;
    }
  });
  return { paras, events, hasRoles: hasAttack && hasDefend };
}

function newState(day) {
  const mail = mails.find((m) => m.day === day);
  const parsed = parse(mail.body);
  const events = {};
  for (const e of parsed.events) events[e.key] = { text: e.original, off: false };
  return { day, mail, parsed, events, role: "both", notice: "" };
}

function compose() {
  const { parsed, events, role, notice } = state;
  const out = [];
  parsed.paras.forEach((lines, p) => {
    const head = lines[0];
    if (head.startsWith("■役割分担") && role !== "both") {
      if (role === "attack" && head.includes("守る")) return;
      if (role === "defend" && head.includes("攻撃")) return;
    }
    if (head.startsWith("■") && head.includes("同盟イベント")) {
      const kept = [head];
      let eventCount = 0;
      lines.forEach((line, i) => {
        if (i === 0) return;
        const e = events[`${p}-${i}`];
        if (!e) return kept.push(line);
        if (e.off || !e.text.trim()) return;
        kept.push("- " + e.text.trim());
        eventCount++;
      });
      if (eventCount === 0) return; // イベントがすべてなしなら見出しごと消す
      out.push(kept.join("\n"));
      return;
    }
    out.push(lines.join("\n"));
  });
  const n = notice.trim();
  if (n) out.splice(out.length - 1, 0, "■連絡\n" + n);
  return out.join("\n\n");
}

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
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

function render() {
  const { mail, parsed, events } = state;
  const date = dateFor(state.day);
  const dateLabel = `${date.getUTCMonth() + 1}/${date.getUTCDate()}（${state.day}）`;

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

  // その週に変わる要素
  const inputs = el("section", { class: "card" },
    el("h2", {}, `${dateLabel} ${mail.heading.replace(/^.曜\s*/, "")}`),
    el("p", { class: "hint" }, "今週変わるところだけ直してください。変更がなければ、そのまま下でコピーできます。")
  );

  if (parsed.events.length) {
    inputs.append(el("h3", {}, parsed.events[0].section));
    inputs.append(el("p", { class: "hint" }, "時刻が変わったら書き換えてください。今週ないイベントは「なし」にチェックします。"));
    for (const e of parsed.events) {
      const s = events[e.key];
      const row = el("div", { class: "event-row" });
      const text = el("input", {
        type: "text",
        value: s.text,
        oninput: (ev) => { s.text = ev.target.value; update(); },
      });
      const off = el("input", {
        type: "checkbox",
        onchange: (ev) => { s.off = ev.target.checked; row.classList.toggle("off", s.off); update(); },
      });
      row.append(text, el("label", {}, off, " なし"));
      inputs.append(row);
    }
  }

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

  inputs.append(el("h3", {}, "追加の連絡（任意）"));
  inputs.append(el("p", { class: "hint" }, "書いた内容は「■連絡」として最後のあいさつの前に入ります。1行ずつ「- 」で始めると読みやすくなります。"));
  inputs.append(el("textarea", {
    rows: "3",
    placeholder: "- 例：今週の峡谷争奪戦は 21:00 JST に変更です",
    oninput: (ev) => { state.notice = ev.target.value; update(); },
  }));
  inputs.append(el("p", {}, el("button", { class: "reset", onclick: () => select(state.day) }, "入力を元に戻す")));

  // できあがり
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
    if (data.updated) document.getElementById("updated").textContent = `ひな形の最終更新: ${data.updated}`;
    const fromHash = decodeURIComponent(location.hash.slice(1));
    select(DAYS.includes(fromHash) ? fromHash : JS_DAY[defaultTarget().getUTCDay()]);
  } catch (err) {
    $app.replaceChildren(el("p", { class: "muted" }, "ひな形を読み込めませんでした。ページを再読み込みしてください。"));
    console.error(err);
  }
}

main();
