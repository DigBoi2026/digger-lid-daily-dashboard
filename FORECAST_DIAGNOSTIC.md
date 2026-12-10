# Forecast diagnostic — v4 (29 Oct 2026)

**v4** adds a spend-led planning model (`forecast_simple.js`, section 8) after the v3 engine over-forecast October by 22%. It plans BFCM 2026 and Nov–Jan. The Forecast page still runs the v3 engine (`forecast.js`); sections 1–7 describe that engine and stand as written. Rollback point for v4: `a1a5fa1`, `main` before the merge. v4 adds files and changes no page, so reverting the merge commit removes it cleanly.

Rollback point for v3: branch `rollback/v2` (commit `0c58d8d`). `git checkout rollback/v2` restores the three-lens board exactly as it was before the v3 pass.

Everything below is measured by walk-forward backtest on the real 2025 + 2026 books: rewind to a past date, forget everything after it, refit, forecast, compare. Origins every 7 days; 18 with a prior year to lean on, more without. "MAPE" is mean absolute percentage error over the horizon total; "bias" is the signed mean (negative = under-forecast). Re-run any time with `node source/ablate_forecast.js`.

## 1. Is the model too complicated?

No — but one part of it was decoration, and it is gone. Each component removed in turn (P&L revenue, MAPE at 30 / 60 / 90 days, bias in brackets):

| Configuration | 30d | 60d | 90d | verdict |
|---|---|---|---|---|
| naive: trailing 28-day mean | 36.6% (+4) | 36.2% (−13) | 31.5% (−31) | baseline |
| seasonal naive: last year × YoY | 13.6% (−9) | 18.6% (−14) | 24.0% (−23) | baseline |
| **full model** | **12.2% (−7)** | **11.3% (−10)** | **16.2% (−14)** | |
| − month index | 20.4% | 25.7% | 23.3% | essential (−8 to −14 pts) |
| − prior-year blend | 20.7% | 13.5% | 19.1% | essential (−3 to −8 pts) |
| − shape-mode level (plain trailing) | 13.0% | 14.4% | 18.6% | earns 1–3 pts |
| − day-of-week index | 12.6% | 11.9% | 16.8% | small, cheap, kept |
| − growth trend (level flat) | 12.4% | 11.7% | 16.6% | earns 0.2–0.4 pts |
| − prior-year smoothing (±0 / ±1 / ±7) | 12.3% | 11.3% | 16.2% | inert |
| level window 14 / 21 / 42 / 56 d | 13.1 / 13.3 / 11.3 / 11.1 | 11.5 / 10.8 / 14.5 / 14.4 | 16.0 / 17.0 / 18.7 / 20.0 | 28 is the right compromise |
| prior weight fixed 0.3 / 0.5 / 0.65 / 0.8 | 15.5 / 12.8 / 11.7 / 11.8 | 11.3 / 11.7 / 13.7 / 15.6 | 16.7 / 16.9 / 19.0 / 21.1 | the decaying schedule beats every fixed value |
| with declared sale periods | 10.6% (−6) | 11.2% (−9) | 16.0% (−14) | declare them |

**What changed.** The old drift — a 28-over-28 ratio of the level against a month earlier, clamped to the best YoY month ever — scored *worse* than holding the level flat (12.7% vs 12.4%). Forty lines of careful reasoning that earned nothing, because a month-over-month ratio on a business with two giant months a year is mostly noise about which side of June you are standing on. It is replaced by the measured annual growth rate applied as a trend, g^(k/365): the same idea over a window long enough to mean something. 12.7 → 12.2 at 30 days, and the clamp is gone.

**What stays.** Season, the prior-year blend and the shape-mode level are each worth 1–14 points and none can be removed. The model is four multiplications and a blend; the ablation says every one of them is doing work.

## 2. The systematic under-forecast, and why there is no fudge factor

Every configuration under-forecasts by 7–14%. A single ×1.10 would "fix" the average and would be wrong, because per-origin the miss is not uniform:

| origins | 30-day error | cause |
|---|---|---|
| Jan 2026 | −18% to −23% | no whole-month pair yet, growth unmeasured |
| Feb–Mar 2026 | +3% to +21% | over-forecast off a strong January |
| Apr–May 2026 | −18% to −36% | the April step-up: nothing in history predicted it |
| Jun–Jul 2026 | −12% to +19% | EOFY, well handled |
| Aug 2026 | −22% to −24% | the undeclared Father's Day promotion |

Two structural events, not a constant. The remedy for August is on the page already (declare the sale period: 30-day error 12.2% → 10.6%). The April step-up is a genuine change in the business and no model reading the past can see it coming — that is what the optimistic scenario is for, and the three scenarios now sit on one ladder: flat / median rate / best month, bracketing the truth at −16% / −7% / −1% bias.

## 3. Shopify's new-vs-returning: yes, and the earlier conclusion was wrong

The previous pass concluded Shopify had no revenue split by customer type. It does. The dimension is `new_or_returning_customer` (asking for `customer_type` returns "column not found", which is how the mistake was made). Verified against the sheet: Shopify's daily `new_customers` equals the sheet's *New Customer Orders* on every day checked.

Last 90 days: New $1.17M / 4,734 orders (AOV $248); Returning $406K / 1,512 orders (AOV $270). Returning customers spend 9% more per order — so the "equal AOV" assumption the order-count lens would have rested on was wrong by 9%, and is no longer needed.

The customers lens now forecasts **revenue** per type from Shopify, with order counts and implied AOV on each tile. Measured: New ±29%, Returning ±21% at 30 days, bias within ±3%. The order counts tie to the sheet; the dollars are Shopify net sales (ex GST, net of refunds) and do not tie to the P&L — the tile says so.

## 4. Product-level forecast: built, with measured limits

`?dataset=productsDaily` pulls two years of daily net sales for the top six products by trailing-year sales, and everything else as the residual. Dense per-product series (`WHERE product_title = X GROUP BY day`), never the sparse grouped grid. Measured at 30 days:

| series | 2-yr net sales | 30d error | note |
|---|---|---|---|
| KAJO Grease Packs | $2.63M | ±23% (−2) | forecastable |
| Battery Grease Gun KAJO Adapter | $556K | ±22% (−2) | forecastable |
| Everything else | $1.42M | ±24% (−1) | forecastable |
| Pro Excavator Enclosure | $1.48M | ±40% (+25) | high-ticket, lumpy: BFCM/EOFY spikes dominate |
| 1.7 Tonne Excavator Cover | $431K | ±40% (+21) | same shape |
| DiggerShield Kit | $377K | ±54% (+33) | 155 orders a year — "scale, not a forecast" |
| PRO Mat | $729K | ±54% (−26), cold-start | launched Oct 2025: no prior year yet |

PRO Mat found three engine faults that would have hit any product launched inside the window:

1. Its 2025 months {Oct, Nov, Dec} and 2026 months {Jan…Aug} share no month, so the joint year/month fit was **unidentifiable** and read the launch as an 11× November. First result on screen: **$54M for the quarter.** The fit now keeps only the connected block of the panel.
2. Its pre-launch trickle ($597 in Aug 2025) made August-over-August read ×263 as growth. A month under a tenth of the series' own daily rate is not trading, in either fit.
3. One year of a launched product cannot separate its ramp from its months ($32K Jan → $157K Aug read as an August ×2.5 "season", deflating its own run rate). A series launched inside the data gets a flat index until a month repeats. A series already trading on day one — the P&L itself in 2025 — keeps its one-year shape, which is worth 16 points of cold-start error (43% → 27%).

Dense series are unchanged to the decimal by all three.

## 5. Per-lens accuracy, as shown on the page

Each lens is now backtested on **its own series**, and the error cell names the worst one. Reusing revenue's ±12% under another lens would have understated the returning-customer error by 2.4×.

| lens | best series | worst series |
|---|---|---|
| Total (P&L) | ±12% at 30d, ±16% at 90d | — |
| Customers | Returning ±21% | New ±29% |
| Countries | Australia ±24% (90% of sales) | New Zealand ±156% — scale, not a forecast |
| Products | Adapter ±22% | DiggerShield ±54%; PRO Mat ±54% with no prior year |

Countries are the one lens the model cannot carry: New Zealand and rest-of-world are 1–6% of sales, trade on a third of days, and have swung quarter to quarter. Their tiles drop the year-on-year arrow and show the measured error instead. Australia is 90% of the money and is forecastable.

## 6. Recommendations left open

- **Declare Father's Day every year** in *Sale periods & modifiers*. It is the single largest avoidable error (August −24%).
- **Fill the workbook's Country 2/3/4 columns** if a country forecast that ties to the P&L and carries profit matters. Until then the country lens is Shopify's measure and says so.
- **Leave New Zealand and DiggerShield as scale, not forecast.** No model on 268 or 155 selling days a year will do better than ±50%, and a tighter-looking number would be a lie.
- **Do not add a calibration constant.** The −7% bias is two events, not a drift, and the optimistic scenario already carries the upside case at −1% bias.

## 7. Using the forecast to set a target (FY27 bonus plan, Oct 2026)

The dashboard still carries no calibration constant (section 6). A *target* set off the forecast is a different job, and for the FY27 Head of Growth bonus plan the realistic case was lifted for the measured under-forecast (−12.1% at 60 days, Oct 2026 backtest). Two rules, learned by getting the first one wrong:

- **Lift revenue and GPAM only, never profit.** Lifted profit = lift × GPAM − below-the-line, with lift = 1 / (1 − 0.121). Multiplying profit by the lift also scales fixed costs, which do not grow with sales; on FY27 it understated plan profit by about $99K ($510,338 instead of $609,445).
- **Lift only the days not yet traded.** Banked quarters stay at actuals.

Resulting FY27 plan: revenue $8,724,883, profit $609,445, below-the-line budget $978,842 — 69% of the way from the realistic to the optimistic case on revenue. The plan itself lives in the Claude Docs document "FY27 Bonus Plan — Head of Growth".

## 8. The seasonal engine misread October; a spend-led model (28 Oct 2026)

**What happened.** Rebuilt as of 25 Sep 2026, the engine forecast the next 30 days at $605,683; actual was $496,171 (+22%, and 10% below even the pessimistic case). Revenue had been flat at ~$16.6K a day since August, with ad spend flat at ~$5K a day. Last October spend rose 80% on September and revenue 64%; the engine's one-year month index read that as October demand. Year-on-year revenue has tracked year-on-year spend every month (Aug ×2.02 / ×2.25, Sep ×2.37 / ×2.65, Oct ×1.45 / ×1.38). The realistic FY27 forecast fell from $7.83M to $6.83M ex GST between 8 and 25 Oct as flat October was read as falling demand.

**The model.** `forecast_simple.js`: revenue for a period = the same days last year (364 days back, so weekdays, Father's Day and Black Friday line up) × today's 28-day year-on-year revenue growth × (planned spend growth ÷ today's spend growth). Elasticity e = 1 tested best (0.5: 11.5%, 1.25: 10.9% at 30 days), so this is planned spend × today's MER × last year's change in MER. Profit by the sheet's identity, with the 90-day contribution rate and the latest day's fixed cost.

| from every day, 25 May – 25 Sep 2026 origins | 30d | 60d | 90d |
|---|---|---|---|
| seasonal engine | 12.9% (−8) | 10.7% (−10) | 9.6% (−9) |
| spend-led, e = 1 | 9.1% (−4) | 9.4% (−8) | 11.1% (−10) |
| spend-led without spend (e = 0) | 17.9% | 15.0% | 14.4% |

Weekly origins are not enough to rank these: 8.1% or 9.7% at 30 days depending only on the starting weekday. The spend-led model is far better since July (6–8% against 10–24%), worse around EOFY (ran 11–17% low) and slightly worse at 90 days. It needs a spend plan, it is measured with the spend that was actually spent, and it has never been backtested through BFCM.

**Dropped, because the ablation measured them at or near zero:** prior-year smoothing (0.0 pts), the event-scaling threshold (0.0), day-of-week (0.2–0.6 pts, and whole-week windows cancel it), the growth trend (today's YoY ratio is one), shape-mode level, observed ceiling, the monthly ad-rate index (spend is now an input). The fitted Father's Day modifier is unnecessary under 364-day alignment; only a sale whose dates change is declared (`saleMap`: BFCM 2026 moves to hype 17–18 Nov, sale 19 Nov – Tue 1 Dec, per the BFCM 2026 Sale Plan).

**Scenarios lean cautious (29 Oct 2026, at Matthew's request).** Realistic assumes spend above trend works at e = 0.75; the backtest's e = 1 was measured on spend within about 1.5× of trend, and the BFCM budget sits at 1.35×. Pessimistic takes the 95th-percentile backtest miss (actual = forecast / 1.147), e = 0.5 above trend, and the Scale planner's 44.2% sale-order margin on sale days (2025's sale held its margin, so only this case takes it). Optimistic takes the 10th-percentile miss and e = 1. A spend cut below trend costs its full share in every case. Realistic was already conservative against the median miss (−6%), so it now sits further below where the backtest centres.

**Readiness checks (29 Oct 2026).** Out of sample (bands fitted on May–Jul origins, tested on 56 Aug–Sep origins): no actual fell below pessimistic, one rose above optimistic, and 73% beat realistic. Hindcast from a week before each 2026 sale with actual spend: EOFY came in 12% above realistic and Father's Day 25% above (near optimistic). Monte Carlo over the backtest misses, elasticity 0.5–1, the post-CM day at 1–2 middle days and sale margin 44.2–47.3%: realistic Nov–Jan revenue sits at the 29th percentile, pessimistic at the 2nd, optimistic at the 95th; P(sale ≥ $990K) 92%, P(Nov–Jan loss) 0.8%, P(December loss) 97%. The report adds actuals to the forecast as the data moves through November (`source/test_forecast_simple_report.js`).

**The forecast as merged (data to 25 Oct 2026).** Inputs:

- Sale dates from the BFCM 2026 Sale Plan: hype 17–18 Nov, sale 19 Nov – 1 Dec.
- $230K across hype and sale.
- $5,034 a day before the hype, $4,149 in December and $2,108 in January.
- Grease is excluded from the discount but assumed to sell at last year's volume. Stock is not capped.

Revenue includes GST:

| | Ad spend | Pessimistic | Realistic | Optimistic |
|---|---|---|---|---|
| Nov 2026 revenue / profit | $293K | $1.04M / $93K | $1.27M / $229K | $1.58M / $375K |
| Dec 2026 | $142K | $326K / −$73K | $393K / −$40K | $462K / −$7K |
| Jan 2027 | $65K | $307K / −$4K | $352K / $17K | $410K / $45K |
| Hype + sale, 17 Nov – 1 Dec | $230K | $888K / $122K | $1.12M / $258K | $1.40M / $394K |

**Status.**

- **Done:**
  - the model, with cautious scenarios;
  - BFCM 2026 dates;
  - the report, which stays correct as the data moves through November;
  - 57 tests in `npm test`, ahead of `test_forecast.js`.
- **Open:**
  - The Forecast page now runs this model, rolled forward daily (`lib/forecast_live.js`, Dec 2026); `forecast.js` remains for GPAM, the watchdog and the export.
  - Four of `test_forecast.js`'s real-data assertions were already failing on the 28 Oct data before this change.
  - BFCM has never been backtested.
  - The FY27 bonus-plan targets were set off the v3 engine plus a 12.1% lift, and need rebasing.
  - After BFCM, compare the sale's actuals with the three cases above.

Run the Nov–Jan forecast: `node source/forecast_simple_report.js [--sale-spend 230000] [--trim 0.15]`.

**Plan page (4 Nov 2026).** `plan.html` shows the month-end forecast on the board (October results, the October scorecard, Nov–Jan and FY27 by case, how the model works) and paces the month in progress against it from live data. October, forecast on 30 Sep: the old engine +24% ($658K against $530K, assuming $246K of spend where $158K was spent), the spend-led model −19% at realistic and −3% at optimistic. Reforecast monthly, in the first week after the books close: `npm run plan -- --from <last day of the month>`; `check_snapshots.js` flags the page after 40 days.
