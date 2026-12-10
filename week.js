/* =========================================================================
   DiggerLid — Week page: the weekly report, on one screen.

   Monday to Sunday, finished days only. Six numbers against the week before,
   the same week last year and the plan; the quarter's profit target; what
   moved in ads, on the site and in the product mix; and up to three flags.
   Step back through weeks with the arrows. The numbers are computed in
   lib/week.js (pure, unit-tested); this file only draws them.

   Sources: the sheet P&L (data.js, live from /api/data), last year
   (prior_year.js), site signals (pulse_data.js), Meta (live /api/meta when
   connected, else the dated pull in meta_snapshot.js), products (live
   /api/shopify), and the plan snapshot (plan_data.js) for the plan and the
   targets. Where the quarter is heading is today's forecast — the same one
   the Forecast page shows.
   ========================================================================= */
const C = DLcore, W = DLweek, L = DLforecastLive;
const PLAN = window.DL_PLAN || null, PULSE = window.DL_PULSE || null, PRIOR = window.DL_PRIOR || null;
let DATA = window.DL_DATA || null;
let META = window.DLmeta && window.DL_META_SNAPSHOT ? DLmeta.fromSnapshot(window.DL_META_SNAPSHOT) : null;
let GRID = null, FC = null, WEEKS = [], chart = null;
const S = { monday: null };

const money = (n, c = true) => C.money(n, c);
const esc = s => C.esc(s);
const nice = d => C.isoToNice(d);
const num = n => (n == null || isNaN(n) ? '—' : C.numf(Math.round(n)));
const pc = (n, d = 1) => (n == null || isNaN(n) ? '—' : n.toFixed(d) + '%');
/* dir: 'high' = up is good, 'low' = down is good, 'neutral' = no judgement. */
function chip(v, dir) {
  if (v == null || isNaN(v)) return '<span class="delta flat">—</span>';
  const flat = Math.abs(v) < 0.5, good = dir === 'neutral' ? null : dir === 'low' ? v < 0 : v > 0;
  return `<span class="delta ${flat || good == null ? 'flat' : good ? 'up' : 'down'}">${flat ? '—' : v > 0 ? '▲' : '▼'} ${Math.abs(v).toFixed(0)}%</span>`;
}
const change = (a, b) => (a == null || b == null || !b ? null : (a - b) / Math.abs(b) * 100);

function rows() {
  const map = new Map();
  [...((PRIOR && PRIOR.daily) || []), ...((DATA && DATA.daily) || [])].forEach(d => d && d.date && map.set(d.date, d));
  return [...map.values()];
}
function report() {
  const r = rows();
  if (!FC) FC = L.build(r, { plan: PLAN, mode: 'pace' });
  return W.report(r, S.monday, { plan: PLAN, pulse: PULSE, metaRows: META && META.rows, grid: GRID, forecast: FC, planSpendPerDay: L.planPerDay(PLAN) });
}

function renderHeader(r) {
  const w = r.week, i = WEEKS.indexOf(S.monday);
  document.getElementById('wkLbl').textContent = C.fmtRange(w.start, w.end).toUpperCase();
  document.getElementById('wkSub').textContent = w.complete ? 'Mon–Sun · complete' : `${w.days} of 7 days · to ${nice(w.through)}`;
  document.getElementById('prevWk').disabled = i <= 0;
  document.getElementById('nextWk').disabled = i < 0 || i >= WEEKS.length - 1;
  document.getElementById('latestWk').classList.toggle('show', S.monday !== latest());
  const last = FC ? FC.from : w.through;
  document.getElementById('throughVal').textContent = nice(last);
  document.getElementById('throughPend').textContent = w.pendingDays.length ? `${w.pendingDays.map(nice).join(', ')} waiting on ad spend` : 'newest finished day';
}

function renderKpis(r) {
  const c = r.cur, d = r.delta, be = c.breakeven;
  const foot = (k, dir) => `${chip(d.prev[k], dir)}<span class="k-per">prior wk</span>${chip(d.lastYear[k], dir)}<span class="k-per">LY</span>`;
  const tile = (lbl, val, sub, ft, cls) => `<div class="kpi ${cls || ''}"><div class="k-head"><div class="k-lbl">${lbl}</div></div><div class="k-val">${val}</div><div class="k-sub">${sub}</div><div class="k-foot">${ft}</div></div>`;
  const share = r.planSpend ? c.adSpend / r.planSpend * 100 : null;
  document.getElementById('kpis').innerHTML = [
    tile('Sales', money(c.revenue), r.plan ? `plan <b>${money(r.plan.realistic)}</b> · ${d.plan >= 0 ? '+' : '−'}${Math.abs(d.plan).toFixed(0)}%` : 'incl GST · no plan figure for this week', foot('revenue', 'high'), 'accent'),
    tile('Profit', money(c.profit), `<b>${pc(c.revenue ? c.profit / c.revenue * 100 : null, 0)}</b> of sales`, foot('profit', 'high'), c.profit < 0 ? 'badk' : ''),
    tile('Ad spend', money(c.adSpend), share != null ? `plan <b>${money(r.planSpend)}</b> · ${share.toFixed(0)}% of it` : `<b>${pc(c.adPct)}</b> of sales`, foot('adSpend', 'neutral')),
    tile('Sales per ad dollar', c.perAd == null ? '—' : '$' + c.perAd.toFixed(2), be ? `break-even <b>$${(100 / be.full).toFixed(2)}</b> · ${esc(be.signal.toLowerCase())}` : 'no break-even this week', foot('perAd', 'high'),
      be ? (be.zone === 'g' ? 'goodk' : be.zone === 'a' ? 'warnk' : 'badk') : ''),
    tile('Orders', num(c.orders), `AOV <b>${money(c.aov, false)}</b> · <b>${pc(c.cvr, 2)}</b> of sessions`, foot('orders', 'high')),
    tile('Cost per new customer', money(c.ncpa, false), `<b>${num(c.newOrders)}</b> new · ${pc(c.newPct, 0)} of orders`, foot('ncpa', 'low')),
  ].join('');
  document.getElementById('kpis').style.gridTemplateColumns = 'repeat(6,1fr)';
}

function renderChart(r) {
  const Y = '#f5eb19', GREY = '#9a9193', BLUE = '#5ec8ff';
  const ds = [
    { type: 'bar', label: 'This week', data: r.days.map(x => x.revenue), backgroundColor: Y, order: 3 },
    { type: 'line', label: 'Week before', data: r.days.map(x => x.prev), borderColor: GREY, borderWidth: 1.6, borderDash: [5, 4], pointRadius: 0, tension: .25, order: 2 },
  ];
  if (r.days.some(x => x.plan != null)) ds.push({ type: 'line', label: 'Plan', data: r.days.map(x => x.plan), showLine: false, pointStyle: 'rectRot', pointRadius: 5, pointBackgroundColor: BLUE, pointBorderColor: BLUE, borderColor: BLUE, order: 1 });
  if (chart) chart.destroy();
  chart = new Chart(document.getElementById('wkChart'), { data: { labels: r.days.map(x => `${x.dow} ${+x.date.slice(8)}`), datasets: ds },
    options: { responsive: true, maintainAspectRatio: false, animation: { duration: 300 }, interaction: { mode: 'index', intersect: false },
      scales: { x: { grid: { display: false }, ticks: { color: '#c9c1c2', font: { size: 10 } } },
                y: { beginAtZero: true, grid: { color: 'rgba(255,255,255,.06)' }, ticks: { color: GREY, font: { size: 10 }, callback: v => money(v) } } },
      plugins: { legend: { position: 'bottom', labels: { color: '#c9c1c2', boxWidth: 10, boxHeight: 8, font: { size: 10 }, padding: 8 } },
        tooltip: { callbacks: { label: i => `${i.dataset.label}: ${i.raw == null ? '—' : money(i.raw)}`,
          afterBody: items => { const x = r.days[items[0].dataIndex]; return x.finished ? `Profit ${money(x.profit)} · ads ${money(x.adSpend)}` : 'not finished yet'; } } } } } });
  const best = r.days.filter(x => x.finished).sort((a, b) => b.revenue - a.revenue)[0];
  document.getElementById('dayNote').textContent = best ? `sales incl GST · best day ${best.dow} ${money(best.revenue)}` : 'sales incl GST';
}

function renderTarget(r) {
  const t = r.target, el = document.getElementById('target');
  if (!t) { el.innerHTML = '<div class="pl-note">No profit target covers this week.</div>'; return; }
  const max = Math.max(t.stretch, t.actual, 1), w = v => Math.max(0, Math.min(100, v / max * 100)).toFixed(1);
  const sw = Math.max(0, Math.min(100, t.sales / t.salesFloor * 100)).toFixed(1);
  const oCls = t.outlook === 'on track' || t.outlook === 'above stretch' ? 'good' : t.outlook === 'within reach' ? 'warn' : 'bad';
  const row = (k, v, cls) => `<div class="wk-row"><span>${k}</span><b class="${cls || ''}">${v}</b></div>`;
  document.getElementById('tgNote').textContent = `${t.q} · by ${nice(t.end)} · as at ${nice(r.week.through)}`;
  el.innerHTML =
    `<div class="wk-big"><b>${money(t.actual)}</b> of ${money(t.profit)} <span>${(t.actual / t.profit * 100).toFixed(0)}% · ${t.daysLeft} days left</span></div>` +
    `<div class="wk-bar"><i style="width:${w(t.actual)}%"></i><u style="left:${w(t.profit)}%" title="target"></u></div>` +
    `<div class="wk-cap"><span>profit booked</span><span>target ${money(t.profit)} · stretch ${money(t.stretch)}</span></div>` +
    `<div class="wk-bar thin"><i style="width:${sw}%"></i></div>` +
    `<div class="wk-cap"><span>sales ${money(t.sales)} ex GST</span><span>floor ${money(t.salesFloor)}</span></div>` +
    row('Needs, each week from here', t.needPerWeek == null ? '—' : t.gap <= 0 ? 'target met' : money(t.needPerWeek)) +
    row(`This week made${r.week.complete ? '' : ' so far'}`, money(t.weekProfit), t.needPerWeek != null && r.week.complete ? (t.weekProfit >= t.needPerWeek ? 'good' : 'bad') : '') +
    (t.recentPerWeek != null ? row(`Last ${t.recentWeeks} full weeks averaged`, money(t.recentPerWeek)) : '') +
    (t.projected != null ? row(`Heading for · forecast from ${nice(t.asAt)}`, `${money(t.projected)} <small>${money(t.low)} – ${money(t.high)}</small>`, oCls) +
      `<div class="wk-out ${oCls}">${esc(t.outlook)}</div>` : '');
}

function renderFlags(r) {
  document.getElementById('flags').innerHTML = r.flags.length
    ? r.flags.map(f => `<div class="wk-flag ${f.level}"><i></i><div><b>${esc(f.title)}</b><p>${esc(f.detail)}</p></div></div>`).join('')
    : '<div class="wk-flag"><i></i><div><b>Nothing flagged</b><p>No rule fired for this week.</p></div></div>';
}

const tbl = (head, body, cls) => `<table class="pl-table ${cls || ''}"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;

function renderAds(r) {
  const c = r.cur, p = r.prev || {}, be = c.breakeven;
  const chans = [['Meta', 'meta'], ['Google', 'google'], ['TikTok', 'tiktok']].filter(([, k]) => (c[k] || 0) > 0 || (p[k] || 0) > 0);
  const body = chans.map(([n, k]) => `<tr><td class="nm">${n}</td><td>${money(c[k])}</td><td class="dim">${money(p[k])}</td><td>${chip(change(c[k], p[k]), 'neutral')}</td></tr>`).join('') +
    `<tr class="tot"><td class="nm">All ads</td><td>${money(c.adSpend)}</td><td class="dim">${money(p.adSpend)}</td><td>${chip(r.delta.prev.adSpend, 'neutral')}</td></tr>`;
  const m = r.meta, mp = r.metaPrev;
  const zone = be ? `<div class="pl-note">Ads were <b>${pc(be.mer)}</b> of sales. Break-even is <b>${pc(be.full)}</b> after fixed costs (${pc(be.contrib)} before them): ` +
    `<b class="${be.zone === 'g' ? 'good' : be.zone === 'a' ? 'warn' : 'bad'}">${esc(be.signal.toLowerCase())}</b>.</div>` : '';
  const metaTxt = m ? `<div class="pl-sub">Meta's own count${m.complete ? '' : ` · ${m.days} of ${r.week.days} days in the pull`}</div>` +
      tbl(['', 'Spend', 'ROAS', 'CPA'],
        `<tr class="tot"><td class="nm">All Meta</td><td>${money(m.spend)}</td><td>${m.roas == null ? '—' : m.roas.toFixed(2) + '×'}${mp && mp.roas ? ' ' + chip(change(m.roas, mp.roas), 'high') : ''}</td><td>${m.cpa == null ? '—' : money(m.cpa, false)}</td></tr>` +
        m.lines.slice(0, 4).map(l => `<tr><td class="nm">${esc(l.line)}</td><td class="dim">${money(l.spend)}</td><td class="dim">${l.roas == null ? '—' : l.roas.toFixed(2) + '×'}</td><td class="dim">${l.cpa == null ? '—' : money(l.cpa, false)}</td></tr>`).join(''))
    : `<div class="pl-note">Meta's own numbers end ${META ? nice(META.meta.until) : 'before this week'}${META && META.snapshot ? ' (dated pull)' : ''}.</div>`;
  document.getElementById('ads').innerHTML = tbl(['', 'This week', 'Before', ''], body) + zone + metaTxt;
  document.getElementById('adsNote').textContent = `spend by channel · sheet${META ? (META.snapshot ? ' · Meta pull to ' + nice(META.meta.until) : ' · Meta live') : ''}`;
}

function renderSite(r) {
  const s = r.site, p = r.sitePrev, el = document.getElementById('site');
  if (!s) { el.innerHTML = `<div class="pl-note">Site signals start ${PULSE && PULSE.meta ? nice(PULSE.meta.trackedFrom) : 'later'}; nothing for this week.</div>`; return; }
  const line = (lbl, k, fmt, dir) => `<tr><td class="nm">${lbl}</td><td>${fmt(s[k])}</td><td class="dim">${p ? fmt(p[k]) : '—'}</td><td>${chip(p ? change(s[k], p[k]) : null, dir)}</td></tr>`;
  const funnel = line('Sessions', 'sessions', num, 'high') + line('Add to cart', 'atcRate', v => pc(v), 'high') + line('Cart → checkout', 'checkoutRate', v => pc(v), 'high') +
    line('Checkout → order', 'orderRate', v => pc(v), 'high') + line('JS errors / 1k views', 'errorsPer1k', v => (v == null ? '—' : v.toFixed(0)), 'low') +
    line('Rage clicks / 1k views', 'ragePer1k', v => (v == null ? '—' : v.toFixed(0)), 'low');
  const prevCh = new Map(((p && p.channels) || []).map(c => [c.name, c.sessions]));
  const ch = s.channels.slice(0, 5).map(c => `<tr><td class="nm">${esc(c.name)}</td><td>${num(c.sessions)}</td><td class="dim">${pc(s.sessions ? c.sessions / s.sessions * 100 : null, 0)}</td><td>${chip(change(c.sessions, prevCh.get(c.name)), 'high')}</td></tr>`).join('');
  el.innerHTML = tbl(['', 'This week', 'Before', ''], funnel) + `<div class="pl-sub">Where sessions came from</div>` + tbl(['', 'Sessions', 'Share', ''], ch);
}

function renderProducts(r) {
  const el = document.getElementById('products');
  if (!r.products) { el.innerHTML = `<div class="pl-note">${GRID ? 'Shopify\'s live product grid covers the last 45 days; this week is outside it.' : 'Product sales load live from Shopify. Not connected here — the Sales page has the committed history.'}</div>`; return; }
  const body = r.products.map(p => `<tr><td class="nm">${esc(p.title)}</td><td>${money(p.net)}</td><td class="dim">${num(p.units)}</td><td>${chip(p.prev == null ? null : change(p.net, p.prev), 'high')}</td></tr>`).join('');
  el.innerHTML = tbl(['', 'Net sales', 'Units', 'vs before'], body, 'wk-prod');
}

function render() {
  if (!DATA || !(DATA.daily || []).length) { document.getElementById('errBox').classList.add('show'); return; }
  WEEKS = W.weeks(rows(), L.FY.start);
  if (!S.monday || WEEKS.indexOf(S.monday) < 0) S.monday = latest();
  const r = report();
  if (!r) { document.getElementById('errBox').classList.add('show'); return; }
  renderHeader(r); renderKpis(r); renderChart(r); renderTarget(r); renderFlags(r); renderAds(r); renderSite(r); renderProducts(r);
  document.getElementById('footSource').textContent =
    `Sheet P&L to ${nice(FC ? FC.from : r.week.through)} · site signals${PULSE && PULSE.meta ? ' to ' + nice(PULSE.meta.asOf) : ''}${PLAN ? ` · plan and targets from the ${nice(PLAN.asOf)} snapshot` : ''}`;
}
/* The newest complete week, or the week in progress if the book has no
   complete one yet. */
function latest() { return W.latestComplete(rows()) || WEEKS[WEEKS.length - 1] || null; }
function step(n) { const i = WEEKS.indexOf(S.monday) + n; if (i >= 0 && i < WEEKS.length) { S.monday = WEEKS[i]; render(); } }

function setLive(mode) {
  const dot = document.getElementById('liveDot'), txt = document.getElementById('liveText');
  if (!dot || !txt) return;
  dot.className = 'dot ' + (mode === 'live' ? 'live' : mode === 'loading' ? 'loading' : 'snap');
  txt.textContent = mode === 'live' ? 'Live' : mode === 'loading' ? 'Syncing…' : 'Snapshot';
}
/* Three independent top-ups; each failing leaves the committed data in place. */
async function tryLive() {
  setLive('loading');
  const get = async url => { const r = await fetch(url); if (!r.ok) throw new Error('http-' + r.status); return r.json(); };
  const sheet = get('/api/data').then(j => {
    if (!(j.daily || []).length) throw new Error('api-no-rows');
    const map = new Map(DATA.daily.map(d => [d.date, d]));
    j.daily.forEach(d => map.set(d.date, d));
    DATA.daily = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : 1));
    FC = null; return true;
  }).catch(() => false);
  const prod = get('/api/shopify?dataset=productsRecent').then(j => { if (j && j.days && j.days.length && j.products) GRID = j; }).catch(() => {});
  const meta = get('/api/meta').then(j => { if (j && j.configured && (j.rows || []).length) META = j; }).catch(() => {});
  const [live] = await Promise.all([sheet, prod, meta]);
  setLive(live ? 'live' : 'snap');
  if (live) C.stampSnapshotAge(null);
  render();
}

(function init() {
  if (!DATA) { document.getElementById('errBox').classList.add('show'); return; }
  document.getElementById('prevWk').onclick = () => step(-1);
  document.getElementById('nextWk').onclick = () => step(1);
  document.getElementById('latestWk').onclick = () => { S.monday = latest(); render(); };
  document.addEventListener('keydown', e => { if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); });
  render(); setLive('snap');
  if (DATA.meta && C.stampSnapshotAge) C.stampSnapshotAge(DATA.meta);
  tryLive();
})();
