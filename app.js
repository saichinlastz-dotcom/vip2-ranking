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
  query: "",
  hl: {}, // グラフごとの強調メンバー { power: [{ key, slot }], ... }。slot は色番号（人に固定）
};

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
const matches = (r, q) => !q || (r.name + " " + nameOf(r.key)).toLowerCase().includes(q);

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

// 折れ線・棒グラフ。series = [{ label, data }]（2系列以上なら凡例を表示）
function drawChart(id, type, labels, series, { reverse = false, unit = "", integer = false } = {}) {
  const el = document.getElementById(id);
  if (!el || typeof Chart === "undefined") return;
  const fmt = (v) => (integer ? fmtInt(v) : v.toLocaleString("ja-JP", { maximumFractionDigits: 1 })) + unit;
  const datasets = series.map((s, i) => {
    const color = css(`--series-${i + 1}`);
    return {
      label: s.label,
      data: s.data,
      borderColor: color,
      backgroundColor: color,
      borderWidth: type === "line" ? 2 : 0,
      pointRadius: 4,
      pointHoverRadius: 6,
      borderRadius: type === "bar" ? 4 : 0,
      maxBarThickness: 28,
      spanGaps: true,
    };
  });
  charts.push(new Chart(el, {
    type,
    data: { labels, datasets },
    options: {
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: series.length > 1, labels: { color: css("--text-primary"), boxWidth: 12, boxHeight: 12 } },
        tooltip: { callbacks: { label: (ctx) => `${series.length > 1 ? ctx.dataset.label + ": " : ""}${ctx.raw == null ? "データなし" : fmt(ctx.raw)}` } },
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

function overlayHtml(kind) {
  return `
    <h2>メンバー全員の${OVERLAY[kind].label}の推移</h2>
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
      <p class="note">グレーの点をタップすると、その人を強調表示に追加できます。${DATA[kind].length < 2 ? "2週分以上たまると、強調した人の点が線でつながります。" : ""}</p>
    </div>`;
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
function renderPowerKind(kind) {
  const list = DATA[kind];
  const label = KINDS[kind].label;
  if (!list.length) { app.innerHTML = `<p class="muted">まだ${label}のデータがありません。</p>`; return; }
  const idx = state.idx[kind] ?? list.length - 1;
  const snap = list[idx];
  const prev = idx > 0 ? firstByKey(list[idx - 1].rows) : null;
  const q = state.query.trim().toLowerCase();
  const rows = snap.rows.filter((r) => matches(r, q));
  const rerender = () => { clearCharts(); renderPowerKind(kind); };

  app.innerHTML = `
    ${overlayHtml(kind)}
    <h2>${label}ランキング</h2>
    <div class="toolbar">
      <select id="sel">${options(list.map((p) => `${p.date}（土）時点`), idx)}</select>
      <input id="q" type="search" placeholder="名前で検索" value="${esc(state.query)}">
    </div>
    <div class="card">
      <table>
        <thead><tr>
          <th>順位</th><th>名前</th><th class="num hide-sm">HQ</th><th class="num">${label}</th>
          <th class="num">先週比</th><th class="num">順位変動</th>
        </tr></thead>
        <tbody>${rows.map((r) => {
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
      </table>
      ${rows.length === 0 ? `<p class="muted">該当するメンバーがいません。</p>` : ""}
    </div>
    <p class="note">名前をタップすると、その人の推移が見られます。${idx === 0 ? "先週比は2週目のデータから表示されます。" : ""}</p>`;

  drawOverlay(kind, rerender);
  bindTable();
  document.getElementById("sel").onchange = (e) => { state.idx[kind] = Number(e.target.value); rerender(); };
  bindSearch(rerender);
}

// ---------- 同盟対決ランキング ----------
function renderVs() {
  const list = DATA.vs;
  if (!list.length) { app.innerHTML = `<p class="muted">まだデータがありません。</p>`; return; }
  const idx = state.idx.vs ?? list.length - 1;
  const week = list[idx];
  const prev = idx > 0 ? firstByKey(list[idx - 1].rows) : null;
  const q = state.query.trim().toLowerCase();
  const rows = week.rows.filter((r) => matches(r, q));
  const total = sum(week.rows, (r) => r.points);
  const rerender = () => { clearCharts(); renderVs(); };

  app.innerHTML = `
    ${overlayHtml("vs")}
    <h2>同盟対決ランキング</h2>
    <div class="toolbar">
      <select id="sel">${options(list.map((v) => `${md(v.start)}〜${md(v.end)}`), idx)}</select>
      <input id="q" type="search" placeholder="名前で検索" value="${esc(state.query)}">
    </div>
    <div class="tiles">
      <div class="tile"><div class="label">参加人数</div><div class="value">${week.rows.length}人</div></div>
      <div class="tile"><div class="label">合計ポイント</div><div class="value">${fmtM(total / 1e6)}</div></div>
    </div>
    <div class="card">
      <table>
        <thead><tr><th>順位</th><th>名前</th><th class="num">ポイント</th><th class="num">順位変動</th></tr></thead>
        <tbody>${rows.map((r) => {
          const p = prev?.get(r.key);
          return `<tr class="link" data-key="${esc(r.key)}">
            <td class="rank${r.rank <= 3 ? " top" : ""}">${r.rank}</td>
            <td class="name">${esc(nameOf(r.key))}</td>
            <td class="num">${fmtInt(r.points)}</td>
            <td class="num">${idx === 0 ? "-" : deltaRank(r.rank, p?.rank)}</td>
          </tr>`;
        }).join("")}</tbody>
      </table>
      ${rows.length === 0 ? `<p class="muted">該当するメンバーがいません。</p>` : ""}
    </div>`;

  drawOverlay("vs", rerender);
  bindTable();
  document.getElementById("sel").onchange = (e) => { state.idx.vs = Number(e.target.value); rerender(); };
  bindSearch(rerender);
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

// ---------- シーズン1 決算報酬（暫定区分） ----------
const TIERS = {
  leader: { label: "盟主", cls: "t-leader" },
  core: { label: "コア", cls: "t-core" },
  main: { label: "メイン", cls: "t-main" },
  contrib: { label: "貢献", cls: "t-contrib" },
};
const fmtS = (v) => v.toFixed(1);
const badge = (t) => `<span class="tier ${TIERS[t].cls}">${TIERS[t].label}</span>`;

// 盟主・R4の選択（除外する人）。初期値は season1.csv。画面で変えた内容はこの端末に保存する
const S1_KEY = "season1-selection";
function s1Selection(S) {
  const def = JSON.stringify([S.r5, S.r4]);
  if (!state.s1) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(S1_KEY)); } catch { /* 読めなければ初期値 */ }
    const ok = saved && saved.def === def; // season1.csv が変わったら保存分は使わない
    state.s1 = { def, r5: ok ? saved.r5 : [...S.r5], r4: ok ? saved.r4 : [...S.r4] };
  }
  return state.s1;
}
function s1Save() {
  try { localStorage.setItem(S1_KEY, JSON.stringify(state.s1)); } catch { /* 保存できなくても表示は続ける */ }
}

// 選択に応じて区分を割り当てる
function s1Assign(S, sel) {
  const r5 = new Set(sel.r5);
  const r4 = new Set(sel.r4);
  const byKey = new Map(S.rows.map((r) => [r.key, r]));
  const leaders = [
    ...sel.r5.filter((k) => byKey.has(k)).map((k) => ({ ...byKey.get(k), role: "R5", tier: "leader" })),
    ...sel.r4.filter((k) => byKey.has(k) && !r5.has(k)).map((k) => ({ ...byKey.get(k), role: "R4", tier: "core" })).sort((a, b) => b.total - a.total),
  ];
  const others = S.rows.filter((r) => !r5.has(r.key) && !r4.has(r.key)).map((r, i) => ({
    ...r,
    tier: i < S.coreFromR3 ? "core" : i < S.coreFromR3 + S.main ? "main" : "contrib",
  }));
  others.forEach((r, i) => { r.place = i > 0 && r.total === others[i - 1].total ? others[i - 1].place : i + 1; });
  const ties = [S.coreFromR3, S.coreFromR3 + S.main].filter((b) => others[b] && others[b].total === others[b - 1].total);
  return { leaders, others, ties };
}

function s1RoleEditor(role, keys, S) {
  const label = role === "R5" ? "盟主" : "R4";
  const want = role === "R5" ? 1 : 8;
  return `
    <div class="role-edit">
      <div class="role-head">${label} <span class="muted small">${keys.length}名${keys.length !== want ? `（基準は${want}名）` : ""}</span></div>
      <div class="hl-bar">
        ${keys.map((k) => `<span class="chip">${esc(nameOf(k))}<button type="button" class="chip-x" data-unsel="${esc(k)}" aria-label="${esc(nameOf(k))}を${label}から外す">×</button></span>`).join("")}
      </div>
      <div class="hl-add">
        <input data-add="${role}" list="s1-cand" placeholder="${label}に追加（名前を入力）">
      </div>
    </div>`;
}

// 総合点・個人戦力・同盟対決のセル（両方の表で共通）
const s1Cells = (r) => `
  <td class="num strong">${fmtS(r.total)}</td>
  <td class="num">${r.powerRank}位<span class="muted small">（${fmtS(r.powerScore)}点）</span><div class="muted small">${fmtM(r.power)}</div></td>
  <td class="num">${r.vsRank}位<span class="muted small">（${fmtS(r.vsScore)}点）</span><div class="muted small">${fmtM(r.vsPoints / 1e6)}</div></td>`;

function renderSeason1() {
  const S = DATA.season1;
  if (!S) { app.innerHTML = `<p class="muted">まだデータがありません。</p>`; return; }
  const sel = s1Selection(S);
  const { leaders, others, ties } = s1Assign(S, sel);
  const q = state.query.trim().toLowerCase();
  const shown = others.filter((r) => matches(r, q));
  const all = [...leaders, ...others];
  const count = (t) => all.filter((r) => r.tier === t).length;
  const weeks = S.weeks.length ? S.weeks.map((w) => `${md(w.start)}〜${md(w.end)}`).join("、") : "まだありません";
  const rerender = () => renderSeason1();
  const cuts = new Set([S.coreFromR3, S.coreFromR3 + S.main]); // この順番の行の上に区切り線
  const changed = JSON.stringify([sel.r5, sel.r4]) !== sel.def;
  const taken = new Set([...sel.r5, ...sel.r4]);

  app.innerHTML = `
    <h2>シーズン1 決算報酬 区分（暫定）</h2>
    <div class="card">
      <p class="note" style="margin:0">現時点のデータで計算した暫定の区分です。最終的な区分はシーズン終了（${md(S.end)}）時点のデータで決まります。</p>
      <ul class="rules">
        <li>総合点 ＝ 個人戦力順位点 × ${S.wPower} ＋ 同盟対決順位点 × ${S.wVs}</li>
        <li>順位点は100点満点です（同盟全体で1位＝100点、最下位＝0点）。</li>
        <li>個人戦力: ${S.powerDate}（土）時点</li>
        <li>同盟対決の累計: ${weeks}</li>
        <li>R4はコアメンバー確定です。R3〜R1は総合点の上位${S.coreFromR3}名がコア、次の${S.main}名がメイン、それ以外が貢献メンバーです。</li>
      </ul>
    </div>
    <h2>盟主・R4の選択（総合点ランキングから除外）</h2>
    <div class="card">
      ${s1RoleEditor("R5", sel.r5, S)}
      ${s1RoleEditor("R4", sel.r4, S)}
      <datalist id="s1-cand">${S.rows.filter((r) => !taken.has(r.key)).map((r) => `<option value="${esc(nameOf(r.key))}">`).join("")}</datalist>
      <p class="note">×で外すとR3〜R1として計算されます。変更はこの端末にだけ保存され、ほかの人の画面には影響しません。
        ${changed ? `<button type="button" id="s1-reset" class="link-btn">初期設定に戻す</button>` : ""}</p>
    </div>
    <div class="tiles">
      ${Object.entries(TIERS).map(([t, { label }]) => `<div class="tile"><div class="label">${t === "leader" ? label : label + "メンバー"}</div><div class="value">${count(t)}人</div></div>`).join("")}
    </div>
    ${leaders.length ? `
      <h2>盟主・R4（区分確定）</h2>
      <div class="card"><table class="s1">
        <thead><tr><th>区分</th><th>名前</th><th class="num">総合点</th><th class="num">個人戦力</th><th class="num">同盟対決累計</th></tr></thead>
        <tbody>${leaders.map((r) => `<tr class="link" data-key="${esc(r.key)}">
          <td>${badge(r.tier)}</td><td class="name">${esc(nameOf(r.key))}</td>${s1Cells(r)}</tr>`).join("")}</tbody>
      </table>
      <p class="note">盟主・R4の総合点は参考値です（区分には影響しません）。</p></div>` : ""}
    <h2>R3〜R1 総合点ランキング</h2>
    <div class="toolbar"><input id="q" type="search" placeholder="名前で検索" value="${esc(state.query)}"></div>
    <div class="card">
      <table class="s1">
        <thead><tr>
          <th>順位</th><th>名前</th><th>区分</th><th class="num">総合点</th>
          <th class="num">個人戦力</th><th class="num">同盟対決累計</th>
        </tr></thead>
        <tbody>${others.map((r, i) => !matches(r, q) ? "" : `<tr class="link${!q && cuts.has(i) ? " cut" : ""}" data-key="${esc(r.key)}">
          <td class="rank${r.place <= 3 ? " top" : ""}">${r.place}</td>
          <td class="name">${esc(nameOf(r.key))}</td>
          <td>${badge(r.tier)}</td>${s1Cells(r)}
        </tr>`).join("")}</tbody>
      </table>
      ${shown.length === 0 ? `<p class="muted">該当するメンバーがいません。</p>` : ""}
    </div>
    <p class="note">個人戦力・同盟対決の順位は同盟全体（${S.n}人）での順位で、同じ値の人は同じ順位です。途中加入・途中離脱による補正はありません。</p>
    ${ties.length ? `<p class="warn">区分の境目（${ties.map((b) => `${b}番目と${b + 1}番目`).join("、")}）が同点です。表では個人戦力の順位が高い人を上にしています。</p>` : ""}`;

  bindTable();
  bindSearch(rerender);
  const update = () => { s1Save(); const y = window.scrollY; rerender(); window.scrollTo(0, y); };
  app.querySelectorAll("[data-unsel]").forEach((b) => {
    b.onclick = () => { const k = b.dataset.unsel; sel.r5 = sel.r5.filter((x) => x !== k); sel.r4 = sel.r4.filter((x) => x !== k); update(); };
  });
  app.querySelectorAll("[data-add]").forEach((input) => {
    input.onchange = () => {
      const v = input.value.trim().toLowerCase();
      const hit = S.rows.find((r) => nameOf(r.key).toLowerCase() === v && !taken.has(r.key));
      if (!hit) return;
      (input.dataset.add === "R5" ? sel.r5 : sel.r4).push(hit.key);
      update();
    };
  });
  const reset = document.getElementById("s1-reset");
  if (reset) reset.onclick = () => { sel.r5 = [...S.r5]; sel.r4 = [...S.r4]; update(); };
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

  app.innerHTML = `
    <a class="back" href="javascript:history.back()">← 戻る</a>
    <h2>${esc(nameOf(key))}</h2>
    ${DATA.members[key]?.left ? `<p class="note">このメンバーは脱退済みです。過去の記録だけを表示しています。</p>` : DATA.power.length && !inLatest ? `<p class="note">最新（${DATA.power.at(-1).date}）の個人戦力データにはいません。</p>` : ""}
    <div class="tiles">
      ${Object.entries(KINDS).map(([k, { label }]) => `
        <div class="tile"><div class="label">${label}</div><div class="value">${cur[k] ? fmtM(cur[k].r.power) : "-"}</div><div class="sub">${cur[k] ? `${cur[k].r.rank}位（${cur[k].date}）` : ""}</div></div>`).join("")}
      <div class="tile"><div class="label">HQレベル</div><div class="value">${hq ?? "-"}</div></div>
      <div class="tile"><div class="label">直近の同盟対決</div><div class="value">${curVs ? curVs.r.rank + "位" : "-"}</div><div class="sub">${curVs ? fmtInt(curVs.r.points) + " pt" : ""}</div></div>
    </div>
    ${Object.entries(KINDS).map(([k, { label }]) => `
      <h2>${label}の推移（M）</h2>
      <div class="card"><div class="chart-box"><canvas id="m-${k}"></canvas></div>
        ${DATA[k].length < 2 ? `<p class="note">2週分以上たまると推移が見られます。</p>` : ""}</div>`).join("")}
    <h2>順位の推移</h2>
    <div class="card"><div class="chart-box"><canvas id="m-rank"></canvas></div></div>
    <h2>同盟対決ポイントの推移（M）</h2>
    <div class="card"><div class="chart-box"><canvas id="m-vs"></canvas></div></div>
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
    drawChart(`m-${k}`, "line", labelsOf(k), [{ label: KINDS[k].label, data: hist[k].map((x) => x.r?.power ?? null) }], { unit: "M" });
  }
  // 順位は個人戦力・競技場戦力を同じ軸（順位）で重ねる
  drawChart("m-rank", "line", dates.map(md), Object.entries(KINDS).map(([k, { label }]) => ({ label: `${label}の順位`, data: dates.map((d) => at(k, d)?.rank ?? null) })), { reverse: true, unit: "位", integer: true });
  drawChart("m-vs", "bar", vh.map((x) => `${md(x.v.start)}週`), [{ label: "VS", data: vh.map((x) => (x.r ? Math.round(x.r.points / 1e5) / 10 : null)) }], { unit: "M" });
}

// ---------- 共通の操作 ----------
function bindTable() {
  app.querySelectorAll("tr.link").forEach((tr) => { tr.onclick = () => { location.hash = memberLink(tr.dataset.key); }; });
}
function bindSearch(rerender) {
  document.getElementById("q").oninput = (e) => {
    state.query = e.target.value;
    const y = window.scrollY;
    rerender();
    window.scrollTo(0, y);
    const n = document.getElementById("q");
    n.focus();
    n.setSelectionRange(n.value.length, n.value.length);
  };
}

// ---------- ルーティング ----------
function route() {
  clearCharts();
  const [, page = "power", arg] = location.hash.split("/");
  const tab = page === "member" ? null : page;
  document.querySelectorAll(".tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === tab));
  if (page !== "member") window.scrollTo(0, 0);
  if (page === "member") renderMember(decodeURIComponent(arg ?? ""));
  else if (page === "vs") renderVs();
  else if (page === "alliance") renderAlliance();
  else if (page === "season1") renderSeason1();
  else if (KINDS[page]) renderPowerKind(page);
  else renderPowerKind("power");
}

let lastTab = null;
window.addEventListener("hashchange", () => {
  const page = location.hash.split("/")[1];
  if (page !== lastTab && page !== "member") state.query = "";
  if (page !== "member") lastTab = page;
  route();
});

fetch("data.json", { cache: "no-cache" })
  .then((r) => r.json())
  .then((d) => {
    DATA = d;
    DATA.arena ??= [];
    state.hl = {};
    document.getElementById("updated").textContent = `データ更新: ${new Date(d.generatedAt).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })} JST`;
    lastTab = location.hash.split("/")[1] || "power";
    route();
  })
  .catch(() => { app.innerHTML = `<p class="muted">データを読み込めませんでした。</p>`; });
