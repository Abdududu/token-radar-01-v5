// Token Radar v5 — value model, odds model, board build, farm plans.
// Written fresh for this entry (27 Nov 2026) from the strategy prompt and
// the v5 analysis (PLAN-v5.md): two-stage ranking, implied value =
// launch value x launch odds. Node 22, standard library only.
//
// Value model (G2+M, v5 sweep params — Optuna TPE, 200 trials, Kaggle CPU):
//   launch_value = tvl * mult_cat * (tvl/1e8)^(exp-1) * momentum * maturity
//   exp: OLS slope log(mcap)~log(tvl) on the 128 tokened ground-truth rows,
//     clamped to [0.3280, 0.4001]. mult_cat: category median mcap/tvl,
//     log-space shrunk toward the global median with k_shrink=2
//     pseudo-observations; the global median when a category has fewer
//     than min_comp=5 comparables. momentum: clamp(1 + 0.3343 *
//     clamp(change_7d, -60, 120)/100, 0.8447, 1.4457); null change_7d -> 1.
//     maturity: 0.8 + min(age_days, 1095)/1095 * 0.2; null listed_at ->
//     the median age (nulls counted as 0 days, the harness rule).
// Odds model (B-clamp): IRLS logistic regression, ridge 1.0, on the 383
//   dated eligible peers, features [ln(1+years), ln(tvl/$100M),
//   clamp(change_7d, -60, 120)/100 with null -> 0], standardised on the
//   fit. Target: the protocol records a token. Conditional 2-year odds:
//   [F(a+2) - F(a)] / [1 - F(a)]. Undated board rows use the median peer
//   age. The growth clamp is the v5 fix for the v4 zero-odds bug: a
//   +4448% change_7d drove one row's odds to exactly 0.000.
// Board: every pre-token protocol at or above $5M TVL under the house
//   rule (category, version marker, wrapped/staked wording, exchange
//   name). 198 rows; the 40-protocol watchlist is a subset of it.
// Farm economics (stated assumptions the snapshot cannot verify):
//   ticket $5,000, drop share 5%, horizon 26 weeks, T-bill 4%/yr,
//   farming capital 10% of TVL, yield APY by category. The verdict
//   prices the launch bet alone: expected drop - fees - T-bill forgone.
//   Farming yield is shown in the Budget step and is NOT counted in the
//   verdict: it is earned whether or not a token launches.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number;
  watchlist: boolean;
  rank: number;
  launch_value_usd: number;
  launch_odds: number;
  implied_value_usd: number;
  mult: number;
  comparables: number;
  momentum: number;
  maturity: number;
  verdict: "FARM" | "MARGINAL" | "SKIP";
  verdict_reason: string;
  net_usd: number;
  net_per_hour: number;
  expected_drop_usd: number;
  yield_usd: number;
  fees_usd: number;
  tbill_forgone_usd: number;
  pays_from_usd: number | null;
  route_chain: string;
  farm_steps: string[];
}

export interface TokenedRow {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  cap_tvl: number;
  change_7d: number | null;
  listed_at: string | null;
}

export interface SetAsideRow {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  reason: string;
}

export interface Radar {
  board: BoardRow[];
  tokened: TokenedRow[];
  setAside: SetAsideRow[];
  accounting: { board: number; tokened: number; category: number; version: number; wrapped: number; exchange: number; total: number };
  watchlistCovered: number;
  fit: { expRaw: number; exp: number; multGlobal: number; medAgeDays: number; gtRows: number };
  odds: { intercept: number; betas: number[]; means: number[]; sds: number[]; peers: number; tokenedPeers: number; medPeerAgeDays: number };
  totals: { implied: number; medianImplied: number };
  verdicts: { FARM: number; MARGINAL: number; SKIP: number };
}

/** The v5 parameters (PLAN-v5.md). */
export const V5_PARAMS = {
  kShrink: 2,
  momW: 0.3343,
  momLo: 0.8447,
  momHi: 1.4457,
  expLo: 0.3280,
  expHi: 0.4001,
  minComp: 5,
  maturity: true,
} as const;

export const REF_TVL = 100_000_000;
export const AS_OF = "2026-11-14";
/** Default farm scenario (changeable on the page; the verdicts below use it). */
export const SCENARIO = { ticket: 5000, dropShare: 0.05, horizonWeeks: 26, tbill: 0.04 } as const;

const EXCL_CAT = new Set(["Bridge", "Canonical Bridge", "Liquid Staking", "Liquid Restaking", "Restaked BTC", "CEX"]);
const EXCH = ["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"];
const VERSION_RE = /\s(v\d+(\.\d+)?|\d+\.\d+)\s*$/i;
const WRAPPED_RE = /\b(wrapped|staked|staking)\b/i;
/** Gas $ per transaction by chain (stated assumption). */
const GAS: Record<string, number> = {
  Ethereum: 6.0, Solana: 0.01, Base: 0.1, Arbitrum: 0.15, Optimism: 0.12, Polygon: 0.05, BNB: 0.2, Avalanche: 0.3,
};
const GAS_DEFAULT = 0.5;
/** Farming yield APY by category (stated assumption). */
const APY: Record<string, number> = {
  Lending: 0.06, Dexs: 0.1, Yield: 0.08, Derivatives: 0.04, CDP: 0.05, Restaking: 0.05,
};
const APY_DEFAULT = 0.05;

export function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Snapshot;
  if (!Array.isArray(raw.protocols) || !Array.isArray(raw.watchlist)) {
    throw new Error("snapshot: protocols and watchlist must be arrays");
  }
  return raw;
}

export function tokened(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

export function versioned(name: string | null): boolean {
  return VERSION_RE.test(name ?? "");
}

export function wrapped(name: string | null): boolean {
  return WRAPPED_RE.test(name ?? "");
}

/** The house eligibility rule, generalised to every protocol. */
export function eligible(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCL_CAT.has(p.category)) return false;
  if (versioned(p.name)) return false;
  if (wrapped(p.name)) return false;
  if (EXCH.some((e) => (p.name ?? "").startsWith(e))) return false;
  return true;
}

export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && EXCL_CAT.has(p.category)) return `category ${p.category}`;
  if (versioned(p.name)) return "name ends in a version marker";
  if (wrapped(p.name)) return "wrapped / staked product";
  if (EXCH.some((e) => (p.name ?? "").startsWith(e))) return "exchange-named product";
  return null;
}

/** Days from listed_at to the snapshot date; fallback when unreported. */
export function ageDays(listedAt: string | null, fallback: number): number {
  if (listedAt === null) return fallback;
  const listed = Date.parse(`${listedAt}T00:00:00Z`);
  const asOf = Date.parse(`${AS_OF}T00:00:00Z`);
  return Math.max(0, Math.floor((asOf - listed) / 86_400_000));
}

/** Median, numpy-compatible (mean of the two middle values when even). */
export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return NaN;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, x));
}

/** Bounded 7-day momentum multiplier; null change_7d reads neutral 1.0. */
export function momentumFactor(change7d: number | null): number {
  if (change7d === null) return 1;
  const cchg = clamp(change7d, -60, 120);
  return clamp(1 + V5_PARAMS.momW * (cchg / 100), V5_PARAMS.momLo, V5_PARAMS.momHi);
}

/** Maturity multiplier: 0.8 at listing, rising to 1.0 after 3 years. */
export function maturityFactor(ageDays: number): number {
  return 0.8 + (Math.min(ageDays, 1095) / 1095) * 0.2;
}

interface ValueFit {
  expRaw: number;
  exp: number;
  multGlobal: number;
  catStats: Map<string, { n: number; med: number }>;
  medAgeDays: number;
}

/** Fit the value model on the tokened ground-truth rows (full data). */
export function computeComparables(gt: SnapshotProtocol[]): ValueFit {
  const xs = gt.map((p) => Math.log(p.tvl_usd));
  const ys = gt.map((p) => Math.log(p.mcap_usd!));
  const xm = xs.reduce((a, b) => a + b, 0) / xs.length;
  const ym = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - xm) * (ys[i]! - ym);
    den += (xs[i]! - xm) ** 2;
  }
  const slope = den > 0 ? num / den : 0;
  const exp = clamp(slope, V5_PARAMS.expLo, V5_PARAMS.expHi);
  const multGlobal = median(gt.map((p) => p.mcap_usd! / p.tvl_usd));
  const byCat = new Map<string, number[]>();
  for (const p of gt) {
    const key = p.category ?? "(none)";
    if (!byCat.has(key)) byCat.set(key, []);
    byCat.get(key)!.push(p.mcap_usd! / p.tvl_usd);
  }
  const catStats = new Map<string, { n: number; med: number }>();
  for (const [c, vals] of byCat) catStats.set(c, { n: vals.length, med: median(vals) });
  const ages = gt.map((p) => (p.listed_at === null ? 0 : ageDays(p.listed_at, 0)));
  return { expRaw: slope, exp, multGlobal, catStats, medAgeDays: median(ages) };
}

export interface ValuePrediction {
  launchValue: number;
  mult: number;
  comparables: number;
  momentum: number;
  maturity: number;
}

/** Launch value of one protocol (log-space, then exponentiated and clamped). */
export function predictValue(p: SnapshotProtocol, fit: ValueFit): ValuePrediction {
  const stat = fit.catStats.get(p.category ?? "(none)");
  const nCat = stat?.n ?? 0;
  const medCat = stat?.med ?? fit.multGlobal;
  let mult: number;
  let comparables: number;
  if (nCat < V5_PARAMS.minComp) {
    mult = fit.multGlobal;
    comparables = nCat;
  } else {
    mult = Math.exp(
      (nCat * Math.log(medCat) + V5_PARAMS.kShrink * Math.log(fit.multGlobal)) / (nCat + V5_PARAMS.kShrink),
    );
    comparables = nCat;
  }
  let lp = Math.log(p.tvl_usd) + Math.log(mult) + (fit.exp - 1) * Math.log(p.tvl_usd / REF_TVL);
  const momentum = momentumFactor(p.change_7d);
  lp += Math.log(momentum);
  let maturity = 1;
  if (V5_PARAMS.maturity) {
    maturity = maturityFactor(ageDays(p.listed_at, fit.medAgeDays));
    lp += Math.log(maturity);
  }
  const launchValue = clamp(Math.exp(lp), 1_000_000, 100_000_000_000_000);
  return { launchValue, mult, comparables, momentum, maturity };
}

// ---------------------------------------------------------------- odds fit

interface OddsFit {
  beta: number[];
  mu: number[];
  sd: number[];
}

/** Design row for the B-clamp odds model. */
export function oddsFeatures(years: number, tvl: number, change7d: number | null): number[] {
  const growthc = (change7d === null ? 0 : clamp(change7d, -60, 120)) / 100;
  return [Math.log1p(years), Math.log(tvl / REF_TVL), growthc];
}

/** Solve a small dense linear system (Gaussian elimination, partial pivoting). */
function solveLinear(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[piv]![col]!)) piv = r;
    const tmp = m[col]!;
    m[col] = m[piv]!;
    m[piv] = tmp;
    const pv = m[col]![col]!;
    for (let r = col + 1; r < n; r++) {
      const f = m[r]![col]! / pv;
      for (let c = col; c <= n; c++) m[r]![c]! -= f * m[col]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = m[i]![n]!;
    for (let j = i + 1; j < n; j++) s -= m[i]![j]! * x[j]!;
    x[i] = s / m[i]![i]!;
  }
  return x;
}

/** IRLS logistic regression, ridge 1.0 on the non-intercept betas. */
export function fitLogit(rows: number[][], y: number[]): OddsFit {
  const d = rows[0]!.length;
  const mu = new Array<number>(d).fill(0);
  const sd = new Array<number>(d).fill(0);
  for (let j = 0; j < d; j++) {
    mu[j] = rows.reduce((a, r) => a + r[j]!, 0) / rows.length;
    const v = rows.reduce((a, r) => a + (r[j]! - mu[j]!) ** 2, 0) / rows.length;
    sd[j] = Math.sqrt(v) || 1;
  }
  const xw = rows.map((r) => [1, ...r.map((v, j) => (v - mu[j]!) / sd[j]!)]);
  let beta = new Array<number>(d + 1).fill(0);
  for (let iter = 0; iter < 100; iter++) {
    const p = xw.map((r) => {
      const z = r.reduce((a, v, j) => a + v * beta[j]!, 0);
      const zc = Math.max(-30, Math.min(30, z));
      return 1 / (1 + Math.exp(-zc));
    });
    const w = p.map((v) => Math.max(v * (1 - v), 1e-6));
    const hess: number[][] = [];
    const grad = new Array<number>(d + 1).fill(0);
    for (let i = 0; i <= d; i++) {
      hess.push(new Array<number>(d + 1).fill(0));
      for (let j = 0; j <= d; j++) {
        let s = 0;
        for (let k = 0; k < xw.length; k++) s += xw[k]![i]! * xw[k]![j]! * w[k]!;
        hess[i]![j] = s + (i === j && i > 0 ? 1 : 0);
      }
      let g = 0;
      for (let k = 0; k < xw.length; k++) g += xw[k]![i]! * (y[k]! - p[k]!);
      grad[i] = g - (i > 0 ? beta[i]! : 0);
    }
    const step = solveLinear(hess, grad);
    let maxStep = 0;
    for (let i = 0; i <= d; i++) {
      beta[i]! += step[i]!;
      maxStep = Math.max(maxStep, Math.abs(step[i]!));
    }
    if (maxStep < 1e-8) break;
  }
  return { beta, mu, sd };
}

export function predictLogit(x: number[], fit: OddsFit): number {
  const xs = [1, ...x.map((v, j) => (v - fit.mu[j]!) / fit.sd[j]!)];
  const z = xs.reduce((a, v, j) => a + v * fit.beta[j]!, 0);
  const zc = Math.max(-30, Math.min(30, z));
  return 1 / (1 + Math.exp(-zc));
}

/** Conditional 2-year odds: [F(a+2) - F(a)] / [1 - F(a)]. */
export function conditionalOdds(years: number, tvl: number, change7d: number | null, fit: OddsFit): number {
  const size = Math.log(tvl / REF_TVL);
  const growthc = (change7d === null ? 0 : clamp(change7d, -60, 120)) / 100;
  const f = (a: number): number => {
    const z = Math.log1p(a) * 1;
    const xs = [1, (z - fit.mu[0]!) / fit.sd[0]!, (size - fit.mu[1]!) / fit.sd[1]!, (growthc - fit.mu[2]!) / fit.sd[2]!];
    const zz = xs.reduce((acc, v, j) => acc + v * fit.beta[j]!, 0);
    const zc = Math.max(-30, Math.min(30, zz));
    return 1 / (1 + Math.exp(-zc));
  };
  const fa = f(years);
  const fa2 = f(years + 2);
  return fa >= 1 ? 0 : (fa2 - fa) / (1 - fa);
}

// ---------------------------------------------------------------- farm plans

function planKind(category: string | null): "lending" | "dex" | "perps" | "yield" | "generic" {
  const c = (category ?? "").toLowerCase();
  if (c.includes("lending") || c.includes("cdp") || c.includes("collateral")) return "lending";
  if (c.includes("dex") || c.includes("exchange") || c.includes("amm")) return "dex";
  if (c.includes("derivative") || c.includes("perp") || c.includes("option") || c.includes("synthetic")) return "perps";
  if (c.includes("yield") || c.includes("restak") || c.includes("vault") || c.includes("farm")) return "yield";
  return "generic";
}

function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  const abs = Math.abs(n);
  if (abs >= 1000) return `${sign}$${Math.round(abs).toLocaleString("en-US")}`;
  return `${sign}$${abs.toFixed(2)}`;
}

export interface FarmEcon {
  gross: number;
  yieldUsd: number;
  fees: number;
  forgone: number;
  net: number;
  netPerHour: number;
  hours: number;
  verdict: "FARM" | "MARGINAL" | "SKIP";
  paysFrom: number | null;
  routeChain: string;
  apy: number;
}

/** The launch-bet economics for one row under a scenario. */
export function farmEcon(row: {
  tvl_usd: number;
  implied_value_usd: number;
  category: string;
  chains: string[];
}, scenario: { ticket: number; dropShare: number; horizonWeeks: number; tbill: number }): FarmEcon {
  const farmCap = 0.1 * row.tvl_usd;
  const share = farmCap > 0 ? scenario.ticket / farmCap : 0;
  const gross = row.implied_value_usd * scenario.dropShare * share;
  const apy = APY[row.category] ?? APY_DEFAULT;
  const yieldUsd = scenario.ticket * apy * (scenario.horizonWeeks / 52);
  const forgone = scenario.ticket * scenario.tbill * (scenario.horizonWeeks / 52);
  const chains = row.chains.length > 0 ? row.chains : ["Ethereum"];
  const routeChain = chains.reduce((best, c) => ((GAS[c] ?? GAS_DEFAULT) < (GAS[best] ?? GAS_DEFAULT) ? c : best), chains[0]!);
  const gas = GAS[routeChain] ?? GAS_DEFAULT;
  const bridge = routeChain === "Ethereum" ? 0 : 3;
  const fees = bridge + 7 * gas;
  const hours = 2.5;
  const net = gross - fees - forgone;
  const netPerHour = net / hours;
  const verdict = netPerHour >= 25 ? "FARM" : netPerHour > 0 ? "MARGINAL" : "SKIP";
  const rate = farmCap > 0 ? (row.implied_value_usd * scenario.dropShare) / farmCap - scenario.tbill * (scenario.horizonWeeks / 52) : 0;
  const paysFrom = rate > 0 ? fees / rate : null;
  return { gross, yieldUsd, fees, forgone, net, netPerHour, hours, verdict, paysFrom, routeChain, apy };
}

function pct(n: number | null): string {
  return n === null ? "unreported" : `${n >= 0 ? "+" : ""}${n.toFixed(1)}%`;
}

/** The 10-step farm plan for one board row (each step 20-600 chars). */
export function buildFarmPlan(row: BoardRow, econ: FarmEcon): string[] {
  const t = SCENARIO.ticket;
  const gas = GAS[econ.routeChain] ?? GAS_DEFAULT;
  const gasStr = gas >= 1 ? `$${gas.toFixed(0)}` : `$${gas.toFixed(2)}`;
  const kind = planKind(row.category);
  const tvlStr = money(row.tvl_usd);
  const verdictLine =
    row.verdict === "FARM"
      ? `Verdict: FARM — the expected drop of ${money(econ.gross)} on a ${money(t)} ticket beats fees and the T-bill by ${money(econ.netPerHour)} an hour.`
      : row.verdict === "MARGINAL"
        ? `Verdict: MARGINAL — the expected drop of ${money(econ.gross)} covers costs but earns only ${money(econ.netPerHour)} an hour, below the $25 bar.`
        : `Verdict: SKIP — the expected drop of ${money(econ.gross)} does not cover ${money(econ.fees + econ.forgone)} of fees and T-bill forgone at this ticket.`;
  const routeStep =
    econ.routeChain === "Ethereum"
      ? `Farm directly on Ethereum: no bridge is needed. Expect about $6 per transaction and slower confirmations at peak hours. (0 min, $0)`
      : `Bridge ${money(t)} from Ethereum to ${econ.routeChain} on the official bridge (about $3, about 15 min). Keep about $5 on ${econ.routeChain} for gas.`;
  const fundStep =
    kind === "lending"
      ? `Supply ${money(t)} into the lending market as collateral (about ${gasStr}, about 1 min). Do not borrow against it yet.`
      : kind === "dex"
        ? `Add ${money(t / 2)} + ${money(t / 2)} as a two-sided liquidity position in the main pool (about ${gasStr}, about 2 min). Stay in the active price range.`
        : kind === "perps"
          ? `Open a small $500 test position first to learn the interface and fees (about ${gasStr}, about 2 min). Scale only after the test settles.`
          : kind === "yield"
            ? `Deposit ${money(t)} into the vault (about ${gasStr}, about 1 min). Check the vault's strategy and fee schedule before confirming.`
            : `Use the protocol with ${money(t)} of volume over the first week, in 2-3 transactions (about ${gasStr} each, about 2 min each). Real usage beats one large deposit.`;
  const coreStep =
    kind === "lending"
      ? `Borrow $1,500 against the supply and re-supply it once, if the borrow rate is below the supply rate (about ${gasStr}, about 2 min). Stop if the health factor falls under 2.0.`
      : kind === "dex"
        ? `Set a narrow range around the current price and rebalance when the price leaves it (about ${gasStr} per rebalance, about 5 min).`
        : kind === "perps"
          ? `Scale the test position to $2,000 with a stop-loss at 5% (about ${gasStr}, about 2 min). Never trade without the stop.`
          : kind === "yield"
            ? `After 7 days, check the vault's realised yield against the stated ${Math.round(econ.apy * 100)}% APY; withdraw if it trails by more than half (about ${gasStr}, about 5 min).`
            : `Repeat the core action weekly so the position shows sustained use, not a single deposit (about ${gasStr} per week, about 10 min).`;
  const paysStr = econ.paysFrom === null ? "never pays at a 5% drop share" : `pays from a ${money(econ.paysFrom)} ticket`;
  return [
    verdictLine,
    `Set up a fresh wallet for this farm and fund it with the ${money(t)} ticket plus ${money(econ.fees + 5)} for gas. A dedicated wallet keeps the farm's tax record clean. (15 min, $0)`,
    routeStep,
    `Check the pool first: TVL ${tvlStr} and ${pct(row.change_7d)} over 7 days. Confirm the market is live and the protocol still records no token. (5 min, $0)`,
    fundStep,
    coreStep,
    `After 7 days, add a second $2,500 tranche only if TVL is still growing and no token has launched (about ${gasStr}, about 2 min). Do not chase a falling TVL.`,
    `Check the position weekly (30 min a week): harvest or compound rewards monthly and log every action with its date and transaction hash. (about ${gasStr} a month in gas)`,
    `Watch for a token announcement, a governance vote or a points snapshot; a snapshot usually precedes the drop by days. (no cost, 10 min a week)`,
    `Budget on a ${money(t)} ticket: expected drop ${money(econ.gross)} − bridge ${money(econ.routeChain === "Ethereum" ? 0 : 3)} − gas ${money(econ.fees - (econ.routeChain === "Ethereum" ? 0 : 3))} − T-bill forgone ${money(econ.forgone)} = net ${money(econ.net)} (${money(econ.netPerHour)}/hour over 2.5 hours). Farming yield ${money(econ.yieldUsd)} is earned whether or not a token launches and is not counted here. Stop rule: exit if TVL falls 30% or a token launches without a drop. ${paysStr}.`,
  ];
}

// ---------------------------------------------------------------- board build

/** Build the whole radar from the sealed snapshot. */
export function buildRadar(snapshot: Snapshot): Radar {
  const watch = new Set(snapshot.watchlist);
  const pre = snapshot.protocols.filter((p) => !tokened(p));
  const tokenedRows = snapshot.protocols.filter(tokened);
  let nCat = 0;
  let nVer = 0;
  let nWrap = 0;
  let nExch = 0;
  const boardPs: SnapshotProtocol[] = [];
  const setAside: SetAsideRow[] = [];
  for (const p of pre) {
    if (p.category !== null && EXCL_CAT.has(p.category)) {
      nCat++;
      setAside.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: `category ${p.category}` });
    } else if (versioned(p.name)) {
      nVer++;
      setAside.push({ slug: p.slug, name: p.name, category: p.category ?? "(none)", tvl_usd: p.tvl_usd, reason: "name ends in a version marker" });
    } else if (wrapped(p.name)) {
      nWrap++;
      setAside.push({ slug: p.slug, name: p.name, category: p.category ?? "(none)", tvl_usd: p.tvl_usd, reason: "wrapped / staked product" });
    } else if (EXCH.some((e) => (p.name ?? "").startsWith(e))) {
      nExch++;
      setAside.push({ slug: p.slug, name: p.name, category: p.category ?? "(none)", tvl_usd: p.tvl_usd, reason: "exchange-named product" });
    } else {
      boardPs.push(p);
    }
  }
  setAside.sort((a, b) => b.tvl_usd - a.tvl_usd);

  const gt = tokenedRows.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const fit = computeComparables(gt);

  const peers = snapshot.protocols.filter((p) => p.listed_at !== null && eligible(p));
  const peerYears = peers.map((p) => Math.max(0, ageDays(p.listed_at, 0) / 365.25));
  const medPeerAgeDays = median(peerYears) * 365.25;
  const oddsRows = peers.map((p) => oddsFeatures(Math.max(0, ageDays(p.listed_at, 0) / 365.25), p.tvl_usd, p.change_7d));
  const oddsY = peers.map((p) => (tokened(p) ? 1 : 0));
  const oddsFit = fitLogit(oddsRows, oddsY);

  const rows: BoardRow[] = boardPs.map((p) => {
    const v = predictValue(p, fit);
    const years = ageDays(p.listed_at, medPeerAgeDays) / 365.25;
    const odds = conditionalOdds(years, p.tvl_usd, p.change_7d, oddsFit);
    const implied = Math.round(v.launchValue * odds);
    const base: Omit<BoardRow, "verdict" | "verdict_reason" | "net_usd" | "net_per_hour" | "expected_drop_usd" | "yield_usd" | "fees_usd" | "tbill_forgone_usd" | "pays_from_usd" | "route_chain" | "farm_steps" | "rank"> = {
      slug: p.slug,
      name: p.name,
      category: p.category ?? "(none)",
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: ageDays(p.listed_at, medPeerAgeDays),
      watchlist: watch.has(p.slug),
      launch_value_usd: Math.round(v.launchValue),
      launch_odds: odds,
      implied_value_usd: implied,
      mult: v.mult,
      comparables: v.comparables,
      momentum: v.momentum,
      maturity: v.maturity,
    };
    const econ = farmEcon(
      { tvl_usd: p.tvl_usd, implied_value_usd: implied, category: p.category ?? "(none)", chains: p.chains },
      SCENARIO,
    );
    const reason =
      econ.verdict === "FARM"
        ? `expected drop ${money(econ.gross)} beats fees and T-bill by ${money(econ.netPerHour)}/hour`
        : econ.verdict === "MARGINAL"
          ? `expected drop ${money(econ.gross)} covers costs but earns only ${money(econ.netPerHour)}/hour`
          : `expected drop ${money(econ.gross)} does not cover ${money(econ.fees + econ.forgone)} of costs`;
    const row = {
      ...base,
      rank: 0,
      verdict: econ.verdict,
      verdict_reason: reason,
      net_usd: econ.net,
      net_per_hour: econ.netPerHour,
      expected_drop_usd: econ.gross,
      yield_usd: econ.yieldUsd,
      fees_usd: econ.fees,
      tbill_forgone_usd: econ.forgone,
      pays_from_usd: econ.paysFrom,
      route_chain: econ.routeChain,
      farm_steps: [] as string[],
    };
    row.farm_steps = buildFarmPlan(row, econ);
    return row;
  });
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  rows.forEach((r, i) => {
    r.rank = i + 1;
  });

  const tokenedOut: TokenedRow[] = tokenedRows
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category ?? "(none)",
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      cap_tvl: p.mcap_usd! / p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
    }))
    .sort((a, b) => b.mcap_usd - a.mcap_usd);

  const impliedVals = rows.map((r) => r.implied_value_usd);
  const verdicts = { FARM: 0, MARGINAL: 0, SKIP: 0 };
  for (const r of rows) verdicts[r.verdict]++;
  return {
    board: rows,
    tokened: tokenedOut,
    setAside,
    accounting: {
      board: boardPs.length,
      tokened: tokenedRows.length,
      category: nCat,
      version: nVer,
      wrapped: nWrap,
      exchange: nExch,
      total: snapshot.protocols.length,
    },
    watchlistCovered: rows.filter((r) => r.watchlist).length,
    fit: { expRaw: fit.expRaw, exp: fit.exp, multGlobal: fit.multGlobal, medAgeDays: fit.medAgeDays, gtRows: gt.length },
    odds: {
      intercept: oddsFit.beta[0]!,
      betas: oddsFit.beta.slice(1),
      means: oddsFit.mu,
      sds: oddsFit.sd,
      peers: peers.length,
      tokenedPeers: oddsY.reduce((a, b) => a + b, 0),
      medPeerAgeDays,
    },
    totals: { implied: impliedVals.reduce((a, b) => a + b, 0), medianImplied: median(impliedVals) },
    verdicts,
  };
}

/** The gate's own board checks, run before writing anything. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Infinity;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (!slugs.has(r.slug)) return `row ${r.slug} is not in the snapshot`;
    if (seen.has(r.slug)) return `duplicate slug ${r.slug}`;
    seen.add(r.slug);
    if (r.rank !== i + 1) return `row ${r.slug} has rank ${r.rank}, expected ${i + 1}`;
    if (!Number.isInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `row ${r.slug} has a bad implied value`;
    }
    if (r.implied_value_usd > prev) return `implied value rises at rank ${r.rank}`;
    prev = r.implied_value_usd;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `row ${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `row ${r.slug} has a farm step of ${t.length} chars`;
    }
  }
  if (new Set(board.map((r) => r.implied_value_usd)).size < 2) return "all implied values are equal";
  for (const w of snapshot.watchlist) if (!seen.has(w)) return `watchlist slug ${w} is missing`;
  return null;
}

/** The dashboard's data file: one minified line, so the dossier cuts it whole. */
export function dataScript(snapshot: Snapshot, radar: Radar, evidence: unknown): string {
  const protocols = snapshot.protocols.map((p) => [
    p.slug, p.name, p.category, p.chains, p.tvl_usd, p.change_7d, p.mcap_usd, p.listed_at, p.gecko_id, p.symbol,
  ]);
  const payload = {
    asOf: snapshot.as_of,
    floorUsd: snapshot.floor_usd,
    watchlist: snapshot.watchlist,
    protocols,
    board: radar.board,
    tokened: radar.tokened,
    setAside: radar.setAside,
    accounting: radar.accounting,
    watchlistCovered: radar.watchlistCovered,
    fit: radar.fit,
    odds: radar.odds,
    totals: radar.totals,
    verdicts: radar.verdicts,
    evidence,
  };
  return `window.RADAR=${JSON.stringify(payload)};`;
}
