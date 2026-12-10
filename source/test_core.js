/* Unit tests for core.js — the shared period/aggregate/breakeven math.
   Run: node source/test_core.js   (exit 0 = all pass) */
const C = require('../core.js');

let pass = 0, fail = 0;
function ok(name, cond, got) {
  if (cond) { pass++; }
  else { fail++; console.log(`  ✗ ${name}` + (got !== undefined ? `  (got ${JSON.stringify(got)})` : '')); }
}
const near = (a, b, t = 0.01) => Math.abs(a - b) < t;

/* ---- periodSlices: the bug class (offset clamping + no negative-index slices) ---- */
// 181-day array 0..180 (like Jan1..Jun30), anchor = 180.
const daily = Array.from({ length: 181 }, (_, i) => ({ date: '2026-01-01', v: i }));
(() => {
  const s0 = C.periodSlices(daily, 180, 30, 0);
  ok('30D off0 → 30-day cur', s0.cur.length === 30, s0.cur.length);
  ok('30D off0 → 30-day prev', s0.prev.length === 30, s0.prev.length);

  const s1 = C.periodSlices(daily, 180, 30, 1);
  ok('30D off1 cur ends before off0', s1.cur[s1.cur.length-1].v === 150, s1.cur[s1.cur.length-1].v);

  // The exact bug: large off must clamp, never return a wrong-length or negative slice.
  const sBig = C.periodSlices(daily, 180, 30, 20);
  ok('30D off20 clamps off', sBig.off === 6, sBig.off);
  ok('30D off20 cur non-empty & ≤ P', sBig.cur.length >= 1 && sBig.cur.length <= 30, sBig.cur.length);
  ok('30D off20 cur NOT a giant slice', sBig.cur.length !== 152, sBig.cur.length);

  const s7 = C.periodSlices(daily, 180, 7, 999);
  ok('7D off999 clamps & valid', s7.cur.length >= 1 && s7.cur.length <= 7, s7.cur.length);

  const s90 = C.periodSlices(daily, 180, 90, 0);
  ok('90D off0 → 90 cur + 90 prev', s90.cur.length === 90 && s90.prev.length === 90, [s90.cur.length, s90.prev.length]);

  // At max offset the prior period may be empty — must be [] not a negative slice.
  const sMax = C.periodSlices(daily, 180, 30, 6);
  ok('30D max off prev is empty array', Array.isArray(sMax.prev) && sMax.prev.length === 0, sMax.prev.length);
})();

/* ---- aggregate: sums + recomputed rates, empty guard ---- */
(() => {
  ok('aggregate([]) → null', C.aggregate([]) === null);
  const rows = [
    { date: 'a', revenue: 100, revExGst: 90, orders: 4, newOrders: 3, items: 20, sessions: 200, metaNew: 10, metaTotal: 25, totalAds: 25, totalVC: 40, totalFC: 10, profit: 15 },
    { date: 'b', revenue: 300, revExGst: 270, orders: 6, newOrders: 3, items: 30, sessions: 300, metaNew: 20, metaTotal: 35, totalAds: 35, totalVC: 120, totalFC: 10, profit: 45 },
  ];
  const a = C.aggregate(rows);
  ok('sum revenue', a.revenue === 400, a.revenue);
  ok('sum orders', a.orders === 10, a.orders);
  ok('AOV = rev/orders', a.aov === 40, a.aov);
  ok('CVR = orders/sessions %', near(a.cvr, 10/500*100), a.cvr);
  ok('MER = ads/rev %', near(a.mer, 60/400*100), a.mer);
  ok('ROAS = rev/ads', near(a.roas, 400/60), a.roas);
  ok('date = last row', a.date === 'b', a.date);
})();

/* ---- breakeven: zone ⟺ profit sign; thresholds ---- */
(() => {
  // profitable day: MER below profit-breakeven → green
  const g = C.breakeven({ revenue: 16701.63, revExGst: 15370.54, totalVC: 8247.08, totalFC: 2374.37, mer: 26.28 });
  ok('breakeven full ~28.4%', near(g.full, 28.43, 0.1), g.full);
  ok('breakeven cash ~42.7%', near(g.contrib, 42.65, 0.1), g.contrib);
  ok('profitable → green', g.zone === 'g' && g.signal === 'Scale', g.zone);
  ok('headroom = full − mer', near(g.headroom, g.full - 26.28), g.headroom);

  // burning day: MER above cash breakeven → red
  const b = C.breakeven({ revenue: 9389, revExGst: 8560, totalVC: 4200, totalFC: 2374, mer: 64.7 });
  ok('burning → red / Pull back', b.zone === 'b' && b.signal === 'Pull back', b.zone);

  ok('breakeven zero-rev → null', C.breakeven({ revenue: 0 }) === null);
})();


/* ---- windowBaselines: the Pulse page's day-vs-history, over a window ---- */
(() => {
  const vals = Array.from({ length: 40 }, (_, i) => i);
  const flow = { vals };
  const one = C.windowBaselines(flow, 39, 1);
  ok('win1: y is the day itself', one.y === 39, one.y);
  ok('win1: b3 is the three days before', near(one.b3, 37), one.b3);
  ok('win1: b30 is the thirty before', near(one.b30, (9 + 38) / 2), one.b30);
  ok('win1: weekday baseline averages the same weekday in the prior 4 weeks', near(one.bwk, (32 + 25 + 18 + 11) / 4), one.bwk);
  const three = C.windowBaselines(flow, 39, 3);
  ok('win3: y is the mean of the window', near(three.y, 38), three.y);
  ok('win3: b3 sits before the window, not inside it', near(three.b3, 35), three.b3);
  ok('win3: weekday baseline is the same 3-day window in each prior week', near(three.bwk, (31 + 24 + 17 + 10) / 4), three.bwk);
  ok('win3: start index is reported', three.start === 37, three.start);
  const pooled = C.windowBaselines({ vals: [10, 20], dens: [100, 300] }, 1, 2);
  ok('rates pool by denominator, not as equals', near(pooled.y, 17.5), pooled.y);
  ok('and report the pooled denominator', pooled.den === 400, pooled.den);
  ok('a null day inside the window is skipped, not zero', near(C.windowBaselines({ vals: [10, null, 30] }, 2, 3).y, 20));
  ok('a window that runs off the start is null', C.windowBaselines(flow, 1, 3) === null);
  ok('too little history means no 30-day baseline', C.windowBaselines(flow, 5, 1).b30 === null);
})();

/* ---- the shop's day: AEST, no daylight saving ---- */
(() => {
  const t = new Date('2026-09-10T23:30:00Z');                       // 09:30 on the 11th in Brisbane
  ok('today in AEST rolls over before UTC does', C.todayAEST(t) === '2026-09-11', C.todayAEST(t));
  ok('previous day AEST is the shop\'s yesterday', C.previousDayAEST(t) === '2026-09-10', C.previousDayAEST(t));
  ok('...and does not roll early', C.previousDayAEST(new Date('2026-09-10T13:00:00Z')) === '2026-09-09');
  ok('January behaves like July — no daylight saving',
     C.todayAEST(new Date('2026-01-10T14:30:00Z')) === '2026-01-11' && C.todayAEST(new Date('2026-07-10T14:30:00Z')) === '2026-07-11');
})();

/* ---- shopifyFill: days the sheet has not been given yet ---- */
(() => {
  const sheet = [{ date: '2026-09-07', revenue: 11957.87 }, { date: '2026-09-08', revenue: 10905.13 }];
  const recent = [
    { date: '2026-09-07', total: 11957.87, net: 10394.06, orders: 50 },
    { date: '2026-09-08', total: 10905.13, net: 9617.52, orders: 39 },
    { date: '2026-09-09', total: 13734.31, net: 12059.13, orders: 38 },
    { date: '2026-09-10', total: 19499.28, net: 17119.07, orders: 58 },
    { date: '2026-09-11', total: 6061.67, net: 5216.99, orders: 21 },     // today, still trading
  ];
  const fill = C.shopifyFill(sheet, recent, '2026-09-11');
  ok('only full days after the sheet\'s last entry are filled', fill.map(r => r.date).join() === '2026-09-09,2026-09-10', fill.map(r => r.date));
  ok('today\'s partial day is never a day', !fill.some(r => r.date === '2026-09-11'));
  ok('revenue is Shopify total_sales — the figure the sheet itself carries', fill[0].revenue === 13734.31, fill[0].revenue);
  ok('orders come through', fill[1].orders === 58);
  ok('AOV is derived', near(fill[1].aov, 19499.28 / 58, 0.01), fill[1].aov);
  ok('the row is flagged provisional', fill[0].provisional === 'shopify');
  ok('and pending ad spend and profit, like any half-entered day', fill[0].pending.join() === 'adSpend,profit');
  ok('nothing the sheet adds is invented', fill[0].sessions == null && fill[0].totalAds == null && fill[0].profit == null);
  ok('a day the sheet already has is never overwritten', !fill.some(r => r.date === '2026-09-08'));
  ok('an empty Shopify answer fills nothing', C.shopifyFill(sheet, [], '2026-09-11').length === 0);
  ok('a day with no sales is not a day', C.shopifyFill(sheet, [{ date: '2026-09-09', total: 0, orders: 0 }], '2026-09-11').length === 0);
})();


/* ---- weeklyBuckets: a long window as its own weeks ---- */
(() => {
  const list = Array.from({ length: 20 }, (_, i) => ({ date: `2026-08-${String(i + 1).padStart(2, '0')}`, revenue: 100 * (i + 1), orders: 2, sessions: 50, revExGst: 90 * (i + 1), totalVC: 10, totalFC: 5, totalAds: 20 }));
  const w = C.weeklyBuckets(list);
  ok('20 days is three buckets', w.length === 3, w.length);
  ok('buckets start on the window\'s first day, not a calendar Monday', w[0].date === '2026-08-01' && w[1].date === '2026-08-08' && w[2].date === '2026-08-15', w.map(x => x.date));
  ok('flows are summed', w[0].revenue === 100 * (1 + 2 + 3 + 4 + 5 + 6 + 7), w[0].revenue);
  ok('ratios are recomputed, not averaged', near(w[0].cvr, 14 / 350 * 100), w[0].cvr);
  ok('the short last bucket says how many days it holds', w[2].days === 6 && w[0].days === 7, w.map(x => x.days));
  ok('each bucket carries a week-commencing label', /^w\/c 1 Aug$/.test(w[0].label), w[0].label);
  ok('an empty list is an empty set of weeks', C.weeklyBuckets([]).length === 0);
  const noF = C.weeklyBuckets(list.map(d => Object.assign({}, d, { fcRev: null })));
  ok('a field null on every day of the week stays null, not 0', noF[0].fcRev === null, noF[0].fcRev);
  const someF = C.weeklyBuckets(list.map((d, i) => Object.assign({}, d, { fcRev: i === 2 ? 500 : null })));
  ok('...but a field present on one day sums', someF[0].fcRev === 500, someF[0].fcRev);
})();

/* ---- period vocabulary --------------------------------------------------
   The labels always carried their unit; what differed was the SPELLING of a
   month — Region said "12 MO", Products said "12M", same concept, same board.
   The invariant worth pinning is that the two maps agree. */
ok('period: a month is spelled the same way in both maps',
   C.PERIOD_LABEL['12M'] === C.PERIOD_LABEL_MONTHS['12'], [C.PERIOD_LABEL['12M'], C.PERIOD_LABEL_MONTHS['12']]);
ok('period: days carry D', C.PERIOD_LABEL['3'] === '3D' && C.PERIOD_LABEL['90'] === '90D');
ok('period: the same digits under a monthly source carry M',
   C.PERIOD_LABEL_MONTHS['3'] === '3M', C.PERIOD_LABEL_MONTHS['3']);
ok('period: 3D and 3M are never the same string', C.PERIOD_LABEL['3'] !== C.PERIOD_LABEL_MONTHS['3']);
/* Spend vs Revenue measures in whole weeks, so it gets a third map rather than
   a '13' that could be read as days on the page next door. */
ok('period: the same digits under a weekly source carry W',
   C.PERIOD_LABEL_WEEKS['13'] === '13W' && C.PERIOD_LABEL_WEEKS['52'] === '52W',
   [C.PERIOD_LABEL_WEEKS['13'], C.PERIOD_LABEL_WEEKS['52']]);
ok('period: 13D and 13W are never the same string', C.PERIOD_LABEL['14'] !== C.PERIOD_LABEL_WEEKS['13']);
ok('period: every weekly label names its unit or is a named period',
   Object.entries(C.PERIOD_LABEL_WEEKS).every(([k, v]) => /^\d+$/.test(k) ? /W$/.test(v) : v === k),
   C.PERIOD_LABEL_WEEKS);
ok('period: named periods pass through unchanged',
   C.PERIOD_LABEL.MTD === 'MTD' && C.PERIOD_LABEL.FYTD === 'FYTD' && C.PERIOD_LABEL.YTD === 'YTD');
ok('period: no label is a bare number', Object.values(C.PERIOD_LABEL)
   .concat(Object.values(C.PERIOD_LABEL_MONTHS), Object.values(C.PERIOD_LABEL_WEEKS))
   .every(v => !/^\d+$/.test(v)));

/* ---- page shell ---------------------------------------------------------
   The nav was byte-identical in all eight page files, so a renamed tab meant
   eight edits. One list now, and the active tab comes from the path. */
const tabs = h => (h.match(/<a href="[^"]+"(?: class="active")?(?: aria-current="page")?>/g) || []).length;
ok('navHtml: seven tabs, one per group', tabs(C.navHtml('/week.html')) === C.NAV_GROUPS.length && C.NAV_GROUPS.length === 7, tabs(C.navHtml('/week.html')));
ok('navHtml: marks exactly one tab active',
   (C.navHtml('/region.html').match(/class="active"/g) || []).length === 1);
ok('navHtml: a page inside a group lights its group, which links to the group\'s first page',
   /<a href="products.html" class="active">Sales<\/a>/.test(C.navHtml('/region.html')));
ok('navHtml: the active group shows its pages as sub-tabs, the current one marked',
   /<span class="subnav"><a href="products.html" class="sub">Products<\/a><a href="region.html" class="sub on" aria-current="page">Region<\/a><\/span>/.test(C.navHtml('/region.html')));
ok('navHtml: only the active group is opened', (C.navHtml('/region.html').match(/class="subnav"/g) || []).length === 1 && !/subnav/.test(C.navHtml('/week.html')));
ok('navHtml: a single-page group has no sub-tabs and carries aria-current itself',
   /<a href="meta.html" class="active" aria-current="page">Meta Ads<\/a>/.test(C.navHtml('/meta.html')));
ok('navHtml: the site root is Today → Daily Ops', /<a href="index.html" class="active">Today<\/a>/.test(C.navHtml('/')) && /href="index.html" class="sub on"/.test(C.navHtml('/')));
ok('navHtml: a query string does not break the match',
   /href="region.html" class="sub on"/.test(C.navHtml('/region.html?v=2')));
ok('navHtml: an unknown path marks nothing active rather than guessing',
   (C.navHtml('/nope.html').match(/class="active"/g) || []) .length === 0);
ok('navHtml: exactly one aria-current, on the page itself', (C.navHtml('/daily.html').match(/aria-current="page"/g) || []).length === 1 && /href="daily.html" class="sub on" aria-current="page"/.test(C.navHtml('/daily.html')));
/* GPAM tracked the old bonus base. Its address still works; the bar no longer
   offers it, and being on it lights nothing. */
ok('nav: a retired page is out of the bar but still on disk',
   C.NAV_RETIRED.every(r => !C.NAV.some(n => n[0] === r[0]) && require('fs').existsSync(require('path').join(__dirname, '..', r[0])))
   && (C.navHtml('/gpam.html').match(/class="active"/g) || []).length === 0);
ok('nav: every page in the bar exists', C.NAV.every(n => require('fs').existsSync(require('path').join(__dirname, '..', n[0]))), C.NAV.map(n => n[0]));
/* Spend vs Revenue is the marketing pair's second page and sits beside Meta Ads;
   the order is part of the design, not an accident of the list. */
ok('nav: Spend vs Rev sits immediately before Meta Ads',
   C.NAV.findIndex(n => n[0] === 'spend.html') === C.NAV.findIndex(n => n[0] === 'meta.html') - 1,
   C.NAV.map(n => n[0]));
ok('nav: every page is listed once and has a label',
   new Set(C.NAV.map(n => n[0])).size === C.NAV.length && C.NAV.every(n => n[1] && n[1].trim()));

/* ---- formatters ---------------------------------------------------------
   One implementation for eight pages. The negative case is the reason: four
   pages built the compact string from the signed number and rendered "$-1.2K",
   dollar sign ahead of the minus. */
ok('money: compact by default', C.money(3754321) === '$3.75M', C.money(3754321));
ok('money: thousands keep a decimal under 10k', C.money(1234) === '$1.2K', C.money(1234));
ok('money: and lose it above', C.money(13855) === '$14K', C.money(13855));
ok('money: a negative puts the minus BEFORE the dollar', C.money(-1234) === '-$1.2K', C.money(-1234));
ok('money: negative millions too', C.money(-3754321) === '-$3.75M', C.money(-3754321));
ok('money: full form groups thousands', C.money(1234, false) === '$1,234', C.money(1234, false));
ok('money: full form negative', C.money(-1234, false) === '-$1,234', C.money(-1234, false));
ok('money: under a thousand', C.money(-699) === '-$699', C.money(-699));
ok('money: nothing is an em dash, not NaN', C.money(null) === '\u2014' && C.money(NaN) === '\u2014');
ok('pct: one decimal by default', C.pct(20.24) === '20.2%');
ok('pct: decimals are settable', C.pct(20.24, 0) === '20%');
ok('pct: a level carries no sign', C.pct(2.4) === '2.4%');
/* pctSigned is a DIFFERENT job — a delta. Merging the two would have changed
   every signed figure on the forecast page. */
ok('pctSigned: a positive delta gets a plus', C.pctSigned(2.4) === '+2.4%');
ok('pctSigned: a negative keeps its own minus', C.pctSigned(-2.4) === '-2.4%');
ok('pctSigned: zero gets no plus', C.pctSigned(0) === '0.0%', C.pctSigned(0));
ok('numf: groups thousands', C.numf(13855) === '13,855');
ok('esc: escapes the four that matter', C.esc('<a href="x">&</a>') === '&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;');
ok('esc: null is empty, not the word null', C.esc(null) === '' && C.esc(undefined) === '');

/* ---- snapshot age -------------------------------------------------------
   The committed fallbacks are the board's last line of defence, and one of them
   (region_data.js) sat 81 days stale behind a hard-coded asOf while every page
   rendered it as current. These pin the contract that makes that impossible. */
const SA = (m, t) => C.snapshotAge(m, t);
ok('snapshotAge: within budget is fresh', SA({ asOf: '2026-09-20' }, '2026-09-21').level === 'fresh');
ok('snapshotAge: a few days on is aging', SA({ asOf: '2026-09-16' }, '2026-09-21').level === 'aging');
ok('snapshotAge: past the budget is stale', SA({ asOf: '2026-07-02' }, '2026-09-21').level === 'stale');
ok('snapshotAge: counts the days exactly', SA({ asOf: '2026-07-02' }, '2026-09-21').days === 81,
   SA({ asOf: '2026-07-02' }, '2026-09-21').days);
ok('snapshotAge: a snapshot that declares no date is unknown, not fresh',
   SA({ source: 'x' }, '2026-09-21').level === 'unknown');
ok('snapshotAge: junk in asOf is unknown, not NaN days',
   SA({ asOf: 'sometime' }, '2026-09-21').level === 'unknown');
ok('snapshotAge: static by design is never stale', SA({ static: true }, '2026-09-21').level === 'static');
/* Snapshots name their build date four different ways; a file must not look
   ageless merely because it said builtOn instead of asOf. */
ok('snapshotAge: reads builtOn', SA({ builtOn: '2026-09-11' }, '2026-09-21').days === 10);
ok('snapshotAge: reads builtAt', SA({ builtAt: '2026-09-11T03:00:00Z' }, '2026-09-21').days === 10);
ok('snapshotAge: reads snapshotDate', SA({ snapshotDate: '2026-09-11' }, '2026-09-21').days === 10);
ok('snapshotAge: asOf wins over the others', SA({ asOf: '2026-09-20', builtOn: '2026-01-01' }, '2026-09-21').days === 1);
ok('snapshotAge: a snapshot from today reads today', SA({ asOf: '2026-09-21' }, '2026-09-21').label === 'today');
/* A per-snapshot budget so the chip on the page and the gate in CI cannot
   disagree: products_history is topped up live and earns 21 days. */
ok('snapshotAge: a longer budget keeps a 10-day file out of stale',
   C.snapshotAge({ builtOn: '2026-09-11' }, '2026-09-21', 21).level === 'aging');
ok('snapshotAge: the default budget calls the same file stale',
   C.snapshotAge({ builtOn: '2026-09-11' }, '2026-09-21').level === 'stale');
ok('snapshotAge: past a custom budget is stale',
   C.snapshotAge({ asOf: '2026-08-01' }, '2026-09-21', 21).level === 'stale');

console.log(`\ncore.js: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
