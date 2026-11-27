// Token Radar v5 — held-out evidence, computed during development from the
// sealed snapshot with the same formulas main.ts runs (scripts in
// analysis-v5/: preview_v5.py, evidence_v5.py, odds_v5.py). These numbers
// are the entry's evidence tables; the board itself is fitted at runtime
// by lib/model.ts, and the browser recomputes it in the integrity strip.
//
// Honest notes carried on the page with these tables:
//  - The value ladder's momentum term is kept on its walk-forward wins,
//    not on a large margin: the shuffled-growth placebo is centred
//    slightly worse (mean 1.5364 over 4 seeds) but overlaps v5 (1.5345).
//  - Concordance (pairwise ranking agreement) falls 0.0039 vs v4 —
//    inside the 0.01 stop limit, but the trade-off is stated, not hidden.
//  - The odds curve is nearly flat (0.48 young, 0.34 old): the steep
//    D quad-age variant was tested and failed the future walk-forward,
//    so v5 ships the flat-but-honest B-clamp and leaves steepness to v6.
//  - The P10-P90 band covers 75.8% of the newest tokens, not the stated
//    80%: the band is slightly optimistic and the page says so.

export const EVIDENCE = {
  valueLadder: [
    { term: "G — size only", rand: 1.6461, wf02: 1.497, wf11: 1.4946, loco: 1.5966, mean: 1.5586, kept: "baseline" },
    { term: "G2 — + category median", rand: 1.6559, wf02: 1.4489, wf11: 1.4607, loco: 1.5966, mean: 1.5405, kept: "kept" },
    { term: "G2+M — + momentum", rand: 1.6513, wf02: 1.4466, wf11: 1.4588, loco: 1.5916, mean: 1.5371, kept: "kept" },
    { term: "G2+M+Mat — + maturity (v5)", rand: 1.6417, wf02: 1.4427, wf11: 1.4631, loco: 1.5904, mean: 1.5345, kept: "kept — shipped" },
    { term: "G2+M+Mat — v4 params", rand: 1.6156, wf02: 1.4753, wf11: 1.4995, loco: 1.5664, mean: 1.5392, kept: "reference" },
    { term: "CONTROL — shuffled growth (placebo)", rand: null, wf02: null, wf11: null, loco: null, mean: 1.5364, kept: "placebo: 1.5327–1.5393 over 4 seeds" },
  ],
  concordance: {
    v5: { rand: 0.6678, wf02: 0.6259, wf11: 0.5777, loco: 0.6172, mean: 0.6221 },
    v4: { rand: 0.6736, wf02: 0.6321, wf11: 0.5833, loco: 0.6153, mean: 0.6261 },
    delta: -0.0039,
  },
  oddsLadder: [
    { term: "A — shipped (growth raw)", cv10: 0.2077, wf02: 0.2826, wf11: 0.2409, mean: 0.2437, kept: "baseline (v4)" },
    { term: "B — clamp growth to [-60, 120]", cv10: 0.2072, wf02: 0.2826, wf11: 0.2407, mean: 0.2435, kept: "kept — shipped (v5)" },
    { term: "D — quad-age (years + years²)", cv10: 0.2008, wf02: 0.2761, wf11: 0.2427, mean: 0.2399, kept: "tested, not kept: fails wf11" },
    { term: "E/F — category token share", cv10: 0.2033, wf02: 0.3261, wf11: 0.2636, mean: 0.2643, kept: "tested, not kept" },
    { term: "G — chain count", cv10: 0.2051, wf02: 0.3095, wf11: 0.241, mean: 0.2519, kept: "tested, not kept" },
  ],
  oddsCalibration: [
    { band: "0–1y", n: 117, predicted: 0.253, actual: 0.308 },
    { band: "1–2y", n: 125, predicted: 0.504, actual: 0.392 },
    { band: "2–3y", n: 62, predicted: 0.637, actual: 0.629 },
    { band: "3+y", n: 79, predicted: 0.759, actual: 0.861 },
  ],
  oddsByAge: [
    { age: 0.1, f: 0.179, f2: 0.569, odds: 0.475 },
    { age: 0.5, f: 0.272, f2: 0.619, odds: 0.477 },
    { age: 1.0, f: 0.381, f2: 0.672, odds: 0.471 },
    { age: 1.5, f: 0.476, f2: 0.716, odds: 0.458 },
    { age: 2.0, f: 0.554, f2: 0.751, odds: 0.442 },
    { age: 3.0, f: 0.672, f2: 0.806, odds: 0.407 },
    { age: 5.0, f: 0.806, f2: 0.872, odds: 0.343 },
  ],
  rangeHonesty: {
    nTest: 33,
    p2575: 0.545,
    p1090: 0.758,
    withinX3: 0.515,
    q10: -2.662,
    q25: -1.43,
    q75: 0.891,
    q90: 2.274,
  },
  bootstrap: { refits: 200, seed: 20261114, expMean: 0.397, expSe: 0.013, multMean: 0.2286, multSe: 0.0499 },
  rankRanges: [
    { slug: "sentora-curator", rank: 1, lo: 1, hi: 4 },
    { slug: "steakhouse-financial", rank: 2, lo: 1, hi: 5 },
    { slug: "gauntlet", rank: 3, lo: 3, hi: 9 },
    { slug: "bitfi-basis", rank: 4, lo: 1, hi: 41 },
    { slug: "veda", rank: 5, lo: 3, hi: 78 },
    { slug: "usdd", rank: 6, lo: 5, hi: 20 },
    { slug: "bittensor-dtao", rank: 7, lo: 1, hi: 51 },
    { slug: "nonce-capital", rank: 8, lo: 7, hi: 23 },
    { slug: "onre", rank: 9, lo: 4, hi: 40 },
    { slug: "upshift", rank: 10, lo: 8, hi: 120 },
    { slug: "zoo-finance", rank: 100, lo: 17, hi: 162 },
  ],
  nearestPeers: {
    "sentora-curator": [
      { slug: "api3", tvl: 11776271, mcap: 35031165, capTvl: 2.97, blind: 8747523, miss: 4.0 },
      { slug: "babylon-protocol", tvl: 2790066912, mcap: 48746633, capTvl: 0.02, blind: 73389215, miss: 0.66 },
      { slug: "falcon-finance", tvl: 1557707205, mcap: 318146200, capTvl: 0.2, blind: 131222146, miss: 2.42 },
    ],
    "steakhouse-financial": [
      { slug: "api3", tvl: 11776271, mcap: 35031165, capTvl: 2.97, blind: 8747523, miss: 4.0 },
      { slug: "babylon-protocol", tvl: 2790066912, mcap: 48746633, capTvl: 0.02, blind: 73389215, miss: 0.66 },
      { slug: "falcon-finance", tvl: 1557707205, mcap: 318146200, capTvl: 0.2, blind: 131222146, miss: 2.42 },
    ],
    "gauntlet": [
      { slug: "api3", tvl: 11776271, mcap: 35031165, capTvl: 2.97, blind: 8747523, miss: 4.0 },
      { slug: "falcon-finance", tvl: 1557707205, mcap: 318146200, capTvl: 0.2, blind: 131222146, miss: 2.42 },
      { slug: "obol", tvl: 1146359386, mcap: 717446, capTvl: 0.0, blind: 48027440, miss: 0.01 },
    ],
    "bitfi-basis": [
      { slug: "solstice", tvl: 201014549, mcap: 8870078, capTvl: 0.04, blind: 59037486, miss: 0.15 },
      { slug: "zerobase-cedefi", tvl: 60029438, mcap: 18611233, capTvl: 0.31, blind: 37218135, miss: 0.5 },
      { slug: "bitway-earn", tvl: 33419734, mcap: 1208793873, capTvl: 36.17, blind: 27782452, miss: 43.51 },
    ],
    "veda": [
      { slug: "grove-finance", tvl: 1105503667, mcap: 6477692, capTvl: 0.01, blind: 47019636, miss: 0.14 },
      { slug: "concrete", tvl: 1097985819, mcap: 20992334, capTvl: 0.02, blind: 49603196, miss: 0.42 },
      { slug: "falcon-finance", tvl: 1557707205, mcap: 318146200, capTvl: 0.2, blind: 131222146, miss: 2.42 },
    ],
  },
  sensitivity: {
    slug: "sentora-curator",
    rows: [
      { what: "As ranked", launch: 71035029, odds: 0.5748, implied: 40827781 },
      { what: "TVL −30%", launch: 61588026, odds: 0.5668, implied: 34908444 },
      { what: "TVL ×2", launch: 93737780, odds: 0.589, implied: 55208537 },
      { what: "7-day change +20 pts", launch: 75747141, odds: 0.5195, implied: 39352387 },
      { what: "One more year with no token", launch: 76451320, odds: 0.5103, implied: 39010163 },
      { what: "Odds horizon 1 year", launch: 71035029, odds: 0.3732, implied: 26508097 },
      { what: "Odds horizon 3 years", launch: 71035029, odds: 0.693, implied: 49226609 },
    ],
  },
} as const;
