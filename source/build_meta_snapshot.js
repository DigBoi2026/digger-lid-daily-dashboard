#!/usr/bin/env node
/* build_meta_snapshot.js — the Meta Ads page's committed fallback, with DAILY detail.

   The page's first choice is the live route (/api/meta), which needs a Meta
   token in Vercel. Until that exists the page reads meta_snapshot.js, and a
   snapshot of 90-day totals cannot answer "what happened this week". So the
   snapshot now carries one row per ad set per day — the same grain the live
   route serves — and the page runs every window, comparison and rule from it.

   INPUT. One or more JSON files of daily ad-set insights, in either shape:
     · a Meta connector result:  { ad_entities: "[{date_start, id, name,
       campaign_name, amount_spent:{value}, impressions, landing_page_view,
       omni_add_to_cart, omni_purchase, omni_purchase_values:{value}}, …]" }
     · already-flat rows:        [{ date, campaign, adset, spend, impressions,
       lpv, atc, purchases, revenue }, …]
   Pull level=adset, time_increment=1, by ad-set id, in 30-day slices.

   OUTPUT. meta_snapshot.js:
     meta     source, account, since, until, asOf, totals (the reconciliation)
     adsets   [[campaign, adset], …]                      names, once each
     days     [[dayIndex, adsetIndex, spend, impressions, lpv, atc, purchases, revenue], …]
     rows     tier × line totals over the whole pull      (the old shape, kept)
     crossPurchase                                         carried over unchanged

   Names are NOT classified here: the page maps name → line × stage on load
   (lib/meta_bench.js), so a rule fixed there re-reads the whole snapshot.

   Run: node source/build_meta_snapshot.js --account 285154215 pull1.json pull2.json …
        add --expect-spend 499362.56 to fail unless the rows reconcile to the
        account total (within 0.1%). */
'use strict';
const fs = require('fs');
const path = require('path');
const DLmeta = require('../lib/meta_bench.js');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'meta_snapshot.js');
const num = v => v == null ? 0 : (typeof v === 'object' ? +v.value || 0 : +v || 0);
const r2 = n => Math.round(n * 100) / 100;
const dayMs = 86400000;
const toDay = iso => Date.parse(iso + 'T00:00:00Z') / dayMs;

/* Either input shape → flat rows. */
function readRows(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  let list = Array.isArray(raw) ? raw : raw.ad_entities;
  if (typeof list === 'string') list = JSON.parse(list);
  if (!Array.isArray(list)) throw new Error(`${file}: no rows found`);
  return list.map(r => r.date_start !== undefined ? {
    date: r.date_start, campaign: r.campaign_name || '', adset: r.name || '',
    spend: num(r.amount_spent), impressions: num(r.impressions), lpv: num(r.landing_page_view),
    atc: num(r.omni_add_to_cart), purchases: num(r.omni_purchase), revenue: num(r.omni_purchase_values),
  } : r);
}

function build(rows, opts) {
  opts = opts || {};
  rows = rows.filter(r => r.date && (r.spend || r.impressions || r.lpv || r.atc || r.purchases || r.revenue));
  if (!rows.length) throw new Error('no rows with activity');
  /* The same ad set on the same day twice means two pulls overlapped; adding
     them would double the day, so it is an error rather than a guess. */
  const seen = new Set();
  rows.forEach(r => { const k = r.date + '\u0001' + r.campaign + '\u0001' + r.adset; if (seen.has(k)) throw new Error(`duplicate row: ${r.date} · ${r.adset}`); seen.add(k); });
  const since = rows.reduce((a, r) => r.date < a ? r.date : a, '9999'), until = rows.reduce((a, r) => r.date > a ? r.date : a, '');
  const span = toDay(until) - toDay(since) + 1;
  const have = new Set(rows.map(r => r.date)).size;
  if (have !== span) throw new Error(`pull has gaps: ${have} days of data across a ${span}-day span`);

  const index = new Map(), adsets = [];
  const idx = r => { const k = r.campaign + '\u0001' + r.adset; if (!index.has(k)) { index.set(k, adsets.length); adsets.push([r.campaign, r.adset]); } return index.get(k); };
  rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : b.spend - a.spend);
  const days = rows.map(r => [toDay(r.date) - toDay(since), idx(r), r2(r.spend), r.impressions, r.lpv, r.atc, r.purchases, r2(r.revenue)]);

  const sum = k => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const totals = { spend: r2(sum('spend')), impressions: sum('impressions'), lpv: sum('lpv'), atc: sum('atc'), purchases: sum('purchases'), revenue: r2(sum('revenue')) };

  /* Tier × line over the whole pull — the shape the page read before it had
     daily rows, kept for anything still reading it. */
  const groups = {};
  rows.forEach(r => {
    const c = DLmeta.classify([r.campaign, r.adset].filter(Boolean).join(' · '));
    const g = groups[c.tier + '|' + c.line] || (groups[c.tier + '|' + c.line] = { tier: c.tier, line: c.line, impressions: 0, lpv: 0, atc: 0, purchases: 0, spend: 0, revenue: 0 });
    ['impressions', 'lpv', 'atc', 'purchases', 'spend', 'revenue'].forEach(k => { g[k] += r[k] || 0; });
  });
  const tierRows = Object.values(groups).map(g => Object.assign(g, { spend: r2(g.spend), revenue: r2(g.revenue) })).sort((a, b) => b.spend - a.spend);

  const nice = iso => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][m - 1]} ${y}`; };
  return {
    meta: {
      source: 'Meta Ads Manager · daily by ad set, pulled through the Meta connector',
      account: opts.account || null, window: `${span} days to ${nice(until)}`, since, until, asOf: until, currency: 'AUD',
      days: span, adsets: adsets.length, rowCount: days.length, totals,
      note: 'A dated pull, not a live feed: it stops at the date shown. Set META_ACCESS_TOKEN and META_AD_ACCOUNT_ID in Vercel for a daily refresh.',
    },
    adsets, days, rows: tierRows,
  };
}

function write(snap, crossPurchase) {
  const out = Object.assign({}, snap, { crossPurchase });
  const head = '// Meta daily pull by ad set (source/build_meta_snapshot.js) + 12-month cross-purchase matrix (ColdStart v5.2). Do not hand-edit.\n'
             + '// Fallback for the Meta Ads page when the live Meta connection is not configured.\n';
  fs.writeFileSync(OUT, head + 'window.DL_META_SNAPSHOT = ' + JSON.stringify(out) + ';\n');
}

/* The cross-purchase matrix is framework data, not a Meta pull: carried over
   from the snapshot already on disk. */
function existingCrossPurchase() {
  const w = {}; new Function('window', fs.readFileSync(OUT, 'utf8'))(w);
  return w.DL_META_SNAPSHOT && w.DL_META_SNAPSHOT.crossPurchase;
}

if (require.main === module) {
  const args = process.argv.slice(2), files = [], opts = {};
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--account') opts.account = args[++i];
    else if (args[i] === '--expect-spend') opts.expectSpend = +args[++i];
    else files.push(args[i]);
  }
  if (!files.length) { console.error('usage: node source/build_meta_snapshot.js [--account ID] [--expect-spend N] pull.json …'); process.exit(2); }
  const snap = build(files.flatMap(readRows), opts);
  if (opts.expectSpend) {
    const off = Math.abs(snap.meta.totals.spend - opts.expectSpend) / opts.expectSpend;
    if (off > 0.001) { console.error(`spend ${snap.meta.totals.spend} does not reconcile to the account total ${opts.expectSpend} (${(off * 100).toFixed(2)}% off)`); process.exit(1); }
  }
  const cross = existingCrossPurchase();
  if (!cross) { console.error('existing meta_snapshot.js has no crossPurchase block to carry over'); process.exit(1); }
  write(snap, cross);
  const t = snap.meta.totals;
  console.log(`meta_snapshot.js · ${snap.meta.since} → ${snap.meta.until} · ${snap.meta.adsets} ad sets · ${snap.meta.rowCount} ad-set days · spend $${t.spend.toLocaleString()} · ${t.purchases} purchases · revenue $${t.revenue.toLocaleString()}`);
}

module.exports = { build, readRows };
