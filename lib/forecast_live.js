/* =========================================================================
   DiggerLid — the rolling forecast: where the year is heading from today.

   The Plan page is a snapshot (31 Oct 2026) that the profit targets were set
   from and must not move. This is its opposite: rebuilt on every load from
   the newest finished day, with the same spend-led model (forecast_simple.js).

       each month  = what is already booked
                   + the model's forecast for the days left
       the year    = the twelve months added up

   The one input that is a choice is ad spend, so it is the one control:

       pace   spend carries on at today's share of the plan — the last 7
              finished days' spend per day ÷ the plan's rate for this month,
              applied to every month still to come
       plan   spend returns to the plan's rate from tomorrow
       mult   any other share of the plan (the what-if)

   Everything else (growth now, contribution rate, fixed cost, the range) is
   measured from the book on load. Pure functions; unit-tested in
   source/test_forecast_live.js.
   ========================================================================= */
var DLforecastLive = (function () {
  'use strict';
  const S = typeof DLforecastSimple !== 'undefined' ? DLforecastSimple : require('../forecast_simple.js');
  const CASES = ['pessimistic', 'realistic', 'optimistic'];
  const FY = { name: 'FY27', start: '2026-07-01', end: '2027-06-30' };
  const QUARTERS = { Q1: ['2026-07-01', '2026-09-30'], Q2: ['2026-10-01', '2026-12-31'],
                     Q3: ['2027-01-01', '2027-03-31'], Q4: ['2027-04-01', '2027-06-30'] };
  const PACE_DAYS = 7;
  const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthEnd = m => S.addDays(S.addDays(m + '-01', 32).slice(0, 7) + '-01', -1);
  const nextMonth = m => S.addDays(m + '-01', 32).slice(0, 7);
  const yearBack = m => (+m.slice(0, 4) - 1) + m.slice(4);
  function monthsBetween(a, b) { const out = []; for (let m = a.slice(0, 7); m <= b.slice(0, 7); m = nextMonth(m)) out.push(m); return out; }
  const zero = () => ({ revenue: 0, revExGst: 0, profit: 0 });
  const addTo = (t, s) => { t.revenue += s.revenue || 0; t.revExGst += s.revExGst || 0; t.profit += s.profit || 0; return t; };

  /* The plan's ad spend per day, by month, from the plan snapshot. A month the
     plan does not cover returns undefined and falls back to trend (below). */
  function planPerDay(plan) {
    const sp = plan && plan.spendPlan, out = {};
    if (!sp) return out;
    if (sp.dec != null) out['2026-12'] = sp.dec;
    if (sp.jan != null) out['2027-01'] = sp.jan;
    (sp.febToJun || []).forEach((v, i) => { out[['2027-02', '2027-03', '2027-04', '2027-05', '2027-06'][i]] = v; });
    return out;
  }

  function build(rows, opts) {
    const o = Object.assign({ mode: 'pace' }, opts);
    const by = S.index(rows);
    const dates = Object.keys(by).sort();
    if (!dates.length) return null;
    const from = o.from && by[o.from] ? o.from : (o.from ? dates.filter(d => d <= o.from).pop() : dates[dates.length - 1]);
    if (!from) return null;
    const T = (a, b, k) => S.total(by, a, b, k).sum;
    const next = S.addDays(from, 1);
    const plan = o.plan || null, perDay = planPerDay(plan);

    /* Today's spend, and what share of the plan that is. */
    const p0 = S.addDays(from, -(PACE_DAYS - 1));
    const spendNow = T(p0, from, 'totalAds') / PACE_DAYS;
    const planNow = perDay[(next <= FY.end ? next : from).slice(0, 7)];
    const paceRatio = planNow ? spendNow / planNow : null;
    const mult = o.mult != null ? o.mult : o.mode === 'plan' ? 1 : (paceRatio != null ? paceRatio : 1);

    /* One period per month still to come, each with its own spend. A month the
       plan has no rate for runs at trend: last year's same days × today's
       year-on-year spend, which is the model's own neutral. */
    const w0 = S.addDays(from, -(S.DEFAULTS.window - 1)), ly = d => S.addDays(d, -S.DEFAULTS.lag);
    const yoySpend = T(w0, from, 'totalAds') / (T(ly(w0), ly(from), 'totalAds') || 1);
    const periods = next > FY.end ? [] : monthsBetween(next, FY.end).map(m => {
      const start = m + '-01' > next ? m + '-01' : next, end = monthEnd(m), days = S.daysBetween(start, end);
      const base = perDay[m] != null ? perDay[m] * days : S.lastYear(by, start, end, 'totalAds', S.DEFAULTS.lag).sum * yoySpend;
      return { name: m, start, end, spend: base * mult };
    });
    const fc = periods.length ? S.forecast(rows, { from, periods, band: o.band }) : { rates: S.rates(by, from), band: o.band || {}, backtest: null, periods: [] };
    const fcBy = {}; fc.periods.forEach(p => { fcBy[p.name] = p; });

    const planMonth = {};
    ((plan && plan.months) || []).forEach(pm => {
      const m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(pm.name || '');
      if (m) planMonth[m[2] + '-' + String(MONTH.indexOf(m[1]) + 1).padStart(2, '0')] = pm;
    });

    const months = monthsBetween(FY.start, FY.end).map(m => {
      const start = m + '-01', end = monthEnd(m), days = S.daysBetween(start, end);
      const last = end < from ? end : from, begun = start <= from;
      const daysDone = begun ? S.daysBetween(start, last) : 0;
      const actual = begun ? { revenue: T(start, last, 'revenue'), revExGst: T(start, last, 'revExGst'), profit: T(start, last, 'profit'),
                               spend: T(start, last, 'totalAds'), orders: T(start, last, 'orders') } : null;
      const p = fcBy[m] && !fcBy[m].missing ? fcBy[m] : null;
      const total = {};
      CASES.forEach(k => { total[k] = addTo(addTo(zero(), actual || {}), p ? p.scenarios[k] : {}); });
      const lm = yearBack(m), pm = planMonth[m];
      return {
        key: m, name: MONTH[+m.slice(5) - 1], year: +m.slice(0, 4), start, end, days, daysDone, daysLeft: days - daysDone,
        status: daysDone >= days ? 'actual' : daysDone > 0 ? 'in progress' : 'forecast',
        missing: !!(fcBy[m] && fcBy[m].missing),
        actual, forecast: p ? { start: p.start, end: p.end, days: p.days, spend: p.spend, mer: p.mer, lastYearRevenue: p.lastYearRevenue, cases: p.scenarios } : null,
        spend: (actual ? actual.spend : 0) + (p ? p.spend : 0), total,
        lastYear: { revenue: T(lm + '-01', monthEnd(lm), 'revenue'), revExGst: T(lm + '-01', monthEnd(lm), 'revExGst'), profit: T(lm + '-01', monthEnd(lm), 'profit') },
        plan: pm ? { revenue: pm.cases.realistic.revenue, profit: pm.cases.realistic.profit, adSpend: pm.adSpend } : null,
      };
    });

    const sumCases = list => { const t = {}; CASES.forEach(k => { t[k] = list.reduce((a, m) => addTo(a, m.total[k]), zero()); }); return t; };
    const quarters = Object.keys(QUARTERS).map(q => {
      const own = months.filter(m => m.start >= QUARTERS[q][0] && m.end <= QUARTERS[q][1]);
      const f26 = plan && plan.fy26 && plan.fy26.q && plan.fy26.q[q];
      return { q, start: QUARTERS[q][0], end: QUARTERS[q][1], total: sumCases(own),
               status: own.every(m => m.status === 'actual') ? 'actual' : own.every(m => m.status === 'forecast') ? 'forecast' : 'in progress',
               plan: plan && plan.fy ? plan.fy.realistic[q] : null, lastYear: f26 ? { revExGst: f26[0], profit: f26[1] } : null };
    });
    const year = { total: sumCases(months), plan: plan && plan.fy ? plan.fy.realistic.FY : null,
                   lastYear: plan && plan.fy26 ? { revExGst: plan.fy26.revExGst, profit: plan.fy26.profit } : null };

    /* The quarterly profit targets, year to date from 1 October: what is
       booked, what the forecast adds by the deadline, and the daily profit the
       gap needs against the daily profit the forecast expects. */
    const targets = ((plan && plan.targets) || []).map(t => {
      const own = months.filter(m => m.start >= t.start && m.end <= t.end);
      const projected = sumCases(own);
      const last = t.end < from ? t.end : from;
      const begun = t.start <= from;
      const actual = begun ? { profit: T(t.start, last, 'profit'), revExGst: T(t.start, last, 'revExGst') } : { profit: 0, revExGst: 0 };
      const daysLeft = from >= t.end ? 0 : S.daysBetween(next > t.start ? next : t.start, t.end);
      const gap = t.profit - actual.profit;
      const status = from >= t.end
        ? (actual.revExGst < t.salesFloor ? 'below sales floor' : actual.profit >= t.stretch ? 'beat stretch' : actual.profit >= t.profit ? 'met' : 'missed')
        : from < t.qStart ? 'not started' : 'in progress';
      const outlook = projected.realistic.revExGst < t.salesFloor ? 'below sales floor'
        : projected.realistic.profit >= t.stretch ? 'above stretch' : projected.realistic.profit >= t.profit ? 'on track'
        : projected.optimistic.profit >= t.profit ? 'within reach' : 'short';
      return Object.assign({}, t, { status, outlook, actual, projected, daysLeft, gap,
        needPerDay: daysLeft ? gap / daysLeft : null,
        expectPerDay: daysLeft ? (projected.realistic.profit - actual.profit) / daysLeft : null });
    });

    const bt = fc.backtest, first = fc.periods.find(p => !p.missing);
    return {
      fy: FY, from, next, months, quarters, year, targets, band: fc.band,
      spend: { mode: o.mult != null ? 'custom' : o.mode, mult, perDayNow: spendNow, planPerDayNow: planNow == null ? null : planNow, paceRatio, paceDays: PACE_DAYS },
      assumptions: {
        growth: first ? first.yoyRevenue : null, spendGrowth: first ? first.yoySpendNow : null,
        contribution: fc.rates ? fc.rates.contrib : null, exGst: fc.rates ? fc.rates.exGst : null, fixedPerDay: fc.rates ? fc.rates.fixedPerDay : null,
        accuracy: bt ? { mape: bt.mape, bias: bt.bias, n: bt.n } : null,
        below: fc.band && fc.band.p95 != null ? 1 - 1 / (1 + fc.band.p95) : null, above: fc.band && fc.band.p10 != null ? 1 / (1 + fc.band.p10) - 1 : null,
      },
    };
  }

  return { CASES, FY, QUARTERS, PACE_DAYS, planPerDay, monthsBetween, build };
})();

if (typeof window !== 'undefined') window.DLforecastLive = DLforecastLive;
if (typeof module !== 'undefined' && module.exports) module.exports = DLforecastLive;
