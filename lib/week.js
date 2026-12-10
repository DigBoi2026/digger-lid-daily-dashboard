/* =========================================================================
   DiggerLid — the weekly report, as data.

   One week, Monday to Sunday, on one screen: what it sold and made, against
   the week before, the same week last year (364 days back, so weekdays and
   sales line up) and the plan; where the quarter's profit target stands; what
   moved in ads, on the site and in the product mix; and at most three flags —
   the things worth a sentence in a Monday meeting.

   Everything here is a pure function over rows the other pages already load
   (sheet P&L, site signals, the Meta pull, the product grid, the plan), so it
   is testable without a DOM: source/test_week.js.

   A week in progress is compared like with like: its finished days against
   the same weekdays of the week before and of last year.
   ========================================================================= */
var DLweek = (function () {
  'use strict';
  const C = typeof DLcore !== 'undefined' ? DLcore : require('../core.js');
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const LAG = 364, MAX_FLAGS = 3;

  function addDays(iso, n) { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }
  const dow = iso => new Date(iso + 'T00:00:00Z').getUTCDay();
  const mondayOf = iso => addDays(iso, -((dow(iso) + 6) % 7));
  const span = (a, n) => Array.from({ length: n }, (_, i) => addDays(a, i));
  const chg = (a, b) => (a == null || b == null || !b ? null : (a - b) / Math.abs(b) * 100);

  /* A finished day: revenue in, nothing pending. A day whose ad spend has not
     been typed has sales and no cost, and would read as a free day. */
  function index(rows) {
    const by = {};
    (rows || []).forEach(r => { if (r && r.date && r.revenue > 0 && !(r.pending && r.pending.length)) by[r.date] = r; });
    return by;
  }
  /* Mondays from the first full week in the book to the week holding the newest
     finished day, oldest first. */
  function weeks(rows, since) {
    const dates = Object.keys(index(rows)).sort();
    if (!dates.length) return [];
    const last = dates[dates.length - 1];
    let m = mondayOf(since && since > dates[0] ? since : dates[0]);
    if (m < dates[0]) m = addDays(m, 7);
    const out = [];
    for (; m <= last; m = addDays(m, 7)) out.push(m);
    return out;
  }
  /* The newest week with all seven days finished. */
  function latestComplete(rows) {
    const by = index(rows), dates = Object.keys(by).sort();
    for (let m = mondayOf(dates[dates.length - 1] || '1970-01-05'); dates.length && m >= dates[0]; m = addDays(m, -7))
      if (span(m, 7).every(d => by[d])) return m;
    return null;
  }

  /* Totals for a list of dates, with the ratios the report reads. `perAd` is
     revenue per ad dollar (the sheet calls it ROAS; its "MER" is the inverse,
     ad cost as a share of revenue, kept here as adPct). */
  function totals(by, dates) {
    const list = dates.map(d => by[d]).filter(Boolean);
    if (!list.length) return null;
    const a = C.aggregate(list);
    return { days: list.length, revenue: a.revenue, revExGst: a.revExGst, profit: a.profit, adSpend: a.totalAds, orders: a.orders, newOrders: a.newOrders,
             sessions: a.sessions, meta: a.metaTotal, google: a.google, tiktok: a.tiktok, totalVC: a.totalVC, totalFC: a.totalFC,
             perAd: a.totalAds ? a.revenue / a.totalAds : null, adPct: a.revenue ? a.totalAds / a.revenue * 100 : null,
             aov: a.orders ? a.revenue / a.orders : null, cvr: a.sessions ? a.orders / a.sessions * 100 : null,
             ncpa: a.newOrders ? a.totalAds / a.newOrders : null, newPct: a.orders ? a.newOrders / a.orders * 100 : null,
             breakeven: C.breakeven(a) };
  }

  /* Site signals for the same dates: the funnel as rates, problems per 1,000
     page views, and sessions by channel. */
  function site(pulse, dates) {
    if (!pulse || !pulse.days || !pulse.series) return null;
    const at = new Map(pulse.days.map((d, i) => [d, i]));
    const idx = dates.map(d => at.get(d)).filter(i => i != null);
    if (!idx.length) return null;
    const sum = arr => idx.reduce((a, i) => a + ((arr && arr[i]) || 0), 0);
    const s = {}; Object.keys(pulse.series).forEach(k => { s[k] = sum(pulse.series[k]); });
    const channels = Object.keys(pulse.channels || {}).map(name => ({ name, sessions: sum(pulse.channels[name]) })).sort((a, b) => b.sessions - a.sessions);
    const rate = (a, b) => (b ? a / b * 100 : null);
    return { days: idx.length, sessions: s.sessions, pageviews: s.pageviews, atc: s.atc, checkoutStarted: s.checkoutStarted, orders: s.orders,
             atcRate: rate(s.atc, s.sessions), checkoutRate: rate(s.checkoutStarted, s.atc), orderRate: rate(s.orders, s.checkoutStarted),
             errorsPer1k: s.pageviews ? s.errors / s.pageviews * 1000 : null, ragePer1k: s.pageviews ? s.rageclicks / s.pageviews * 1000 : null,
             errors: s.errors, rageclicks: s.rageclicks, deadclicks: s.deadclicks, channels };
  }

  /* Meta's own numbers for the dates, and its biggest lines. Rows are the
     /api/meta shape (DLmeta.fromSnapshot gives the same from the dated pull). */
  function meta(rows, dates) {
    if (!rows || !rows.length) return null;
    const want = new Set(dates), own = rows.filter(r => want.has(r.date));
    const have = new Set(own.map(r => r.date)).size;
    if (!have) return null;
    const roll = list => { const t = list.reduce((a, r) => { a.spend += r.spend || 0; a.purchases += r.purchases || 0; a.revenue += r.revenue || 0; return a; }, { spend: 0, purchases: 0, revenue: 0 });
      return Object.assign(t, { roas: t.spend ? t.revenue / t.spend : null, cpa: t.purchases ? t.spend / t.purchases : null }); };
    const byLine = {}; own.forEach(r => { (byLine[r.line] = byLine[r.line] || []).push(r); });
    return Object.assign(roll(own), { days: have, complete: have === dates.length,
      lines: Object.keys(byLine).map(line => Object.assign({ line }, roll(byLine[line]))).sort((a, b) => b.spend - a.spend) });
  }

  /* Top products for the dates, from the product grid (days × products, each
     cell [net sales, orders, units]). */
  function products(grid, dates, prevDates, n) {
    if (!grid || !grid.days || !grid.products) return null;
    const at = new Map(grid.days.map((d, i) => [d, i]));
    if (!dates.some(d => at.has(d))) return null;
    const sum = (p, ds, j) => ds.reduce((a, d) => { const i = at.get(d), c = i == null ? null : p.cells[i]; return a + (c ? c[j] || 0 : 0); }, 0);
    /* Shipping is a line on the invoice, not something that sold. */
    return grid.products.filter(p => p.k !== 'shipping').map(p => ({ title: p.title, net: sum(p, dates, 0), units: sum(p, dates, 2), prev: prevDates.some(d => at.has(d)) ? sum(p, prevDates, 0) : null }))
      .filter(p => p.net > 0 || p.prev > 0).sort((a, b) => b.net - a.net).slice(0, n || 6);
  }

  /* The plan's revenue for the dates, where the plan has a daily figure. */
  function planFor(plan, dates) {
    if (!plan || !plan.daily) return null;
    const at = new Map(plan.daily.map(d => [d[0], d]));
    const own = dates.map(d => at.get(d)).filter(Boolean);
    if (own.length !== dates.length || !own.length) return null;
    return { pessimistic: own.reduce((a, d) => a + d[1], 0), realistic: own.reduce((a, d) => a + d[2], 0), optimistic: own.reduce((a, d) => a + d[3], 0) };
  }
  const overlaps = (a, b, s) => !!(s && s.hype && s.sale && a <= s.sale[1] && b >= s.hype[0]);
  const saleDays = (dates, s) => dates.filter(d => overlaps(d, d, s)).length;

  /* opts: plan (DL_PLAN), pulse (DL_PULSE), metaRows, grid (product grid),
     forecast (today's DLforecastLive.build result — the same one the Forecast
     page shows, so the two pages agree), planSpendPerDay ({'2026-12': 4194, …}). */
  function report(rows, monday, opts) {
    const o = opts || {};
    const by = index(rows);
    const all = span(monday, 7), done = all.filter(d => by[d]);
    if (!done.length) return null;
    const complete = done.length === 7;
    const back = (list, n) => list.map(d => addDays(d, -n));
    const cur = totals(by, done), prev = totals(by, back(done, 7)), ly = totals(by, back(done, LAG));
    const plan = planFor(o.plan, done);
    const sale = o.plan && o.plan.sale;
    const nSale = saleDays(done, sale), nSalePrev = saleDays(back(done, 7), sale);
    const pendingDays = all.filter(d => !by[d] && (rows || []).some(r => r && r.date === d && r.revenue > 0));

    const days = all.map(d => ({ date: d, dow: DOW[dow(d)], finished: !!by[d], revenue: by[d] ? by[d].revenue : null, profit: by[d] ? by[d].profit : null,
      adSpend: by[d] ? by[d].totalAds : null, prev: by[addDays(d, -7)] ? by[addDays(d, -7)].revenue : null,
      lastYear: by[addDays(d, -LAG)] ? by[addDays(d, -LAG)].revenue : null, plan: (planFor(o.plan, [d]) || {}).realistic == null ? null : planFor(o.plan, [d]).realistic }));

    const perDay = o.planSpendPerDay || {};
    const planSpend = done.every(d => perDay[d.slice(0, 7)] != null && !overlaps(d, d, sale)) ? done.reduce((a, d) => a + perDay[d.slice(0, 7)], 0) : null;

    const siteCur = site(o.pulse, done), sitePrev = site(o.pulse, back(done, 7));
    /* Problems are judged against the four weeks before, not one: a single
       quiet week makes a normal one look like a spike. */
    const siteBase = site(o.pulse, span(addDays(monday, -28), 28));
    const metaCur = meta(o.metaRows, done), metaPrev = meta(o.metaRows, back(done, 7));
    const prods = products(o.grid, done, back(done, 7), 6);

    /* The quarter's profit target. What is booked, the gap and the weekly
       profit it needs are as at the END OF THIS WEEK — facts. Where it is
       heading is today's forecast, whichever week is on screen: a forecast
       rewound into the middle of a sale is not one anyone made. `current`
       says whether this week is recent enough for that outlook to be news. */
    let target = null;
    const through = done[done.length - 1];
    const t = ((o.plan && o.plan.targets) || []).find(x => through < x.end) || null;
    if (t && through >= t.start) {
      let actual = 0, sales = 0;
      for (let d = t.start; d <= through; d = addDays(d, 1)) if (by[d]) { actual += +by[d].profit || 0; sales += +by[d].revExGst || 0; }
      const daysLeft = Math.round((Date.parse(t.end) - Date.parse(through)) / 86400000);
      const four = [0, 7, 14, 21].map(n => totals(by, back(all, n).filter(d => by[d]))).filter(x => x && x.days === 7);
      const ft = o.forecast && o.forecast.targets.find(x => x.q === t.q);
      target = { q: t.q, end: t.end, profit: t.profit, stretch: t.stretch, salesFloor: t.salesFloor, actual, sales, started: through >= t.qStart,
                 daysLeft, gap: t.profit - actual, needPerWeek: daysLeft ? (t.profit - actual) / daysLeft * 7 : null, weekProfit: cur.profit,
                 recentPerWeek: four.length ? four.reduce((a, x) => a + x.profit, 0) / four.length : null, recentWeeks: four.length,
                 projected: ft ? ft.projected.realistic.profit : null, low: ft ? ft.projected.pessimistic.profit : null, high: ft ? ft.projected.optimistic.profit : null,
                 projectedSales: ft ? ft.projected.realistic.revExGst : null, outlook: ft ? ft.outlook : null, asAt: o.forecast ? o.forecast.from : null,
                 current: !!(o.forecast && o.forecast.from <= addDays(through, 7)) };
    }

    const out = { week: { start: monday, end: all[6], days: done.length, complete, through, pendingDays, saleDays: nSale, prevSaleDays: nSalePrev },
                  cur, prev, lastYear: ly, plan, planSpend, days, site: siteCur, sitePrev, meta: metaCur, metaPrev, products: prods, target };
    out.delta = { prev: {}, lastYear: {} };
    ['revenue', 'profit', 'adSpend', 'perAd', 'orders', 'aov', 'cvr', 'ncpa', 'sessions'].forEach(k => {
      out.delta.prev[k] = prev ? chg(cur[k], prev[k]) : null; out.delta.lastYear[k] = ly ? chg(cur[k], ly[k]) : null; });
    out.delta.plan = plan ? chg(cur.revenue, plan.realistic) : null;
    out.flags = flags(out, siteBase);
    return out;
  }

  /* Up to three flags, the most consequential first. A flag is a finding with
     its number, not an instruction: the meeting decides what to do with it.
     Week-on-week flags are skipped when exactly one of the two weeks sits in a
     sale — "sales fell 46% on Black Friday week" is not news. */
  function flags(r, siteBase) {
    const m = v => C.money(v), m0 = v => C.money(v, false), out = [];
    const add = (score, level, title, detail) => out.push({ score, level, title, detail });
    const c = r.cur, d = r.delta, so = r.week.complete ? '' : ' so far';
    /* Three finished days before a week is compared with anything: one Monday
       against a plan or a prior week is a coin toss. */
    const enough = r.week.days >= 3;
    const wow = enough && Math.abs(r.week.saleDays - r.week.prevSaleDays) <= 1;
    const t = r.target;
    if (t && t.started && t.current && t.outlook) {
      const need = t.needPerWeek, pace = t.recentPerWeek;
      if (t.outlook === 'short' || t.outlook === 'below sales floor')
        add(100, 'bad', `${t.q} profit target is out of reach at this pace`,
          `${m(t.actual)} booked of ${m(t.profit)}. It needs ${m(need)} a week for the ${t.daysLeft} days left; the forecast is heading for ${m(t.projected)}` +
          (t.outlook === 'below sales floor' ? `, and sales for ${m(t.projectedSales)} against the ${m(t.salesFloor)} floor.` : '.'));
      else if (t.outlook === 'within reach')
        add(70, 'warn', `${t.q} profit target is within reach, not on track`, `${m(t.actual)} booked of ${m(t.profit)}; needs ${m(need)} a week, and the forecast lands on ${m(t.projected)} (up to ${m(t.high)}).`);
      else add(20, 'good', `${t.q} profit target is ${t.outlook}`, `${m(t.actual)} booked of ${m(t.profit)}; the forecast lands on ${m(t.projected)}.`);
    }
    if (c.profit < 0) add(90, 'bad', `The week lost ${m(-c.profit)}${so}`, `${m(c.revenue)} of sales on ${m(c.adSpend)} of ads; fixed costs were ${m(c.totalFC)}.`);
    if (!enough) return out.sort((a, b) => b.score - a.score).slice(0, MAX_FLAGS).map(({ level, title, detail }) => ({ level, title, detail }));
    if (r.plan && c.revenue < r.plan.pessimistic)
      add(85, 'bad', `Sales were ${Math.abs(d.plan).toFixed(0)}% under plan, below the pessimistic case`, `${m(c.revenue)} against ${m(r.plan.realistic)} planned (range ${m(r.plan.pessimistic)} to ${m(r.plan.optimistic)}).`);
    else if (r.plan && d.plan != null && d.plan <= -10)
      add(60, 'warn', `Sales were ${Math.abs(d.plan).toFixed(0)}% under plan`, `${m(c.revenue)} against ${m(r.plan.realistic)} planned; still inside the plan's range.`);
    else if (r.plan && c.revenue > r.plan.optimistic)
      add(40, 'good', `Sales beat the plan's optimistic case`, `${m(c.revenue)} against ${m(r.plan.realistic)} planned.`);
    if (r.planSpend && c.adSpend) {
      const share = c.adSpend / r.planSpend * 100;
      if (share < 75) add(65, 'warn', `Ad spend ran at ${share.toFixed(0)}% of plan`, `${m(c.adSpend)} against ${m(r.planSpend)} planned. The plan's sales assume the plan's spend.`);
      else if (share > 125) add(65, 'warn', `Ad spend ran at ${share.toFixed(0)}% of plan`, `${m(c.adSpend)} against ${m(r.planSpend)} planned.`);
    }
    const be = c.breakeven;
    if (be && be.zone === 'b') add(80, 'bad', 'Ads cost more than the week could carry', `Ads were ${be.mer.toFixed(1)}% of sales; contribution before ads was ${be.contrib.toFixed(1)}%.`);
    else if (be && be.zone === 'g' && be.headroom >= 10)
      add(35, 'good', 'Room to spend more on ads', `Ads were ${be.mer.toFixed(1)}% of sales against a ${be.full.toFixed(1)}% break-even: ${be.headroom.toFixed(0)} points of headroom.`);
    if (wow && d.prev.ncpa != null && d.prev.ncpa >= 20) add(55, 'warn', `Cost per new customer rose ${d.prev.ncpa.toFixed(0)}%`, `${m0(c.ncpa)} against ${m0(r.prev.ncpa)} the week before.`);
    if (wow && d.prev.cvr != null && d.prev.cvr <= -15) add(50, 'warn', `Conversion fell ${Math.abs(d.prev.cvr).toFixed(0)}%`, `${c.cvr.toFixed(2)}% of sessions ordered, against ${r.prev.cvr.toFixed(2)}% the week before.`);
    if (wow && d.prev.sessions != null && d.prev.sessions <= -20) add(45, 'warn', `Traffic fell ${Math.abs(d.prev.sessions).toFixed(0)}%`, `${C.numf(c.sessions)} sessions against ${C.numf(r.prev.sessions)} the week before.`);
    const s = r.site;
    if (s && siteBase && siteBase.errorsPer1k && s.errorsPer1k != null && s.errorsPer1k >= siteBase.errorsPer1k * 1.5 && s.errors >= 50)
      add(58, 'warn', 'Site errors are up', `${s.errorsPer1k.toFixed(0)} JavaScript errors per 1,000 page views, against ${siteBase.errorsPer1k.toFixed(0)} over the four weeks before.`);
    if (s && siteBase && siteBase.ragePer1k && s.ragePer1k != null && s.ragePer1k >= siteBase.ragePer1k * 1.5 && s.rageclicks >= 50)
      add(48, 'warn', 'Rage clicks are up', `${s.ragePer1k.toFixed(0)} per 1,000 page views, against ${siteBase.ragePer1k.toFixed(0)} over the four weeks before.`);
    return out.sort((a, b) => b.score - a.score).slice(0, MAX_FLAGS).map(({ level, title, detail }) => ({ level, title, detail }));
  }

  return { LAG, MAX_FLAGS, addDays, mondayOf, index, weeks, latestComplete, totals, site, meta, products, planFor, report, flags };
})();

if (typeof window !== 'undefined') window.DLweek = DLweek;
if (typeof module !== 'undefined' && module.exports) module.exports = DLweek;
