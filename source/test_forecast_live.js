/* Unit tests for lib/forecast_live.js — the rolling forecast behind the
   Forecast and Week pages.
   Run: node source/test_forecast_live.js   (exit 0 = all pass)

   The book is refreshed daily and the sheet restates closed days, so nothing
   here pins a dollar figure from the real data. The real book is used for the
   identities that must hold whatever the numbers are (the months add up to the
   year; booked + forecast = total); a synthetic book pins the arithmetic. */
const L = require('../lib/forecast_live.js');
const S = require('../forecast_simple.js');
const R = require('./forecast_simple_report.js');
const fs = require('fs'), path = require('path');
let pass = 0, fail = 0;
const ok = (n, c, g) => { if (c) pass++; else { fail++; console.log(`  ✗ ${n}` + (g !== undefined ? `  (got ${JSON.stringify(g)})` : '')); } };
const near = (a, b, t = 0.5) => a != null && Math.abs(a - b) <= t;

const W = {}; new Function('window', fs.readFileSync(path.join(__dirname, '..', 'plan_data.js'), 'utf8'))(W);
const PLAN = W.DL_PLAN;

/* ---- a synthetic book: flat $10k a day last year, $12k this year, spend $2k → $2.4k ---- */
function book(from) {
  const rows = [];
  for (let d = '2025-06-01'; d <= from; d = S.addDays(d, 1)) {
    const ty = d >= '2026-06-01', rev = ty ? 12000 : 10000, ads = ty ? 2400 : 2000;
    rows.push({ date: d, revenue: rev, revExGst: rev * 0.9, totalVC: rev * 0.4, totalAds: ads, totalFC: 1000, orders: 30, profit: rev * 0.9 - rev * 0.4 - ads - 1000 });
  }
  return rows;
}
const plan = { asOf: '2026-10-31', spendPlan: { dec: 4800, jan: 2400, febToJun: [2400, 2400, 2400, 2400, 2400] },
  months: [{ name: 'Dec 2026', adSpend: 148800, cases: { pessimistic: { revenue: 1, profit: 1 }, realistic: { revenue: 400000, profit: 50000 }, optimistic: { revenue: 2, profit: 2 } } }],
  fy: { realistic: { Q1: { revExGst: 1, profit: 1 }, Q2: { revExGst: 2, profit: 2 }, Q3: { revExGst: 3, profit: 3 }, Q4: { revExGst: 4, profit: 4 }, FY: { revExGst: 10, profit: 10 } } },
  fy26: { q: { Q1: [1, 1], Q2: [2, 2], Q3: [3, 3], Q4: [4, 4] }, revExGst: 10, profit: 10 },
  targets: [{ q: 'Q2', start: '2026-10-01', qStart: '2026-10-01', end: '2026-12-31', profit: 300000, stretch: 420000, salesFloor: 900000 },
            { q: 'Q3', start: '2026-10-01', qStart: '2027-01-01', end: '2027-03-31', profit: 500000, stretch: 700000, salesFloor: 1500000 }] };
const B = book('2026-12-10');
const f = L.build(B, { plan, mode: 'pace' });
ok('reads from the newest finished day', f.from === '2026-12-10' && f.next === '2026-12-11');
ok('twelve months, July to June', f.months.length === 12 && f.months[0].key === '2026-07' && f.months[11].key === '2027-06');
ok('a closed month is actual, the current one in progress, the rest forecast',
  f.months[4].status === 'actual' && f.months[5].status === 'in progress' && f.months[6].status === 'forecast' && f.months[5].daysDone === 10 && f.months[5].daysLeft === 21);
ok('pace: today\'s spend per day and its share of the plan', near(f.spend.perDayNow, 2400) && near(f.spend.planPerDayNow, 4800) && near(f.spend.paceRatio, 0.5, 1e-9) && near(f.spend.mult, 0.5, 1e-9), f.spend);
const dec = f.months[5];
ok('pace: the rest of the month is spent at the plan rate × today\'s share', near(dec.forecast.spend, 4800 * 0.5 * 21), dec.forecast.spend);
ok('spend at trend → sales grow at today\'s growth (12k a day)', near(dec.forecast.cases.realistic.revenue, 12000 * 21, 1), dec.forecast.cases.realistic.revenue);
ok('booked + forecast = the month', near(dec.total.realistic.revenue, 12000 * 31, 1) && near(dec.actual.revenue, 120000));
ok('profit follows the sheet identity', near(dec.forecast.cases.realistic.profit, 12000 * 21 * 0.5 - 2400 * 21 - 1000 * 21, 1), dec.forecast.cases.realistic.profit);
ok('pessimistic ≤ realistic ≤ optimistic', dec.total.pessimistic.revenue <= dec.total.realistic.revenue && dec.total.realistic.revenue <= dec.total.optimistic.revenue);
ok('a closed month has no range', f.months[4].total.pessimistic.revenue === f.months[4].total.optimistic.revenue && f.months[4].forecast === null);
ok('plan figures attach to the month they name', dec.plan && dec.plan.revenue === 400000 && f.months[6].plan === null);
ok('last year is the same calendar month', near(dec.lastYear.revenue, 10000 * 31));

const fp = L.build(B, { plan, mode: 'plan' });
ok('plan mode: spend returns to the plan rate', near(fp.spend.mult, 1) && near(fp.months[5].forecast.spend, 4800 * 21));
ok('more spend, more sales — but less than in proportion above trend (the realistic case is cautious)',
  fp.months[5].forecast.cases.realistic.revenue > dec.forecast.cases.realistic.revenue && fp.months[5].forecast.cases.realistic.revenue < dec.forecast.cases.realistic.revenue * 2);
const fc = L.build(B, { plan, mult: 0.25 });
ok('a custom share of the plan overrides the mode', fc.spend.mode === 'custom' && near(fc.months[5].forecast.spend, 4800 * 0.25 * 21));
ok('a month the plan has no rate for runs at trend', near(L.build(B, { plan: null }).months[5].forecast.spend, 2000 * 1.2 * 21, 1));

const q2 = f.quarters[1], t2 = f.targets[0], t3 = f.targets[1];
ok('quarters add their months', near(q2.total.realistic.profit, f.months.slice(3, 6).reduce((a, m) => a + m.total.realistic.profit, 0), 0.01) && q2.status === 'in progress' && f.quarters[0].status === 'actual' && f.quarters[2].status === 'forecast');
ok('the year adds the quarters', near(f.year.total.realistic.revExGst, f.quarters.reduce((a, q) => a + q.total.realistic.revExGst, 0), 0.01));
ok('target: booked from 1 Oct, projected to the deadline', near(t2.actual.profit, 71 * 2600) && near(t2.projected.realistic.profit, 92 * 2600, 1) && t2.daysLeft === 21, [t2.actual, t2.projected.realistic, t2.daysLeft]);
ok('target: the daily profit the gap needs, and the one the forecast expects', near(t2.needPerDay, (300000 - 71 * 2600) / 21, 0.01) && near(t2.expectPerDay, 2600, 0.1));
ok('target: short when even the optimistic case misses', t2.status === 'in progress' && t2.outlook === 'short', t2.outlook);
ok('target: a later quarter counts from 1 Oct too, and has not started', t3.status === 'not started' && near(t3.actual.profit, 71 * 2600) && t3.daysLeft === 111);
const hit = L.build(B, { plan: Object.assign({}, plan, { targets: [Object.assign({}, plan.targets[0], { profit: 200000, stretch: 230000, salesFloor: 900000 })] }) }).targets[0];
ok('target: on track / above stretch / sales floor read from the projection', hit.outlook === 'above stretch'
  && L.build(B, { plan: Object.assign({}, plan, { targets: [Object.assign({}, plan.targets[0], { profit: 200000, stretch: 280000, salesFloor: 2e6 })] }) }).targets[0].outlook === 'below sales floor');
const done = L.build(book('2027-01-05'), { plan }).targets[0];
ok('target: judged once the books pass its deadline', done.status === 'missed' && done.daysLeft === 0 && done.needPerDay === null, done.status);
ok('a pending day is not a finished day', L.build(B.concat([{ date: '2026-12-11', revenue: 9000, pending: ['adSpend'] }]), { plan }).from === '2026-12-10');
ok('from can be rewound, and lands on a finished day', L.build(B, { plan, from: '2026-11-15' }).from === '2026-11-15' && L.build(B, { plan, from: '2026-11-15' }).months[4].status === 'in progress');
ok('after the year ends there is nothing left to forecast', L.build(book('2027-07-03'), { plan }).months.every(m => m.status === 'actual'));
ok('an empty book builds nothing', L.build([], { plan }) === null);
ok('the range is measured once and can be passed back', !!f.band && L.build(B, { plan, band: f.band }).months[5].total.pessimistic.revenue === dec.total.pessimistic.revenue);

/* ---- the real book: identities only ---- */
const real = L.build(R.loadRows(), { plan: PLAN, mode: 'pace' });
ok('real book: builds, twelve months', !!real && real.months.length === 12);
ok('real book: every month to come has last-year days to lean on', real.months.every(m => !m.missing));
ok('real book: booked + forecast = total, every month, every case', real.months.every(m => L.CASES.every(k =>
  near(m.total[k].revenue, (m.actual ? m.actual.revenue : 0) + (m.forecast ? m.forecast.cases[k].revenue : 0), 0.01))));
ok('real book: the year is the months', near(real.year.total.realistic.profit, real.months.reduce((a, m) => a + m.total.realistic.profit, 0), 0.01));
ok('real book: plan, last year and targets attached', !!real.year.plan && !!real.year.lastYear && real.targets.length === PLAN.targets.length && real.quarters.every(q => q.plan && q.lastYear));
ok('real book: the model\'s accuracy travels with the forecast', real.assumptions.accuracy && real.assumptions.accuracy.n > 50 && real.assumptions.below > 0 && real.assumptions.above > 0);
ok('real book: plan spend never forecasts less than a pace below plan', (() => { const p = L.build(R.loadRows(), { plan: PLAN, mode: 'plan', band: real.band });
  return real.spend.paceRatio == null || (real.spend.paceRatio < 1) === (p.year.total.realistic.revenue > real.year.total.realistic.revenue); })());

console.log(`forecast live: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
