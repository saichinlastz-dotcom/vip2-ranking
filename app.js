"use strict";

const app = document.getElementById("app");
let DATA = null;
let charts = [];

// 戦力系ランキングの種類（data.json のキー → 表示名）
const KINDS = {
  power: { label: "個人戦力" },
  arena: { label: "競技場戦力" },
};
// 重ね合わせグラフの対象（data.json のキー → 見出し・横軸ラベル・値[M]）
const OVERLAY = {
  power: { label: "個人戦力", x: (p) => md(p.date), y: (r) => r.power },
  arena: { label: "競技場戦力", x: (p) => md(p.date), y: (r) => r.power },
  vs: { label: "同盟対決ポイント", x: (v) => `${md(v.start)}週`, y: (r) => Math.round(r.points / 1e5) / 10 },
};
const MAX_HL = 3; // 重ね合わせグラフで強調できる人数

const state = {
  idx: { power: null, arena: null, vs: null }, // 選択中の週（null = 最新）
  hl: {}, // グラフごとの強調メンバー { power: [{ key, slot }], ... }。slot は色番号（人に固定）
  cmpOpen: false, // 「推移をグラフで比べる」を開いているか
};
const ME_KEY = "me"; // 名前検索で最後に開いたメンバー（この端末にだけ保存）

// ---------- ユーティリティ ----------
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const md = (iso) => { const [, m, d] = iso.split("-"); return `${Number(m)}/${Number(d)}`; };
const fmtM = (v) => `${v.toFixed(1)}M`;
const fmtInt = (v) => v.toLocaleString("ja-JP");
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const memberLink = (key) => `#/member/${encodeURIComponent(key)}`;
const nameOf = (key) => DATA.members[key]?.name ?? key;
const sum = (rows, f) => rows.reduce((s, r) => s + f(r), 0);
const firstByKey = (rows) => { const m = new Map(); for (const r of rows) if (!m.has(r.key)) m.set(r.key, r); return m; };
const options = (items, sel) => items.map((label, i) => `<option value="${i}"${i === sel ? " selected" : ""}>${esc(label)}</option>`).join("");
// 名前の照合用（大文字小文字・全角半角・空白の違いを無視）
const norm = (s) => String(s).normalize("NFKC").toLowerCase().replace(/\s+/g, "");

function deltaPower(cur, prev) {
  if (prev == null) return `<span class="new">NEW</span>`;
  const d = cur - prev;
  if (Math.abs(d) < 0.05) return `<span class="muted">±0</span>`;
  return d > 0 ? `<span class="up">+${d.toFixed(1)}</span>` : `<span class="down">${d.toFixed(1)}</span>`;
}
function deltaRank(cur, prev) {
  if (prev == null) return `<span class="new">NEW</span>`;
  const d = prev - cur;
  if (d === 0) return `<span class="muted">→</span>`;
  return d > 0 ? `<span class="up">▲${d}</span>` : `<span class="down">▼${-d}</span>`;
}

function clearCharts() { charts.forEach((c) => c.destroy()); charts = []; }

function axisOpts(fmt, { reverse = false, zero = false } = {}) {
  const text2 = css("--text-secondary");
  const grid = css("--grid");
  return {
    x: { grid: { display: false }, border: { color: grid }, ticks: { color: text2 } },
    y: {
      reverse,
      beginAtZero: zero,
      min: reverse ? 1 : undefined,
      grid: { color: grid },
      border: { display: false },
      ticks: { color: text2, precision: 0, callback: (v) => fmt(v) },
    },
  };
}

// 折れ線・棒グラフ。series = [{ label, data, ref }]（2系列以上なら凡例を表示）
// ref: true は比較用の基準線（同盟平均など）。グレーの点線で、点を小さくする。棒グラフでも基準線は折れ線で重ねる
// afterBody(i): ツールチップの最後に足す行（i は横軸の何番目か）
function drawChart(id, type, labels, series, { reverse = false, unit = "", integer = false, afterBody = null } = {}) {
  const el = document.getElementById(id);
  if (!el || typeof Chart === "undefined") return;
  const fmt = (v) => (integer ? fmtInt(v) : v.toLocaleString("ja-JP", { maximumFractionDigits: 1 })) + unit;
  const datasets = series.map((s, i) => {
    const color = s.ref ? css("--text-secondary") : css(`--series-${i + 1}`);
    const t = s.ref ? "line" : type;
    return {
      type: t,
      label: s.label,
      data: s.data,
      order: s.ref && type === "bar" ? 0 : 1, // 棒グラフでは基準線を棒より手前に描く（order が小さいほど手前）
      borderColor: color,
      backgroundColor: color,
      borderWidth: t === "line" ? 2 : 0,
      borderDash: s.ref ? [6, 4] : [],
      pointRadius: s.ref ? 2 : 4,
      pointHoverRadius: s.ref ? 4 : 6,
      borderRadius: t === "bar" ? 4 : 0,
      maxBarThickness: 28,
      spanGaps: true,
      // 順位（reverse）は 1位が枠の上端ちょうどに来るので、線と点を枠の外まで描いて切れないようにする
      clip: reverse ? 8 : undefined,
    };
  });
  const byIndex = (a, b) => a.datasetIndex - b.datasetIndex; // 凡例・ツールチップは series の順に並べる
  charts.push(new Chart(el, {
    type,
    data: { labels, datasets },
    options: {
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: {
          display: series.length > 1,
          // 折れ線は凡例を「線の見本」にする（実線・点線がグラフと同じ見た目になる）。棒は四角
          labels: datasets.some((d) => d.type === "line")
            ? {
                color: css("--text-primary"), usePointStyle: true, pointStyleWidth: 28, boxHeight: 12, sort: byIndex,
                generateLabels: (chart) => Chart.defaults.plugins.legend.labels.generateLabels(chart)
                  .map((l) => ({ ...l, pointStyle: datasets[l.datasetIndex].type === "line" ? "line" : "rect" })),
              }
            : { color: css("--text-primary"), boxWidth: 12, boxHeight: 12 },
        },
        tooltip: {
          itemSort: byIndex,
          callbacks: {
            label: (ctx) => `${series.length > 1 ? ctx.dataset.label + ": " : ""}${ctx.raw == null ? "データなし" : fmt(ctx.raw)}`,
            afterBody: (items) => (afterBody && items.length ? afterBody(items[0].dataIndex) : ""),
          },
        },
      },
      scales: axisOpts(fmt, { reverse, zero: type === "bar" }),
    },
  }));
}

// ---------- 重ね合わせグラフ（全員グレーの点＋強調メンバーだけ色付きの線） ----------
function defaultHighlights(kind) {
  const last = DATA[kind].at(-1);
  return last ? last.rows.slice(0, MAX_HL).map((r, i) => ({ key: r.key, slot: i + 1 })) : [];
}
// グラフごとの強調メンバー（初回は、そのグラフの最新週の上位3人）
const hlOf = (kind) => (state.hl[kind] ??= defaultHighlights(kind));
function addHighlight(kind, key) {
  const hl = hlOf(kind);
  if (hl.some((h) => h.key === key)) return false;
  if (hl.length >= MAX_HL) return false;
  const used = new Set(hl.map((h) => h.slot));
  let slot = 1;
  while (used.has(slot)) slot++;
  hl.push({ key, slot });
  return true;
}

// 表の下に折りたたんで置く。開いたときに描く（閉じた状態ではグラフの大きさが決まらないため）
function overlayHtml(kind) {
  return `
    <details class="compare" id="cmp"${state.cmpOpen ? " open" : ""}>
    <summary>${OVERLAY[kind].label}の推移をグラフで比べる</summary>
    <div class="card">
      <div class="chart-box tall"><canvas id="overlay"></canvas></div>
      <div class="hl-bar">
        ${hlOf(kind).map((h) => `<span class="chip"><i class="sw" style="background:var(--series-${h.slot})"></i>${esc(nameOf(h.key))}
          <button type="button" class="chip-x" data-remove="${esc(h.key)}" aria-label="${esc(nameOf(h.key))}の強調を外す">×</button></span>`).join("")}
        <span class="chip muted-chip"><i class="sw" style="background:var(--line-muted)"></i>その他のメンバー</span>
      </div>
      <div class="hl-add">
        <input id="hl-input" list="hl-list" placeholder="${hlOf(kind).length >= MAX_HL ? `強調は${MAX_HL}人までです（×で外せます）` : "強調するメンバーを追加（名前を入力）"}" ${hlOf(kind).length >= MAX_HL ? "disabled" : ""}>
        <datalist id="hl-list">${Object.entries(DATA.members).map(([, m]) => `<option value="${esc(m.name)}">`).join("")}</datalist>
      </div>
      <p class="note">グレーの点はほかのメンバーです。点をタップすると、その人も色付きの線で表示します（3人まで）。${DATA[kind].length < 2 ? "2週分以上たまると、点が線でつながります。" : ""}</p>
    </div>
    </details>`;
}

function bindOverlay(kind, rerender) {
  const box = document.getElementById("cmp");
  if (!box) return;
  if (box.open) drawOverlay(kind, rerender);
  box.ontoggle = () => {
    state.cmpOpen = box.open;
    if (box.open && !charts.length) drawOverlay(kind, rerender);
  };
}

// ---------- 名前検索（各タブの一番上。候補をタップするとその人のページへ） ----------
function findHtml() {
  let me = null;
  try { me = localStorage.getItem(ME_KEY); } catch { /* 読めなければ表示しない */ }
  const meLink = me && DATA.members[me] && !DATA.members[me].left
    ? `<p class="note">前回見たページ: <a href="${memberLink(me)}">${esc(nameOf(me))}</a></p>` : "";
  return `
    <div class="find">
      <label for="find" class="find-label">自分の名前で探す</label>
      <input id="find" type="search" placeholder="ゲーム内の名前を入力" autocomplete="off">
      <div id="find-hits" class="find-hits"></div>
      ${meLink}
    </div>`;
}
function findHits(q) {
  const n = norm(q);
  if (!n) return [];
  return Object.entries(DATA.members)
    .filter(([k, m]) => !m.left && (norm(m.name).includes(n) || norm(k).includes(n)))
    .sort(([, a], [, b]) => (norm(a.name).startsWith(n) ? 0 : 1) - (norm(b.name).startsWith(n) ? 0 : 1))
    .map(([k]) => k);
}
function bindFind() {
  const input = document.getElementById("find");
  const out = document.getElementById("find-hits");
  if (!input) return;
  const go = (key) => {
    try { localStorage.setItem(ME_KEY, key); } catch { /* 保存できなくても移動はする */ }
    location.hash = memberLink(key);
  };
  input.oninput = () => {
    const hits = findHits(input.value);
    if (!input.value.trim()) { out.innerHTML = ""; return; }
    out.innerHTML = hits.length
      ? hits.slice(0, 8).map((k) => `<button type="button" class="hit" data-key="${esc(k)}">${esc(nameOf(k))}</button>`).join("")
        + (hits.length > 8 ? `<span class="muted small">ほか${hits.length - 8}人（もう少し入力してください）</span>` : "")
      : `<span class="muted small">見つかりません。ゲーム内の名前の一部を入力してください。</span>`;
    out.querySelectorAll(".hit").forEach((b) => { b.onclick = () => go(b.dataset.key); });
  };
  input.onkeydown = (e) => {
    if (e.key !== "Enter") return;
    const hits = findHits(input.value);
    if (hits.length === 1) go(hits[0]);
  };
}

function drawOverlay(kind, rerender) {
  const el = document.getElementById("overlay");
  if (!el || typeof Chart === "undefined") return;
  const list = DATA[kind];
  const labels = list.map(OVERLAY[kind].x);
  const maps = list.map((p) => firstByKey(p.rows));
  const keys = [...new Set(list.flatMap((p) => p.rows.map((r) => r.key)))];
  const hlKeys = new Set(hlOf(kind).map((h) => h.key));
  const muted = css("--line-muted");
  const surface = css("--surface-1");
  const series = (key) => maps.map((m) => { const r = m.get(key); return r ? OVERLAY[kind].y(r) : null; });

  const datasets = keys.filter((k) => !hlKeys.has(k)).map((k) => ({
    label: nameOf(k), key: k, data: series(k),
    borderColor: muted, backgroundColor: muted,
    showLine: false, pointRadius: 3, pointHoverRadius: 6,
  }));
  // 強調メンバーは最後に描く（グレーの上に重なる）
  for (const h of hlOf(kind)) {
    const c = css(`--series-${h.slot}`);
    datasets.push({
      label: nameOf(h.key), key: h.key, data: series(h.key),
      borderColor: c, backgroundColor: c, pointBorderColor: surface, pointBorderWidth: 2,
      borderWidth: 2.5, pointRadius: 5, pointHoverRadius: 7, spanGaps: true,
    });
  }

  const fmt = (v) => v.toLocaleString("ja-JP", { maximumFractionDigits: 1 }) + "M";
  charts.push(new Chart(el, {
    type: "line",
    data: { labels, datasets },
    options: {
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "nearest", intersect: false, axis: "xy" },
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label}: ${fmt(ctx.raw)}` } },
      },
      scales: axisOpts(fmt),
      onClick: (evt, els) => {
        if (!els.length) return;
        const key = datasets[els[0].datasetIndex].key;
        if (addHighlight(kind, key)) rerender();
      },
    },
  }));

  app.querySelectorAll("[data-remove]").forEach((b) => {
    b.onclick = () => { state.hl[kind] = hlOf(kind).filter((h) => h.key !== b.dataset.remove); rerender(); };
  });
  const input = document.getElementById("hl-input");
  if (input) input.onchange = () => {
    const v = input.value.trim().toLowerCase();
    const hit = Object.entries(DATA.members).find(([, m]) => m.name.toLowerCase() === v);
    if (hit && addHighlight(kind, hit[0])) rerender();
  };
}

// ---------- 個人戦力・競技場戦力ランキング ----------
// 表（画面とPDF用の印刷ページで共通）
function powerTable(kind, idx) {
  const list = DATA[kind];
  const prev = idx > 0 ? firstByKey(list[idx - 1].rows) : null;
  return `
      <table>
        <thead><tr>
          <th>順位</th><th>名前</th><th class="num hide-sm">HQ</th><th class="num">${KINDS[kind].label}</th>
          <th class="num">先週比</th><th class="num">順位変動</th>
        </tr></thead>
        <tbody>${list[idx].rows.map((r) => {
          const p = prev?.get(r.key);
          return `<tr class="link" data-key="${esc(r.key)}">
            <td class="rank${r.rank <= 3 ? " top" : ""}">${r.rank}</td>
            <td class="name">${esc(nameOf(r.key))}</td>
            <td class="num hide-sm">${r.hq}</td>
            <td class="num">${fmtM(r.power)}</td>
            <td class="num">${idx === 0 ? "-" : deltaPower(r.power, p?.power)}</td>
            <td class="num">${idx === 0 ? "-" : deltaRank(r.rank, p?.rank)}</td>
          </tr>`;
        }).join("")}</tbody>
      </table>`;
}

function renderPowerKind(kind) {
  const list = DATA[kind];
  const label = KINDS[kind].label;
  if (!list.length) { app.innerHTML = `<p class="muted">まだ${label}のデータがありません。</p>`; return; }
  const idx = state.idx[kind] ?? list.length - 1;
  const rerender = () => { const y = window.scrollY; clearCharts(); renderPowerKind(kind); window.scrollTo(0, y); };

  app.innerHTML = `
    ${findHtml()}
    <h2>${label}ランキング</h2>
    <p class="lead">毎週土曜 09:00 JST（00:00 UTC）時点の${label}の順位です。名前をタップすると、その人の推移が見られます。</p>
    <div class="toolbar">
      <select id="sel" aria-label="表示する週">${options(list.map((p) => `${p.date}（土）時点`), idx)}</select>
      ${pdfLink(`${kind}-${list[idx].date}`)}
    </div>
    <div class="card">${powerTable(kind, idx)}
    </div>
    ${idx === 0 ? `<p class="note">先週比は2週目のデータから表示されます。</p>` : ""}
    ${overlayHtml(kind)}`;

  bindFind();
  bindOverlay(kind, rerender);
  bindTable();
  document.getElementById("sel").onchange = (e) => { state.idx[kind] = Number(e.target.value); rerender(); };
}

// ---------- 同盟対決ランキング ----------
function vsTable(idx) {
  const list = DATA.vs;
  const prev = idx > 0 ? firstByKey(list[idx - 1].rows) : null;
  return `
      <table>
        <thead><tr><th>順位</th><th>名前</th><th class="num">ポイント</th><th class="num">順位変動</th></tr></thead>
        <tbody>${list[idx].rows.map((r) => {
          const p = prev?.get(r.key);
          return `<tr class="link" data-key="${esc(r.key)}">
            <td class="rank${r.rank <= 3 ? " top" : ""}">${r.rank}</td>
            <td class="name">${esc(nameOf(r.key))}</td>
            <td class="num">${fmtInt(r.points)}</td>
            <td class="num">${idx === 0 ? "-" : deltaRank(r.rank, p?.rank)}</td>
          </tr>`;
        }).join("")}</tbody>
      </table>`;
}

function renderVs() {
  const list = DATA.vs;
  if (!list.length) { app.innerHTML = `<p class="muted">まだデータがありません。</p>`; return; }
  const idx = state.idx.vs ?? list.length - 1;
  const week = list[idx];
  const total = sum(week.rows, (r) => r.points);
  const rerender = () => { const y = window.scrollY; clearCharts(); renderVs(); window.scrollTo(0, y); };

  app.innerHTML = `
    ${findHtml()}
    <h2>同盟対決ランキング</h2>
    <p class="lead">1週間（月〜土）の同盟対決で獲得したポイントの順位です。名前をタップすると、その人の推移が見られます。</p>
    <div class="toolbar">
      <select id="sel" aria-label="表示する週">${options(list.map((v) => `${md(v.start)}〜${md(v.end)}`), idx)}</select>
      ${pdfLink(`vs-${week.start}`)}
    </div>
    <div class="tiles">
      <div class="tile"><div class="label">参加人数</div><div class="value">${week.rows.length}人</div></div>
      <div class="tile"><div class="label">合計ポイント</div><div class="value">${fmtM(total / 1e6)}</div></div>
    </div>
    <div class="card">${vsTable(idx)}
    </div>
    ${overlayHtml("vs")}`;

  bindFind();
  bindOverlay("vs", rerender);
  bindTable();
  document.getElementById("sel").onchange = (e) => { state.idx.vs = Number(e.target.value); rerender(); };
}

// ---------- 同盟全体 ----------
function growthTable(kind) {
  const list = DATA[kind];
  if (list.length < 2) return `<p class="muted">2週分のデータがたまると表示されます。</p>`;
  const last = list.at(-1);
  const prev = firstByKey(list.at(-2).rows);
  const g = last.rows
    .filter((r) => prev.has(r.key))
    .map((r) => ({ r, d: r.power - prev.get(r.key).power }))
    .sort((a, b) => b.d - a.d)
    .slice(0, 5);
  return `<table><thead><tr><th>#</th><th>名前</th><th class="num">伸び</th><th class="num">${KINDS[kind].label}</th></tr></thead>
    <tbody>${g.map((x, i) => `<tr class="link" data-key="${esc(x.r.key)}">
      <td class="rank">${i + 1}</td><td class="name">${esc(nameOf(x.r.key))}</td>
      <td class="num ${x.d > 0 ? "up" : ""}">${x.d > 0 ? "+" : ""}${x.d.toFixed(1)}M</td><td class="num">${fmtM(x.r.power)}</td></tr>`).join("")}</tbody></table>`;
}

function renderAlliance() {
  const V = DATA.vs;
  const tiles = Object.entries(KINDS).map(([kind, { label }]) => {
    const last = DATA[kind].at(-1);
    if (!last) return "";
    const total = sum(last.rows, (r) => r.power);
    return `
      <div class="tile"><div class="label">合計${label}</div><div class="value">${fmtInt(Math.round(total))}M</div></div>
      <div class="tile"><div class="label">平均${label}</div><div class="value">${fmtM(total / last.rows.length)}</div></div>`;
  }).join("");
  const lastP = DATA.power.at(-1);

  app.innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="label">メンバー数</div><div class="value">${lastP ? lastP.rows.length : "-"}人</div><div class="sub">${lastP ? lastP.date + " 時点" : ""}</div></div>
      ${tiles}
    </div>
    ${Object.entries(KINDS).map(([kind, { label }]) => `
      <h2>合計${label}の推移（M）</h2>
      <div class="card"><div class="chart-box"><canvas id="t-${kind}"></canvas></div>
        ${DATA[kind].length < 2 ? `<p class="note">2週分以上たまると推移が見られます。</p>` : ""}</div>`).join("")}
    <h2>同盟対決 合計ポイントの推移（M）</h2>
    <div class="card"><div class="chart-box"><canvas id="t-vs"></canvas></div></div>
    ${Object.entries(KINDS).map(([kind, { label }]) => `
      <h2>今週${label}がよく伸びたメンバー TOP5</h2>
      <div class="card">${growthTable(kind)}</div>`).join("")}`;

  for (const kind of Object.keys(KINDS)) {
    const L = DATA[kind];
    drawChart(`t-${kind}`, "line", L.map((p) => md(p.date)), [{ label: KINDS[kind].label, data: L.map((p) => Math.round(sum(p.rows, (r) => r.power))) }], { unit: "M", integer: true });
  }
  drawChart("t-vs", "bar", V.map((v) => `${md(v.start)}週`), [{ label: "VS", data: V.map((v) => Math.round(sum(v.rows, (r) => r.points) / 1e5) / 10) }], { unit: "M" });
  bindTable();
}

// ---------- シーズン1 決算報酬（区分。S.final なら確定） ----------
const s1State = (S) => (S.final ? "確定" : "暫定");
const TIERS = {
  leader: { label: "盟主", cls: "t-leader" },
  core: { label: "コア", cls: "t-core" },
  main: { label: "メイン", cls: "t-main" },
  contrib: { label: "貢献", cls: "t-contrib" },
  left: { label: "脱退", cls: "t-left" }, // 締め切り後に脱退（区分の対象外）
};
const fmtS = (v) => v.toFixed(1);
const badge = (t) => `<span class="tier ${TIERS[t].cls}">${TIERS[t].label}</span>`;
// 特別賞で入れ替えた人の区分の下に出す説明
const specialNote = (r) => r.leftAfter ? `<div class="small muted">締め切り後に脱退（区分の対象外）</div>` : r.promoted ? `<div class="small special">繰り上げ</div>` : !r.special ? "" : r.special.role === "receiver"
  ? `<div class="small special">特別賞（本来は${TIERS[r.special.orig].label}）</div>`
  : `<div class="small special">特別賞で${esc(nameOf(r.special.with))}さんにコアを譲渡</div>`;

// 区分を割り当てる。盟主・R4の名前は season1.csv（build.mjs が data.json の season1.r5 / r4 に入れる）
function s1Assign(S) {
  const r5 = new Set(S.r5);
  const r4 = new Set(S.r4);
  // 盟主・R4も含めた全員での総合点の順位（同点は同じ順位）
  const rows = S.rows.map((r) => ({ ...r }));
  rows.forEach((r, i) => { r.overall = i > 0 && r.total === rows[i - 1].total ? rows[i - 1].overall : i + 1; });
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const leaders = [
    ...S.r5.filter((k) => byKey.has(k)).map((k) => ({ ...byKey.get(k), role: "R5", tier: "leader" })),
    ...S.r4.filter((k) => byKey.has(k) && !r5.has(k)).map((k) => ({ ...byKey.get(k), role: "R4", tier: "core" })).sort((a, b) => b.total - a.total),
  ];
  const others = rows.filter((r) => !r5.has(r.key) && !r4.has(r.key)).map((r, i) => ({
    ...r,
    tier: i < S.coreFromR3 ? "core" : i < S.coreFromR3 + S.main ? "main" : "contrib",
  }));
  others.forEach((r, i) => { r.place = i > 0 && r.total === others[i - 1].total ? others[i - 1].place : i + 1; });
  // 特別賞: R4（giver）がコア報酬を受賞者（receiver）に譲る。
  // giver の区分は s.giverTier（指定がなければ受賞者の本来の区分と入れ替え）。
  // R3〜R1のメイン枠は「S.main − メインになったR4の人数」。受賞者が抜けて空いた枠は次点から繰り上げる
  let giverMain = 0;
  for (const s of S.special ?? []) {
    const g = leaders.find((r) => r.key === s.giver);
    const o = others.find((r) => r.key === s.receiver);
    if (!g || !o) continue;
    const orig = o.tier;
    o.tier = g.tier;
    g.tier = s.giverTier ?? orig;
    if (g.tier === "main") giverMain++;
    o.special = { role: "receiver", orig, with: s.giver };
    g.special = { role: "giver", orig: "core", with: s.receiver };
  }
  let mainLeft = S.main - giverMain;
  let mainEnd = others.length; // この番号の行の上に、メインと貢献の区切り線
  const leftAfter = new Set(S.leftAfter ?? []);
  others.forEach((r, i) => {
    if (leftAfter.has(r.key)) { r.tier = "left"; r.leftAfter = true; return; }
    if (r.special || i < S.coreFromR3) return;
    const before = r.tier;
    r.tier = mainLeft > 0 ? "main" : "contrib";
    if (r.tier === "main") mainLeft--;
    else if (mainEnd === others.length) mainEnd = i;
    if (before === "contrib" && r.tier === "main") r.promoted = true;
  });
  const cuts = [S.coreFromR3, mainEnd];
  const ties = cuts.filter((b) => others[b] && others[b].total === others[b - 1].total);
  return { leaders, others, ties, cuts };
}

// 総合点・個人戦力・同盟対決のセル（両方の表で共通）
const s1Cells = (r) => `
  <td class="num strong">${fmtS(r.total)}<div class="muted small normal">全体${r.overall}位</div></td>
  <td class="num">${r.powerRank}位<span class="muted small">（${fmtS(r.powerScore)}点）</span><div class="muted small">${fmtM(r.power)}</div></td>
  <td class="num">${r.vsRank}位<span class="muted small">（${fmtS(r.vsScore)}点）</span><div class="muted small">${fmtM(r.vsPoints / 1e6)}</div></td>`;

// 区分の説明と表（画面とPDF用の印刷ページで共通）。pages=true ならPDF用にページごとのHTMLの配列を返す
function season1Html(S, pages = false) {
  const { leaders, others, ties, cuts: cutList } = s1Assign(S);
  const all = [...leaders, ...others];
  const count = (t) => all.filter((r) => r.tier === t).length;
  const weeks = S.weeks.length ? S.weeks.map((w) => `${md(w.start)}〜${md(w.end)}`).join("、") : "まだありません";
  const cuts = new Set(cutList); // この順番の行の上に区切り線

  const intro = `
    <h2>シーズン1 決算報酬 区分（${s1State(S)}）</h2>
    <div class="card">
      <p class="note" style="margin:0">${S.final
        ? `${md(S.end)}（土）9:00 JST（00:00 UTC）時点のデータで締め切った確定の区分です。特別賞の入れ替えを反映しています。`
        : `現時点のデータで計算した暫定の区分です。最終的な区分はシーズン終了（${md(S.end)}）時点のデータで決まります。`}</p>
      <ul class="rules">
        <li>総合点 ＝ 個人戦力順位点 × ${S.wPower} ＋ 同盟対決順位点 × ${S.wVs}</li>
        <li>順位点は100点満点です（同盟全体で1位＝100点、最下位＝0点）。</li>
        <li>個人戦力: ${S.powerDate}（土）時点</li>
        <li>同盟対決の累計: ${weeks}</li>
        <li>総合点の下の「全体○位」は、盟主・R4を含めた全員での総合点の順位です。</li>
        <li>R4はコアメンバー確定です。R3〜R1は総合点の上位${S.coreFromR3}名がコア、次の${S.main}名がメイン、それ以外が貢献メンバーです。</li>
        ${(S.special ?? []).map((s) => `<li>特別賞: R4の${esc(nameOf(s.giver))}さんがコア報酬を譲り、${esc(nameOf(s.receiver))}さんがコアになります${s.reason ? `（${esc(s.reason)}）` : ""}。</li>`).join("")}
        ${(S.special ?? []).some((s) => s.giverTier === "contrib") ? `<li>コアを譲ったR4は貢献メンバーです。受賞者が抜けて空いたメイン枠は、R3〜R1の次の順位の人に繰り上げています。</li>` : ""}
        ${S.leftAfter?.length ? `<li>締め切り後に脱退した${S.leftAfter.map((k) => esc(nameOf(k))).join("・")}さんは区分の対象外です（点数の計算には含めたままです）。空いた枠は次の順位の人に繰り上げています。</li>` : ""}
        ${S.r4Absent?.length ? `<li>R4の${S.r4Absent.map((k) => esc(nameOf(k))).join("、")}さんが${S.powerDate}時点で不在のため、コア枠${S.r4Absent.length}名分をR3〜R1に繰り上げています。</li>` : ""}
      </ul>
    </div>
    <div class="tiles">
      ${Object.entries(TIERS).filter(([t]) => t !== "left").map(([t, { label }]) => `<div class="tile"><div class="label">${t === "leader" ? label : label + "メンバー"}</div><div class="value">${count(t)}人</div></div>`).join("")}
    </div>
    ${leaders.length ? `
      <h2>盟主・R4</h2>
      <div class="card"><table class="s1">
        <thead><tr><th>区分</th><th>名前</th><th class="num">総合点</th><th class="num">個人戦力</th><th class="num">同盟対決累計</th></tr></thead>
        <tbody>${leaders.map((r) => `<tr class="link" data-key="${esc(r.key)}">
          <td>${badge(r.tier)}${specialNote(r)}</td><td class="name">${esc(nameOf(r.key))}</td>${s1Cells(r)}</tr>`).join("")}</tbody>
      </table>
      <p class="note">盟主・R4の総合点は参考値です（区分には影響しません）。</p></div>` : ""}
`;
  // R3〜R1の表。from〜to は others の何番目から何番目まで（区切り線の位置を全体の番号で決めるため）
  const ranking = (title, from, to) => `
    <h2>${title}</h2>
    <div class="card">
      <table class="s1">
        <thead><tr>
          <th>順位</th><th>名前</th><th>区分</th><th class="num">総合点</th>
          <th class="num">個人戦力</th><th class="num">同盟対決累計</th>
        </tr></thead>
        <tbody>${others.slice(from, to).map((r, j) => `<tr class="link${cuts.has(from + j) && j > 0 ? " cut" : ""}" data-key="${esc(r.key)}">
          <td class="rank${r.place <= 3 ? " top" : ""}">${r.place}</td>
          <td class="name">${esc(nameOf(r.key))}</td>
          <td>${badge(r.tier)}${specialNote(r)}</td>${s1Cells(r)}
        </tr>`).join("")}</tbody>
      </table>
    </div>`;
  const notes = `
    <p class="note">個人戦力・同盟対決の順位は同盟全体（${S.n}人）での順位で、同じ値の人は同じ順位です。途中加入・途中離脱による補正はありません。</p>
    ${ties.length ? `<p class="warn">区分の境目（${ties.map((b) => `${b}番目と${b + 1}番目`).join("、")}）が同点です。表では個人戦力の順位が高い人を上にしています。</p>` : ""}`;

  if (!pages) return intro + ranking("R3〜R1 総合点ランキング", 0, others.length) + notes;
  // PDF用: 1ページ目＝基準＋盟主・R4、2ページ目＝50位まで、3ページ目＝51位から
  const split = others.findIndex((r) => r.place > S1_PAGE_TOP);
  const cut = split < 0 ? others.length : split;
  return [
    intro,
    ranking(`R3〜R1 総合点ランキング（1〜${S1_PAGE_TOP}位）`, 0, cut) + (cut < others.length ? "" : notes),
    ...(cut < others.length ? [ranking(`R3〜R1 総合点ランキング（${S1_PAGE_TOP + 1}位〜）`, cut, others.length) + notes] : []),
  ];
}
const S1_PAGE_TOP = 50; // PDFの2ページ目に載せる順位まで（build-pdf.mjs の S1_PAGE_TOP も同じ値にする）

function renderSeason1() {
  const S = DATA.season1;
  if (!S) { app.innerHTML = `<p class="muted">まだデータがありません。</p>`; return; }
  const pdf = pdfLink(`season1-${S.powerDate}`);
  app.innerHTML = `
    ${findHtml()}
    ${pdf ? `<div class="toolbar">${pdf}</div>` : ""}
    ${season1Html(S)}`;

  bindFind();
  bindTable();
}

// ---------- メンバー個別 ----------
function renderMember(key) {
  const hist = {};
  for (const kind of Object.keys(KINDS)) hist[kind] = DATA[kind].map((p) => ({ date: p.date, r: firstByKey(p.rows).get(key) }));
  const vh = DATA.vs.map((v) => ({ v, r: firstByKey(v.rows).get(key) }));
  const cur = Object.fromEntries(Object.keys(KINDS).map((k) => [k, [...hist[k]].reverse().find((x) => x.r)]));
  const curVs = [...vh].reverse().find((x) => x.r);
  if (!cur.power && !cur.arena && !curVs) { app.innerHTML = `<a class="back" href="#/power">← 戻る</a><p class="muted">メンバーが見つかりません。</p>`; return; }
  const inLatest = !!hist.power.at(-1)?.r;

  // 個人戦力と競技場戦力の日付をまとめた記録表
  const dates = [...new Set(Object.values(hist).flatMap((h) => h.map((x) => x.date)))].sort();
  const at = (kind, date) => hist[kind].find((x) => x.date === date)?.r;
  const prevOf = (kind, date) => { const h = hist[kind]; const i = h.findIndex((x) => x.date === date); return i > 0 ? h[i - 1].r : undefined; };
  const cell = (kind, date) => {
    const r = at(kind, date);
    if (!r) return `<td class="num">-</td><td class="num hide-sm">-</td>`;
    const i = hist[kind].findIndex((x) => x.date === date);
    return `<td class="num">${fmtM(r.power)}<span class="muted small">（${r.rank}位）</span></td><td class="num hide-sm">${i === 0 ? "-" : deltaPower(r.power, prevOf(kind, date)?.power)}</td>`;
  };
  const labelsOf = (kind) => hist[kind].map((x) => md(x.date));
  const hq = cur.power?.r.hq ?? cur.arena?.r.hq;
  // シーズン1の区分（盟主・R4は区分だけ、R3〜R1は総合点の順位も出す）
  let s1 = null;
  if (DATA.season1 && !DATA.members[key]?.left) {
    const { leaders, others } = s1Assign(DATA.season1);
    const l = leaders.find((r) => r.key === key);
    const o = others.find((r) => r.key === key);
    const sp = (r) => (r.promoted ? "・繰り上げ" : r.special ? (r.special.role === "receiver" ? "・特別賞" : "・特別賞でコアを譲渡") : "");
    if (l) s1 = { tier: l.tier, sub: (l.role === "R5" ? "盟主" : "R4") + sp(l) };
    else if (o) s1 = { tier: o.tier, sub: `R3〜R1で${o.place}位（総合点 ${fmtS(o.total)}）${sp(o)}` };
  }

  app.innerHTML = `
    <a class="back" href="javascript:history.back()">← 戻る</a>
    <h2>${esc(nameOf(key))}</h2>
    ${DATA.members[key]?.left ? `<p class="note">このメンバーは脱退済みです。過去の記録だけを表示しています。</p>` : DATA.power.length && !inLatest ? `<p class="note">最新（${DATA.power.at(-1).date}）の個人戦力データにはいません。</p>` : ""}
    <div class="tiles">
      ${Object.entries(KINDS).map(([k, { label }]) => `
        <div class="tile"><div class="label">${label}</div><div class="value">${cur[k] ? fmtM(cur[k].r.power) : "-"}</div><div class="sub">${cur[k] ? `${cur[k].r.rank}位（${cur[k].date}）` : ""}</div></div>`).join("")}
      <div class="tile"><div class="label">HQレベル</div><div class="value">${hq ?? "-"}</div></div>
      <div class="tile"><div class="label">直近の同盟対決</div><div class="value">${curVs ? curVs.r.rank + "位" : "-"}</div><div class="sub">${curVs ? fmtInt(curVs.r.points) + " pt" : ""}</div></div>
      ${s1 ? `<div class="tile"><div class="label"><a href="#/season1">シーズン1 区分（${s1State(DATA.season1)}）</a></div><div class="value">${badge(s1.tier)}</div><div class="sub">${s1.sub}</div></div>` : ""}
    </div>
    ${Object.entries(KINDS).map(([k, { label }]) => `
      <h2>${label}の推移（M）</h2>
      <div class="card"><div class="chart-box"><canvas id="m-${k}"></canvas></div>
        <p class="note">点線は同盟平均（その週のランキングに載っている全員の平均）です。</p>
        ${DATA[k].length < 2 ? `<p class="note">2週分以上たまると推移が見られます。</p>` : ""}</div>`).join("")}
    <h2>同盟対決ポイントの推移（M）</h2>
    <div class="card"><div class="chart-box"><canvas id="m-vs"></canvas></div>
      <p class="note">点線は同盟平均（その週のランキングに載っている全員の平均）です。上位の人が大きく稼ぐため、平均は真ん中の順位の人より高めに出ます（グラフをタップすると両方見られます）。</p></div>
    <h2>順位の推移</h2>
    <div class="card"><div class="chart-box"><canvas id="m-rank"></canvas></div>
      <p class="note">同盟対決の順位は、その週の最終日（土曜）の位置に表示しています。</p></div>
    <h2>記録</h2>
    <div class="card">
      <table>
        <thead><tr><th>日付</th><th class="num">個人戦力</th><th class="num hide-sm">前週比</th><th class="num">競技場戦力</th><th class="num hide-sm">前週比</th></tr></thead>
        <tbody>${dates.slice().reverse().map((d) => `<tr><td>${md(d)}</td>${cell("power", d)}${cell("arena", d)}</tr>`).join("")}</tbody>
      </table>
      <table style="margin-top:12px">
        <thead><tr><th>同盟対決</th><th class="num">順位</th><th class="num">ポイント</th></tr></thead>
        <tbody>${vh.map((x) => x.r ? `<tr><td>${md(x.v.start)}〜${md(x.v.end)}</td><td class="num">${x.r.rank}</td><td class="num">${fmtInt(x.r.points)}</td></tr>` : "").reverse().join("")}</tbody>
      </table>
    </div>`;

  for (const k of Object.keys(KINDS)) {
    // 同盟平均＝その週のランキングに載っている全員（同じ人の重複は除く）の平均
    const avg = DATA[k].map((p) => {
      const rows = [...firstByKey(p.rows).values()];
      return rows.length ? Math.round((sum(rows, (r) => r.power) / rows.length) * 10) / 10 : null;
    });
    drawChart(`m-${k}`, "line", labelsOf(k), [
      { label: nameOf(key), data: hist[k].map((x) => x.r?.power ?? null) },
      { label: "同盟平均", data: avg, ref: true },
    ], { unit: "M" });
  }
  // 順位は個人戦力・競技場戦力・同盟対決を同じ軸（順位）で重ねる
  // 同盟対決は週の最終日（土曜＝戦力のスクショと同じ日）の位置に置く
  const vsAt = new Map(vh.filter((x) => x.r).map((x) => [x.v.end, x.r.rank]));
  const rankDates = [...new Set([...dates, ...vh.map((x) => x.v.end)])].sort();
  drawChart("m-rank", "line", rankDates.map(md), [
    ...Object.entries(KINDS).map(([k, { label }]) => ({ label: `${label}の順位`, data: rankDates.map((d) => at(k, d)?.rank ?? null) })),
    { label: "同盟対決の順位", data: rankDates.map((d) => vsAt.get(d) ?? null) },
  ], { reverse: true, unit: "位", integer: true });
  // 同盟対決: 本人は棒、同盟平均は点線で重ねる。真ん中の順位の人（中央値）はタップしたときだけ出す
  const toM = (pt) => Math.round(pt / 1e5) / 10;
  const vsStats = DATA.vs.map((v) => {
    const pts = [...firstByKey(v.rows).values()].map((r) => r.points).sort((a, b) => a - b);
    if (!pts.length) return { avg: null, med: null };
    const n = pts.length;
    const med = n % 2 ? pts[(n - 1) / 2] : (pts[n / 2 - 1] + pts[n / 2]) / 2;
    return { avg: toM(pts.reduce((s, p) => s + p, 0) / n), med: toM(med) };
  });
  drawChart("m-vs", "bar", vh.map((x) => `${md(x.v.start)}週`), [
    { label: nameOf(key), data: vh.map((x) => (x.r ? toM(x.r.points) : null)) },
    { label: "同盟平均", data: vsStats.map((s) => s.avg), ref: true },
  ], { unit: "M", afterBody: (i) => (vsStats[i].med == null ? "" : `真ん中の順位の人: ${fmtM(vsStats[i].med)}`) });
}

// ---------- PDF（build-pdf.mjs が pdf/ に作る。pdf/index.json にあるものだけリンクを出す） ----------
let PDFS = new Set();
const pdfLink = (name) => PDFS.has(name)
  ? `<a class="dl" href="pdf/${encodeURIComponent(name)}.pdf" download>PDFで保存</a>` : "";

// 印刷ページ（#/print/種類/日付）。build-pdf.mjs がこのページをPDFにする
function renderPrint(kind, date) {
  document.body.classList.add("print");
  const head = (title, sub) => `<h1 class="print-title">同盟ランキング｜${title}</h1><p class="print-sub">${sub}</p>`;
  const gen = `<p class="note">データ更新: ${new Date(DATA.generatedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })} JST</p>`;
  if (KINDS[kind]) {
    const idx = DATA[kind].findIndex((p) => p.date === date);
    if (idx < 0) { app.innerHTML = `<p>データがありません。</p>`; return; }
    app.innerHTML = head(`${KINDS[kind].label}ランキング`, `${date}（土）09:00 JST（00:00 UTC）時点 ／ ${DATA[kind][idx].rows.length}人`) + powerTable(kind, idx) + gen;
  } else if (kind === "vs") {
    const idx = DATA.vs.findIndex((v) => v.start === date);
    if (idx < 0) { app.innerHTML = `<p>データがありません。</p>`; return; }
    const w = DATA.vs[idx];
    app.innerHTML = head("同盟対決ランキング", `${w.start} 〜 ${w.end} ／ ${w.rows.length}人 ／ 合計 ${fmtM(sum(w.rows, (r) => r.points) / 1e6)}`) + vsTable(idx) + gen;
  } else if (kind === "season1" && DATA.season1) {
    // シーズン1は複数ページ。ページごとに A4 1枚へ収める
    // #/print/season1/2 のようにページ番号を付けると、そのページだけを出す（画像に保存するとき用）
    const pages = season1Html(DATA.season1, true);
    const title = head(`シーズン1 区分（${s1State(DATA.season1)}）`, `個人戦力 ${DATA.season1.powerDate}（土）時点`);
    const only = Number(date) || 0;
    if (only) document.body.classList.add("print-one");
    app.innerHTML = pages.map((html, i) => only && i + 1 !== only ? "" : `<section class="print-page">${i === 0 ? title : ""}${html}${i === pages.length - 1 ? gen : ""}<p class="print-pageno">${i + 1} / ${pages.length}</p></section>`).join("");
    document.fonts.ready.then(() => { app.querySelectorAll(".print-page").forEach(fitOnePage); document.body.dataset.ready = "1"; });
    return;
  } else {
    app.innerHTML = `<p>データがありません。</p>`;
  }
  splitPrintColumns();
  // Webフォントの読み込みで高さが変わるので、読み込み後に縮小率を決める
  document.fonts.ready.then(() => { fitOnePage(app); document.body.dataset.ready = "1"; });
}

// 長い表は行を半分に分け、左右2列に並べる（見出し行は両方に付ける）
function splitPrintColumns(minRows = 30) {
  app.querySelectorAll("table").forEach((t) => {
    const rows = [...(t.tBodies[0]?.rows ?? [])];
    if (rows.length < minRows) return;
    const half = Math.ceil(rows.length / 2);
    const t2 = t.cloneNode(false);
    if (t.tHead) t2.appendChild(t.tHead.cloneNode(true));
    const body = document.createElement("tbody");
    rows.slice(half).forEach((r) => body.appendChild(r));
    t2.appendChild(body);
    const wrap = document.createElement("div");
    wrap.className = "print-cols";
    t.replaceWith(wrap);
    for (const tbl of [t, t2]) {
      const col = document.createElement("div");
      col.className = "print-col";
      col.appendChild(tbl);
      wrap.appendChild(col);
    }
  });
}

// A4（style.css の @page の余白を引いた範囲）1枚に収まるよう、はみ出す分だけ全体を縮小する
// el はページ全体（#app）か、複数ページのときの1ページ分（section.print-page）
function fitOnePage(el) {
  const mm = 96 / 25.4;
  const pageW = (210 - 24) * mm, pageH = (297 - 26) * mm * 0.98; // 端数で次のページにはみ出さないよう少し余裕を持たせる
  el.style.zoom = "";
  el.style.width = `${pageW}px`;
  let z = Math.min(1, pageH / el.scrollHeight);
  for (let i = 0; i < 3 && z < 1; i++) {
    // 縮小した分だけ横幅を広げて組み直し、高さを測り直す
    el.style.width = `${pageW / z}px`;
    z = Math.min(1, pageH / el.scrollHeight);
  }
  el.style.width = `${pageW / z}px`;
  el.style.zoom = String(z);
  // 縮小後の実際の高さで確かめ、まだはみ出すなら少しずつ縮める（見出しの余白などの誤差対策）
  for (let i = 0; i < 20 && el.getBoundingClientRect().height > pageH; i++) {
    z *= 0.97;
    el.style.width = `${pageW / z}px`;
    el.style.zoom = String(z);
  }
}

// ---------- 共通の操作 ----------
function bindTable() {
  app.querySelectorAll("tr.link").forEach((tr) => { tr.onclick = () => { location.hash = memberLink(tr.dataset.key); }; });
}
// ---------- ルーティング ----------
function route() {
  clearCharts();
  const [, page = "power", arg] = location.hash.split("/");
  const tab = page === "member" ? null : page;
  document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tab));
  if (page !== "member") window.scrollTo(0, 0);
  if (page === "print") return renderPrint(arg, location.hash.split("/")[3]);
  if (page === "member") renderMember(decodeURIComponent(arg ?? ""));
  else if (page === "vs") renderVs();
  else if (page === "alliance") renderAlliance();
  else if (page === "season1") renderSeason1();
  else if (KINDS[page]) renderPowerKind(page);
  else renderPowerKind("power");
}

window.addEventListener("hashchange", route);

// pdf/index.json はなくてもよい（PDFをまだ作っていなければボタンを出さない）
const pdfList = fetch("pdf/index.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
fetch("data.json", { cache: "no-cache" })
  .then((r) => r.json())
  .then(async (d) => {
    PDFS = new Set(await pdfList);
    DATA = d;
    DATA.arena ??= [];
    state.hl = {};
    document.getElementById("updated").textContent = `データ更新: ${new Date(d.generatedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })} JST`;
    route();
  })
  .catch(() => { app.innerHTML = `<p class="muted">データを読み込めませんでした。</p>`; });
