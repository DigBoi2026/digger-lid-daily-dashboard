/* =========================================================================
   DiggerLid — Forecast page: where the year is heading from today.

   Rebuilt on every load from the newest finished day (lib/forecast_live.js,
   the spend-led model in forecast_simple.js). The Plan page is the fixed
   snapshot the profit targets were set from; this page is the moving one, and
   says how far the two have drifted apart.

   One control: the ad spend assumption. "Current pace" carries today's share
   of the plan's spend through the year; "Plan spend" returns to the plan's
   rate tomorrow. Each button shows the full-year profit it leads to, so the
   choice is informed before it is made.
   ========================================================================= */
const C = DLcore, L = DLforecastLive;
const PLAN = window.DL_PLAN || null;
let DATA = window.DL_DATA || null;
const PRIOR = window.DL_PRIOR || null;
const API_URL = '/api/data';
const S = { mode: 'pace', view: 'revenue', live: 'snap' };
let chart = null, BAND = null;

const money = (n, c = true) => C.money(n, c);
const esc = s => C.esc(s);
const nice = d => (C.isoToNice ? C.isoToNice(d) : d);
const pctOf = (a, b) => (b ? (a / b - 1) * 100 : null);
const signed = v => (v == null || isNaN(v) ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(0) + '%');
const range = (t, k) => `${money(t.pessimistic[k])} – ${money(t.optimistic[k])}`;

/* Last year and this year in one list; a date in both takes this year's row. */
function rows() {
  const map = new Map();
  [...((PRIOR && PRIOR.daily) || []), ...((DATA && DATA.daily) || [])].forEach(d => d && d.date && map.set(d.date, d));
  return [...map.values()];
}
/* Both spend assumptions, always: the page shows one and labels the other. The
   backtest band is the same for both, so it is measured once and passed back. */
function buildBoth() {
  const r = rows();
  const pace = L.build(r, { plan: PLAN, mode: 'pace', band: BAND });
  if (!pace) return null;
  BAND = BAND || (pace.band && pace.band.p95 != null ? pace.band : null);
  const plan = L.build(r, { plan: PLAN, mode: 'plan', band: BAND || pace.band });
  /* The accuracy figures come with the backtest, which only the first build runs. */
  if (!ACC && pace.assumptions.accuracy) ACC = pace.assumptions.accuracy;
  return { pace, plan };
}
let ACC = null;

function kpiTile(lbl, val, sub, foot, cls) {
  return `<div class="kpi ${cls || ''}"><div class="k-head"><div class="k-lbl">${lbl}</div></div>` +
         `<div class="k-val">${val}</div><div class="k-sub">${sub}</div><div class="k-foot">${foot || ''}</div></div>`;
}

function renderHeader(both) {
  const f = both[S.mode], sp = f.spend;
  document.getElementById('asOfLbl').textContent = 'From ' + nice(f.from);
  document.getElementById('throughVal').textContent = nice(f.from);
  const pend = ((DATA && DATA.daily) || []).filter(d => d.date > f.from && d.pending).length;
  document.getElementById('throughPend').textContent = pend ? `${pend} later day${pend > 1 ? 's' : ''} waiting on ad spend` : 'newest finished day';
  const fyp = b => money(b.year.total.realistic.profit);
  document.getElementById('paceLbl').textContent = `${money(sp.perDayNow, false)}/day${sp.paceRatio != null ? ' · ' + (sp.paceRatio * 100).toFixed(0) + '% of plan' : ''} → FY ${fyp(both.pace)}`;
  document.getElementById('planLbl').textContent = `${sp.planPerDayNow != null ? money(sp.planPerDayNow, false) + '/day' : 'plan rate'} → FY ${fyp(both.plan)}`;
  document.querySelectorAll('#spendSeg button').forEach(b => b.classList.toggle('active', b.dataset.mode === S.mode));
  document.querySelectorAll('#viewSeg button').forEach(b => b.classList.toggle('active', b.dataset.view === S.view));
}

function renderKpis(f) {
  const m = f.months.find(x => x.status === 'in progress') || f.months.find(x => x.status === 'forecast') || f.months[f.months.length - 1];
  const t = f.targets.find(x => x.status === 'in progress') || f.targets.find(x => x.status === 'not started') || null;
  const y = f.year, r = m.total.realistic;
  const label = `${m.name} ${m.status === 'actual' ? 'actual' : 'forecast'}`;
  const vsPlan = m.plan ? pctOf(r.revenue, m.plan.revenue) : null;
  const tiles = [
    kpiTile(`${m.name} sales`, money(r.revenue),
      m.actual && m.forecast ? `<b>${money(m.actual.revenue)}</b> booked + <b>${money(m.forecast.cases.realistic.revenue)}</b> to come` : esc(label),
      `<span class="k-per">${m.plan ? 'plan ' + money(m.plan.revenue) + ' (' + signed(vsPlan) + ') · ' : ''}last year ${money(m.lastYear.revenue)}</span>`,
      vsPlan != null && vsPlan < -10 ? 'warnk' : 'accent'),
    kpiTile(`${m.name} profit`, money(r.profit), `range <b>${range(m.total, 'profit')}</b>`,
      `<span class="k-per">${m.plan ? 'plan ' + money(m.plan.profit) + ' · ' : ''}ad spend ${money(m.spend)}</span>`, r.profit < 0 ? 'badk' : ''),
  ];
  if (t) {
    const proj = t.projected.realistic.profit;
    const cls = t.outlook === 'on track' || t.outlook === 'above stretch' ? 'goodk' : t.outlook === 'within reach' ? 'warnk' : 'badk';
    tiles.push(kpiTile(`${t.q} profit target · by ${nice(t.end)}`, money(proj),
      `target <b>${money(t.profit)}</b> · booked <b>${money(t.actual.profit)}</b>`,
      `<span class="k-per">${esc(t.outlook)} · needs ${money(t.needPerDay, false)}/day, forecast ${money(t.expectPerDay, false)}/day</span>`, cls));
  }
  tiles.push(
    kpiTile('FY27 sales · ex GST', money(y.total.realistic.revExGst), `range <b>${range(y.total, 'revExGst')}</b>`,
      `<span class="k-per">${y.plan ? 'plan ' + money(y.plan.revExGst) + ' (' + signed(pctOf(y.total.realistic.revExGst, y.plan.revExGst)) + ')' : ''}${y.lastYear ? ' · FY26 ' + money(y.lastYear.revExGst) : ''}</span>`),
    kpiTile('FY27 profit', money(y.total.realistic.profit), `range <b>${range(y.total, 'profit')}</b>`,
      `<span class="k-per">${y.plan ? 'plan ' + money(y.plan.profit) : ''}${y.lastYear ? ' · FY26 ' + money(y.lastYear.profit) : ''}</span>`,
      y.plan && y.total.realistic.profit < y.plan.profit * 0.9 ? 'warnk' : ''));
  const el = document.getElementById('kpis');
  el.style.gridTemplateColumns = `repeat(${tiles.length},1fr)`;
  el.innerHTML = tiles.join('');
}

/* One bar per month: booked in solid yellow, the forecast in outline, a
   whisker for the range, last year as a line and the plan as a marker where
   the plan has a monthly figure. */
function renderChart(f) {
  const k = S.view, ms = f.months;
  const labels = ms.map(m => m.name);
  const booked = ms.map(m => (m.actual ? m.actual[k] : 0));
  const toCome = ms.map(m => (m.forecast ? m.forecast.cases.realistic[k] : 0));
  const total = ms.map(m => m.total.realistic[k]);
  const isFc = ms.map(m => m.status !== 'actual');
  const Y = '#f5eb19', YS = 'rgba(245,235,25,.22)', GREY = '#9a9193', BLUE = '#5ec8ff';
  const whisker = { id: 'whisker', afterDatasetsDraw(ch) {
    const { ctx, scales: { x, y } } = ch; ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1.2;
    ms.forEach((m, i) => { if (m.status === 'actual') return;
      const px = x.getPixelForValue(i), a = y.getPixelForValue(m.total.pessimistic[k]), b = y.getPixelForValue(m.total.optimistic[k]), w = Math.max(3, x.getPixelForValue(1) - x.getPixelForValue(0)) * 0.12;
      ctx.beginPath(); ctx.moveTo(px, a); ctx.lineTo(px, b); ctx.moveTo(px - w, a); ctx.lineTo(px + w, a); ctx.moveTo(px - w, b); ctx.lineTo(px + w, b); ctx.stroke(); });
    ctx.restore(); } };
  /* Sales stack booked + to come. Profit cannot stack (a booked gain and a
     forecast loss in one month would draw as two bars), so it is one bar. */
  const bars = k === 'revenue'
    ? [{ type: 'bar', label: 'Booked', data: booked, backgroundColor: Y, stack: 's', order: 3 },
       { type: 'bar', label: 'Forecast', data: toCome, backgroundColor: YS, borderColor: Y, borderWidth: 1, stack: 's', order: 3 }]
    : [{ type: 'bar', label: 'Profit (outline = forecast)', data: total, backgroundColor: isFc.map(v => (v ? YS : Y)), borderColor: Y, borderWidth: isFc.map(v => (v ? 1 : 0)), order: 3 }];
  const data = { labels, datasets: bars.concat([
    { type: 'line', label: 'Last year', data: ms.map(m => m.lastYear[k]), borderColor: GREY, borderWidth: 1.6, borderDash: [5, 4], pointRadius: 0, tension: .25, order: 2, stack: 'ly' },
    { type: 'line', label: 'Plan', data: ms.map(m => (m.plan ? m.plan[k] : null)), showLine: false, pointStyle: 'rectRot', pointRadius: 5, pointBackgroundColor: BLUE, pointBorderColor: BLUE, borderColor: BLUE, order: 1, stack: 'plan' },
  ]) };
  if (chart) chart.destroy();
  chart = new Chart(document.getElementById('flChart'), { data, plugins: [whisker],
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: 350 }, interaction: { mode: 'index', intersect: false },
      scales: { x: { stacked: true, grid: { display: false }, ticks: { color: '#c9c1c2', font: { size: 10 } } },
                y: { stacked: k === 'revenue', suggestedMax: Math.max(...ms.map(m => m.total.optimistic[k]), ...ms.map(m => m.lastYear[k])) * 1.04, suggestedMin: Math.min(0, ...ms.map(m => m.total.pessimistic[k])) * 1.04, grid: { color: 'rgba(255,255,255,.06)' }, ticks: { color: '#9a9193', font: { size: 10 }, callback: v => money(v) } } },
      plugins: { legend: { position: 'bottom', labels: { color: '#c9c1c2', boxWidth: 10, boxHeight: 8, font: { size: 10 }, padding: 8 } },
        tooltip: { callbacks: { label: i => `${i.dataset.label}: ${i.raw == null ? '—' : money(i.raw)}`,
          afterBody: items => { const m = ms[items[0].dataIndex]; return m.status === 'actual' ? '' : `Range: ${range(m.total, k)}`; } } } } } });
  document.getElementById('chartNote').textContent =
    `${k === 'revenue' ? 'Sales incl GST' : 'Profit'} · solid = booked, outline = forecast, whisker = pessimistic to optimistic · ◆ plan (31 Oct) where it has a monthly figure`;
}

function renderMonths(f) {
  const body = f.months.map(m => {
    const r = m.total.realistic, done = m.status === 'actual';
    const tag = done ? 'actual' : m.status === 'in progress' ? `${m.daysDone} of ${m.days} days` : 'forecast';
    const sub = k => (done ? '' : `<span class="pl-p">${range(m.total, k)}</span>`);
    const vs = m.plan ? `${signed(pctOf(r.revenue, m.plan.revenue))}<span class="pl-p">plan ${money(m.plan.revenue)}</span>` : '<span class="pl-p">—</span>';
    return `<tr class="${done ? 'done' : ''}"><td class="nm">${m.name} <i>${tag}</i></td><td class="dim">${money(m.spend)}</td>` +
      `<td class="${done ? '' : 'hi'}">${money(r.revenue)}${sub('revenue')}</td><td class="${r.profit < 0 ? 'bad' : done ? '' : 'hi'}">${money(r.profit)}${sub('profit')}</td>` +
      `<td class="dim">${vs}</td><td class="dim">${money(m.lastYear.revenue)}</td></tr>`;
  }).join('');
  const y = f.year.total, spend = f.months.reduce((a, m) => a + m.spend, 0), ly = f.months.reduce((a, m) => a + m.lastYear.revenue, 0);
  const tot = `<tr class="tot"><td class="nm">FY27</td><td class="dim">${money(spend)}</td><td class="hi">${money(y.realistic.revenue)}<span class="pl-p">${range(y, 'revenue')}</span></td>` +
    `<td class="hi">${money(y.realistic.profit)}<span class="pl-p">${range(y, 'profit')}</span></td><td class="dim"></td><td class="dim">${money(ly)}</td></tr>`;
  document.getElementById('months').innerHTML =
    `<table class="pl-table pl-q fl-table"><thead><tr><th></th><th>Ads</th><th>Sales</th><th>Profit</th><th>vs plan</th><th>LY sales</th></tr></thead><tbody>${body}${tot}</tbody></table>`;
}

function renderSide(f) {
  const a = f.assumptions, sp = f.spend;
  const cell = v => (v ? `${money(v.revExGst)}<span class="pl-p">${money(v.profit)}</span>` : '—');
  const qLabel = { Q1: 'Q1 Jul–Sep', Q2: 'Q2 Oct–Dec', Q3: 'Q3 Jan–Mar', Q4: 'Q4 Apr–Jun' };
  const qRows = f.quarters.map(q => `<tr><td class="nm">${qLabel[q.q]}${q.status === 'actual' ? ' <i>actual</i>' : ''}</td>` +
    `<td class="${q.status === 'actual' ? '' : 'hi'}">${cell(q.total.realistic)}</td><td class="dim">${cell(q.plan)}</td><td class="dim">${cell(q.lastYear)}</td></tr>`).join('');
  const fy = `<tr class="tot"><td class="nm">FY27</td><td class="hi">${cell(f.year.total.realistic)}</td><td class="dim">${cell(f.year.plan)}</td><td class="dim">${cell(f.year.lastYear)}</td></tr>`;

  const tLabel = { Q2: 'Q2 to 31 Dec', Q3: 'Q3 to 31 Mar', Q4: 'Q4 to 30 Jun' };
  const oCls = o => (o === 'on track' || o === 'above stretch' ? 'hi' : o === 'within reach' ? 'dim' : 'bad');
  const tRows = f.targets.map(t => {
    const judged = t.status !== 'in progress' && t.status !== 'not started';
    return `<tr><td class="nm">${esc(tLabel[t.q] || t.q)}</td><td>${money(t.profit)}</td>` +
      `<td>${money(judged ? t.actual.profit : t.projected.realistic.profit)}${judged ? '' : `<span class="pl-p">${range(t.projected, 'profit')}</span>`}</td>` +
      `<td class="${judged ? (t.status === 'met' || t.status === 'beat stretch' ? 'hi' : 'bad') : oCls(t.outlook)}">${esc(judged ? t.status : t.outlook)}</td></tr>`;
  }).join('');
  const now = f.targets.find(t => t.status === 'in progress');
  const acc = ACC;
  document.getElementById('side').innerHTML =
    `<table class="pl-table pl-q"><thead><tr><th>Sales / profit</th><th>Forecast</th><th>Plan</th><th>FY26</th></tr></thead><tbody>${qRows}${fy}</tbody></table>` +
    (tRows ? `<div class="pl-sub">Profit targets · where each is heading</div>` +
      `<table class="pl-table pl-q pl-t"><thead><tr><th></th><th>Target</th><th>Heading for</th><th></th></tr></thead><tbody>${tRows}</tbody></table>` : '') +
    (now ? `<div class="pl-note"><b>${esc(tLabel[now.q])}:</b> ${money(now.actual.profit)} booked, ${money(now.gap)} to find in ${now.daysLeft} days — ` +
      `<b>${money(now.needPerDay, false)} a day</b> against the <b>${money(now.expectPerDay, false)} a day</b> this forecast expects. ` +
      `Sales are heading for ${money(now.projected.realistic.revExGst)} against a ${money(now.salesFloor)} floor.</div>` : '') +
    `<div class="pl-sub">What this forecast assumes</div><ul class="pl-watch">` +
    (a.growth != null ? `<li><b>Growth:</b> the last 28 days ran ${signed((a.growth - 1) * 100)} on the same days last year, and that holds.</li>` : '') +
    `<li><b>Ad spend:</b> ${S.mode === 'pace'
        ? `stays at today's ${money(sp.perDayNow, false)} a day${sp.paceRatio != null ? `, ${(sp.paceRatio * 100).toFixed(0)}% of the plan's rate, for every month left` : ''}.`
        : `returns to the plan's rate tomorrow${sp.planPerDayNow != null ? ` (${money(sp.planPerDayNow, false)} a day this month; today it is ${money(sp.perDayNow, false)})` : ''}.`}</li>` +
    (a.contribution != null ? `<li><b>Profit</b> = sales × ${(a.contribution * 100).toFixed(1)}% contribution − ad spend − ${money(a.fixedPerDay, false)} a day fixed.</li>` : '') +
    (acc ? `<li><b>How wrong it runs:</b> ${(acc.mape * 100).toFixed(1)}% at 30 days across ${acc.n} past forecasts, ${(Math.abs(acc.bias) * 100).toFixed(1)}% ${acc.bias < 0 ? 'low' : 'high'} on average; ` +
      `in the weeks after a sale it has run 11–17% low.</li>` : '') +
    `</ul>`;
}

function render() {
  if (!DATA || !(DATA.daily || []).length) { document.getElementById('errBox').classList.add('show'); return; }
  const both = buildBoth();
  if (!both) { document.getElementById('errBox').classList.add('show'); return; }
  const f = both[S.mode];
  renderHeader(both); renderKpis(f); renderChart(f); renderMonths(f); renderSide(f);
  document.getElementById('footSource').textContent =
    `Spend-led model (forecast_simple.js) on the book to ${nice(f.from)}${PLAN ? ` · plan and targets from the ${nice(PLAN.asOf)} snapshot` : ''}`;
}

function setLive(mode) {
  S.live = mode;
  const dot = document.getElementById('liveDot'), txt = document.getElementById('liveText');
  if (!dot || !txt) return;
  dot.className = 'dot ' + (mode === 'live' ? 'live' : mode === 'loading' ? 'loading' : 'snap');
  txt.textContent = mode === 'live' ? 'Live' : mode === 'loading' ? 'Syncing…' : 'Snapshot';
}
/* Merge, never replace: /api/data carries the recent months only, and the
   forecast leans on the same days a year back. */
async function tryLiveRefresh() {
  setLive('loading');
  try {
    const r = await fetch(API_URL);
    if (!r.ok) throw new Error('http-' + r.status);
    const j = await r.json();
    if (!(j.daily || []).length) throw new Error('api-no-rows');
    const map = new Map(DATA.daily.map(d => [d.date, d]));
    j.daily.forEach(d => map.set(d.date, d));
    DATA.daily = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    if (j.meta && j.meta.latestDataDate) DATA.meta.latestDataDate = j.meta.latestDataDate;
    BAND = null; ACC = null;
    setLive('live'); C.stampSnapshotAge(null); render();
  } catch (e) { setLive('snap'); }
}

(function init() {
  if (!DATA) { document.getElementById('errBox').classList.add('show'); return; }
  document.querySelectorAll('#spendSeg button').forEach(b => { b.onclick = () => { S.mode = b.dataset.mode; render(); }; });
  document.querySelectorAll('#viewSeg button').forEach(b => { b.onclick = () => { S.view = b.dataset.view; render(); }; });
  render(); setLive('snap');
  if (DATA.meta && C.stampSnapshotAge) C.stampSnapshotAge(DATA.meta);
  tryLiveRefresh();
})();
