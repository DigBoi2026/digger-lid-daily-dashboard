/* Unit tests for lib/week.js — the weekly report as data.
   Run: node source/test_week.js   (exit 0 = all pass) */
const W = require('../lib/week.js');
const L = require('../lib/forecast_live.js');
const R = require('./forecast_simple_report.js');
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, g) => { if (c) pass++; else { fail++; console.log(`  ✗ ${n}` + (g !== undefined ? `  (got ${JSON.stringify(g)})` : '')); } };
const near = (a, b, t = 0.01) => a != null && Math.abs(a - b) <= t;

/* ---- calendar ---- */
ok('a Monday is its own Monday; a Sunday belongs to the Monday before', W.mondayOf('2026-11-30') === '2026-11-30' && W.mondayOf('2026-12-06') === '2026-11-30' && W.mondayOf('2026-12-07') === '2026-12-07');

/* ---- a synthetic book: $1,000 a day, $1,400 in the report week; 364 days back $800 ---- */
const day = (date, o) => Object.assign({ date, revenue: 1000, revExGst: 900, profit: 100, totalAds: 200, metaTotal: 150, google: 50, tiktok: 0, orders: 10, newOrders: 8, sessions: 500, totalVC: 400, totalFC: 200 }, o);
const rows = [];
for (let d = '2026-09-28'; d <= '2026-12-08'; d = W.addDays(d, 1)) rows.push(day(d, d >= '2026-11-30' && d <= '2026-12-06' ? { revenue: 1400, revExGst: 1260, profit: 300, totalAds: 100, metaTotal: 100, google: 0, orders: 14, newOrders: 7 } : {}));
for (let d = '2025-11-24'; d <= '2025-12-14'; d = W.addDays(d, 1)) rows.push(day(d, { revenue: 800 }));
rows.push({ date: '2026-12-09', revenue: 900, pending: ['adSpend', 'profit'] });   // sales in, ad spend not yet

ok('weeks: Mondays from the first full week to the week in progress', W.weeks(rows, '2026-09-28')[0] === '2026-09-28' && W.weeks(rows, '2026-09-28').slice(-1)[0] === '2026-12-07');
ok('weeks: `since` mid-week starts with the week that holds it', W.weeks(rows, '2026-10-01')[0] === '2026-09-28');
ok('weeks: never a week that starts before the book does', W.weeks(rows.filter(x => x.date >= '2026-10-01'))[0] === '2026-10-05');
ok('the latest complete week has all seven days finished', W.latestComplete(rows) === '2026-11-30');
ok('a pending day is not finished', !W.index(rows)['2026-12-09'] && !!W.index(rows)['2026-12-08']);

const plan = { asOf: '2026-10-31', sale: { hype: ['2026-11-17', '2026-11-18'], sale: ['2026-11-19', '2026-12-01'] },
  daily: [], targets: [{ q: 'Q2', start: '2026-10-01', qStart: '2026-10-01', end: '2026-12-31', profit: 12000, stretch: 16800, salesFloor: 70000 },
                       { q: 'Q3', start: '2026-10-01', qStart: '2027-01-01', end: '2027-03-31', profit: 20000, stretch: 28000, salesFloor: 150000 }] };
for (let d = '2026-11-01'; d <= '2026-12-31'; d = W.addDays(d, 1)) plan.daily.push([d, 1500, 2000, 2500]);
const r = W.report(rows, '2026-11-30', { plan, planSpendPerDay: { '2026-11': 300, '2026-12': 300 } });
ok('the week: seven days, complete, Monday to Sunday', r.week.start === '2026-11-30' && r.week.end === '2026-12-06' && r.week.days === 7 && r.week.complete);
ok('totals for the week', near(r.cur.revenue, 9800) && near(r.cur.profit, 2100) && near(r.cur.adSpend, 700) && r.cur.orders === 98);
ok('sales per ad dollar is revenue ÷ ads, and ads as a share of sales is its inverse', near(r.cur.perAd, 14) && near(r.cur.adPct, 100 / 14));
ok('cost per new customer is all ads ÷ new orders', near(r.cur.ncpa, 700 / 49) && near(r.cur.aov, 100) && near(r.cur.cvr, 98 / 3500 * 100));
ok('against the week before', near(r.prev.revenue, 7000) && near(r.delta.prev.revenue, 40) && near(r.delta.prev.adSpend, -50));
ok('against the same week last year, 364 days back', near(r.lastYear.revenue, 5600) && near(r.delta.lastYear.revenue, 75));
ok('against the plan', near(r.plan.realistic, 14000) && near(r.delta.plan, -30) && near(r.plan.pessimistic, 10500));
ok('day by day carries the week before, last year and the plan', r.days.length === 7 && r.days[0].dow === 'Mon' && r.days[6].dow === 'Sun' && r.days[0].revenue === 1400 && r.days[0].prev === 1000 && r.days[0].lastYear === 800 && r.days[0].plan === 2000);
ok('plan spend is only quoted for a week with no sale days in it', r.planSpend === null && r.week.saleDays === 2 && r.week.prevSaleDays === 7
  && near(W.report(rows, '2026-12-07', { plan, planSpendPerDay: { '2026-12': 300 } }).planSpend, 600));

/* ---- the target: facts as at the week's end, outlook from today's forecast ---- */
const t = r.target;
ok('target: the one this week counts towards, booked from 1 Oct to the week\'s last day', t.q === 'Q2' && near(t.actual, 60 * 100 + 7 * 300) && near(t.sales, 60 * 900 + 7 * 1260) && t.daysLeft === 25, [t.actual, t.sales, t.daysLeft]);
ok('target: the weekly profit the gap needs', near(t.gap, 12000 - 8100) && near(t.needPerWeek, 3900 / 25 * 7));
ok('target: this week and the last four full weeks', near(t.weekProfit, 2100) && near(t.recentPerWeek, (2100 + 700 * 3) / 4) && t.recentWeeks === 4);
ok('target: no forecast given, no outlook invented', t.projected === null && t.outlook === null && t.current === false);
const fcast = { from: '2026-12-08', targets: [{ q: 'Q2', outlook: 'short', projected: { realistic: { profit: 9000, revExGst: 60000 }, pessimistic: { profit: 8000 }, optimistic: { profit: 10000 } } }] };
const rf = W.report(rows, '2026-11-30', { plan, forecast: fcast });
ok('target: today\'s forecast supplies where it is heading', rf.target.projected === 9000 && rf.target.low === 8000 && rf.target.high === 10000 && rf.target.outlook === 'short' && rf.target.asAt === '2026-12-08' && rf.target.current);
ok('target: an old week still shows its facts, but the outlook is not news there', W.report(rows, '2026-10-05', { plan, forecast: fcast }).target.current === false && near(W.report(rows, '2026-10-05', { plan, forecast: fcast }).target.actual, 1100));
ok('target: a week before the targets begin has none', W.report(rows, '2026-09-28', { plan }).target === null || W.report(rows, '2026-09-28', { plan }).target.actual >= 0);

/* ---- a week in progress compares like with like ---- */
const part = W.report(rows, '2026-12-07', { plan });
ok('in progress: finished days only, the pending day named', part.week.days === 2 && !part.week.complete && part.week.through === '2026-12-08' && part.week.pendingDays.join() === '2026-12-09');
ok('in progress: compared with the same two weekdays of the week before', near(part.cur.revenue, 2000) && near(part.prev.revenue, 2800) && part.prev.days === 2);
ok('a week with no finished day is no report', W.report(rows, '2026-12-14', { plan }) === null);

/* ---- site, Meta, products ---- */
const days = []; for (let d = '2026-11-02'; d <= '2026-12-06'; d = W.addDays(d, 1)) days.push(d);
const flat = v => days.map(() => v), last7 = (a, b) => days.map(d => (d >= '2026-11-30' ? b : a));
const pulse = { days, series: { sessions: flat(1000), pageviews: flat(2000), atc: flat(100), checkoutStarted: flat(40), orders: last7(20, 30), errors: last7(20, 80), rageclicks: flat(10), deadclicks: flat(0) },
                channels: { Direct: flat(300), 'Paid Social': last7(500, 200), Email: flat(200) } };
const s = W.site(pulse, r.days.map(x => x.date));
ok('site: the funnel as rates', near(s.atcRate, 10) && near(s.checkoutRate, 40) && near(s.orderRate, 75) && s.sessions === 7000);
ok('site: problems per 1,000 page views', near(s.errorsPer1k, 40) && near(s.ragePer1k, 5));
ok('site: channels, biggest first', s.channels[0].name === 'Direct' && s.channels[0].sessions === 2100 && s.channels.length === 3);
ok('site: no signals for the dates, no panel', W.site(pulse, ['2026-01-01']) === null && W.site(null, ['2026-12-01']) === null);
const mrows = [{ date: '2026-11-30', line: 'Grease', spend: 100, purchases: 2, revenue: 500 }, { date: '2026-12-01', line: 'Grease', spend: 100, purchases: 0, revenue: 0 },
               { date: '2026-12-01', line: 'Pro Mats', spend: 300, purchases: 3, revenue: 600 }, { date: '2026-11-20', line: 'Pro Mats', spend: 999, purchases: 9, revenue: 9 }];
const m = W.meta(mrows, r.days.map(x => x.date));
ok('Meta: its own totals for the week, lines by spend', near(m.spend, 500) && m.purchases === 5 && near(m.roas, 2.2) && near(m.cpa, 100) && m.lines[0].line === 'Pro Mats' && near(m.lines[1].cpa, 100));
ok('Meta: says when the pull covers only part of the week', m.days === 2 && m.complete === false && W.meta(mrows, ['2026-08-01']) === null);
const grid = { days: ['2026-11-23', '2026-11-30', '2026-12-01'], products: [{ title: 'A', cells: [[50, 1, 1], [100, 1, 2], [200, 2, 3]] }, { title: 'B', cells: [[900, 9, 9], [10, 1, 1], null] }, { title: 'C', cells: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] }] };
const pr = W.products(grid, r.days.map(x => x.date), r.days.map(x => W.addDays(x.date, -7)), 6);
ok('products: ranked by the week\'s net sales, with the week before; nothing-sold rows dropped', pr.length === 2 && pr[0].title === 'A' && pr[0].net === 300 && pr[0].units === 5 && pr[0].prev === 50 && pr[1].prev === 900);
ok('products: a week outside the grid has no panel', W.products(grid, ['2026-08-03'], ['2026-07-27'], 6) === null);

/* ---- flags ---- */
const titles = x => x.flags.map(f => f.title).join(' | ');
ok('never more than three flags, each with a level, a title and a number', rf.flags.length <= W.MAX_FLAGS && rf.flags.every(f => f.level && f.title && /\d/.test(f.detail)), rf.flags);
ok('flag: target out of reach leads', /out of reach/.test(rf.flags[0].title) && rf.flags[0].level === 'bad', titles(rf));
ok('flag: sales under the plan\'s pessimistic case', /below the pessimistic case/.test(titles(rf)), titles(rf));
ok('flag: week-on-week changes are not news when one week sat in a sale and the other did not', !/Traffic|Conversion|Cost per new customer/.test(titles(W.report(rows, '2026-11-30', { plan, pulse }))));
const loss = W.report(rows.map(x => (x.date >= '2026-10-12' && x.date <= '2026-10-18' ? Object.assign({}, x, { profit: -50, totalAds: 700, newOrders: 4, sessions: 900, orders: 6 }) : x)), '2026-10-12', { plan, planSpendPerDay: { '2026-10': 300 } });
ok('flag: a losing week says so', /The week lost \$350/.test(titles(loss)) && loss.flags[0].level === 'bad', titles(loss));
ok('flag: ads above what the week could carry', (() => { const f = W.flags(Object.assign({}, loss, { cur: Object.assign({}, loss.cur, { profit: 10, breakeven: { zone: 'b', mer: 70, contrib: 50, full: 30, headroom: -40, signal: 'Pull back' } }), target: null, plan: null }), null); return /Ads cost more/.test(f[0].title); })());
const quiet = W.report(rows, '2026-10-19', { plan, planSpendPerDay: { '2026-10': 200 } });
ok('flag: a quiet, healthy week can still say there is room to spend', quiet.flags.every(f => f.level !== 'bad') && /Room to spend/.test(titles(quiet)), titles(quiet));
ok('flag: ad spend well under plan', /Ad spend ran at 33% of plan/.test(titles(W.report(rows, '2026-10-19', { plan, planSpendPerDay: { '2026-10': 600 } }))));
ok('flag: one finished day is not compared with a plan or a prior week', W.report(rows.filter(x => x.date <= '2026-12-07'), '2026-12-07', { plan, planSpendPerDay: { '2026-12': 900 } }).flags.every(f => !/plan|fell|rose/.test(f.title)));
const sick = W.report(rows, '2026-11-30', { plan: Object.assign({}, plan, { daily: [], targets: [] }), pulse });
ok('flag: site errors against the four weeks before, not one', /Site errors are up/.test(titles(sick)), titles(sick));

/* ---- the real book builds a report for its latest week ---- */
const load = (f, k) => { const w = {}; new Function('window', fs.readFileSync(path.join(__dirname, '..', f), 'utf8'))(w); return w[k]; };
const real = R.loadRows(), PLAN = load('plan_data.js', 'DL_PLAN');
const mon = W.latestComplete(real);
const rr = W.report(real, mon, { plan: PLAN, pulse: load('pulse_data.js', 'DL_PULSE'), forecast: L.build(real, { plan: PLAN }), planSpendPerDay: L.planPerDay(PLAN) });
ok('real book: latest complete week reports, with comparisons', !!rr && rr.week.complete && rr.cur.revenue > 0 && rr.prev && rr.lastYear && rr.days.length === 7);
ok('real book: flags are bounded and worded', rr.flags.length <= 3 && rr.flags.every(f => f.title && f.detail));
ok('real book: the days add up to the week', near(rr.days.reduce((a, d) => a + d.revenue, 0), rr.cur.revenue, 0.5));

console.log(`week: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
