# Token Radar v5

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![make.fun · rank](https://make.fun/badge/token-radar-01/Abdududu/token-radar-01-v5/rank.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![make.fun · reward](https://make.fun/badge/token-radar-01/Abdududu/token-radar-01-v5/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A pre-token launch radar: it ranks 198 protocols that record no token by
**implied value = launch value × launch odds**, both stages fitted from the
sealed snapshot itself — no hardcoded protocol names, no hardcoded prices.

## The model

**Launch value** — fitted from 128 tokened comparables in the snapshot:
size curve (log market cap on log TVL, slope clamped to [0.3280, 0.4001]),
category median market-cap/TVL shrunk to the global median (k = 2, at least
5 comparables or the global median), a momentum factor from the 7-day
change (weight 0.3343, clamped to [0.8447, 1.4457]) and a maturity factor
for how long the protocol has gone without a token.

**Launch odds** — a logistic fit on 383 dated peers, predicting whether a
protocol launches a token within 2 years of its listing, from age, size
and 7-day growth. Growth is clamped to [−60, 120] — the same clamp as the
value model — which fixes v4's bug where one row (change +4448%) scored
odds of exactly 0.000. In v5 no row has odds of 0.

**Farm economics** — every row prices the launch bet alone at a $5,000
ticket, a 5% drop share and a 26-week horizon: expected drop minus bridge
and gas fees minus T-bill forgone. FARM if the net is at least $25/hour,
MARGINAL if it is positive but below that, SKIP if it is not. Farming
yield is shown in the budget step and is never counted in the verdict,
because it is earned whether or not a token launches.

## What v5 changes from v4

- Value parameters from a widened 200-trial sweep: the best-mean set
  (exp [0.3280, 0.4001], k_shrink 2, min_comp 5, mom_w 0.3343,
  mom [0.8447, 1.4457], maturity on). It wins both walk-forwards against
  v4 (wf02 +0.0326, wf11 +0.0364 held-out log-MAE) and improves mean
  held-out log-MAE 1.5393 → 1.5345.
- Odds use the B-clamp (growth clamped [−60, 120]); the zero-odds bug is
  gone — minimum odds 0.0368, 0 rows at 0.
- Honest trade-off, stated on the Evidence tab: concordance falls
  0.6261 → 0.6221 (−0.0040) against v4 while both walk-forwards improve
  (+0.033 / +0.036). The D quad-age odds variant and the strict-winner
  trial are deliberately not used here (saved for v6).

## Results (sealed snapshot, 14 Nov 2026)

- 198 pre-token protocols ranked, 40/40 watchlist covered; accounting
  exact: 198 + 416 tokened set aside + 128 category + 11 version +
  5 wrapped + 0 exchange = 758.
- Top implied values: Sentora Curator $40,827,781 · Steakhouse Financial
  $40,182,109 · Gauntlet $31,430,860 · BitFi Basis $31,410,817 · Veda
  $31,070,775. Total implied $1,366,673,578, median $4,584,776.
- Verdicts at the $5,000 ticket: FARM 173 / MARGINAL 12 / SKIP 13.
  The top 3 are SKIP at this ticket — they only pay from a ~$6,000+
  ticket, and the page says so instead of hiding it.
- The top value is below the field leader's ($68.7M): the flatter size
  curve compresses big-TVL values, and the page states that plainly.

## Run it

```sh
node main.ts --input /input/snapshot.json   # writes /output
```

Node 22, standard library only. No clock, no randomness, no network.
Two runs write identical bytes. The dashboard (`dashboard/`) recomputes
every number in the browser from the same snapshot — the integrity strip
at the foot of the board shows 198 of 198 rows recomputed, 0 mismatch.
