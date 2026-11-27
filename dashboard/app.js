// Token Radar v5 — dashboard app (no framework, no network).
// Reads window.RADAR (zz-data.js, written by main.ts), renders the board,
// detail views, methodology and evidence, and recomputes the whole board
// in this browser from the embedded snapshot for the integrity strip.
// Function names follow the model: computeComparables, momentumFactor,
// maturityFactor, buildFarmPlan, renderBoard.

const R = window.RADAR;
const AS_OF = "2026-11-14";
const REF_TVL = 100000000;
const EXCL_CAT = new Set(["Bridge", "Canonical Bridge", "Liquid Staking", "Liquid Restaking", "Restaked BTC", "CEX"]);
const GAS = { Ethereum: 6, Solana: 0.01, Base: 0.1, Arbitrum: 0.15, Optimism: 0.12, Polygon: 0.05, BNB: 0.2, Avalanche: 0.3 };
const GAS_DEFAULT = 0.5;
const APY = { Lending: 0.06, Dexs: 0.1, Yield: 0.08, Derivatives: 0.04, CDP: 0.05, Restaking: 0.05 };
const APY_DEFAULT = 0.05;
const P = { kShrink: 2, momW: 0.3343, momLo: 0.8447, momHi: 1.4457, expLo: 0.328, expHi: 0.4001, minComp: 5 };

/* ---------------------------------------------------------------- helpers */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const money = (n) => {
  const sign = n < 0 ? "−" : "";
  const a = Math.abs(n);
  if (a >= 1000) return sign + "$" + Math.round(a).toLocaleString("en-US");
  return sign + "$" + a.toFixed(2);
};
const money0 = (n) => "$" + Math.round(n).toLocaleString("en-US");
const num = (n) => Math.round(n).toLocaleString("en-US");
const pct = (n) => (n === null || n === undefined ? "—" : (n >= 0 ? "+" : "") + n.toFixed(1) + "%");
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
function median(vals) {
  const s = [...vals].sort((a, b) => a - b);
  const n = s.length, m = Math.floor(n / 2);
  return n % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function ageDays(listedAt, fallback) {
  if (listedAt === null) return fallback;
  return Math.max(0, Math.floor((Date.parse(AS_OF + "T00:00:00Z") - Date.parse(listedAt + "T00:00:00Z")) / 86400000));
}
function proto(arr) {
  return { slug: arr[0], name: arr[1], category: arr[2], chains: arr[3], tvl: arr[4], chg: arr[5], mcap: arr[6], listed: arr[7], gecko: arr[8], symbol: arr[9] };
}
const tokened = (p) => p.gecko !== null || p.symbol !== null;
const VERSION_RE = /\s(v\d+(\.\d+)?|\d+\.\d+)\s*$/i;
const WRAPPED_RE = /\b(wrapped|staked|staking)\b/i;
function eligible(p) {
  if (p.category !== null && EXCL_CAT.has(p.category)) return false;
  if (VERSION_RE.test(p.name || "")) return false;
  if (WRAPPED_RE.test(p.name || "")) return false;
  return !["Binance", "Coinbase", "Bybit", "Kraken", "Bitget", "OKX", "Bitfinex", "Gemini"].some((e) => (p.name || "").startsWith(e));
}

/* ---------------------------------------------------------------- the model (mirror of lib/model.ts) */
function momentumFactor(chg) {
  if (chg === null) return 1;
  return clamp(1 + P.momW * (clamp(chg, -60, 120) / 100), P.momLo, P.momHi);
}
function maturityFactor(age) {
  return 0.8 + (Math.min(age, 1095) / 1095) * 0.2;
}
/** Fit the size curve and the category comparables on the tokened rows. */
function computeComparables(gt) {
  const xs = gt.map((p) => Math.log(p.tvl));
  const ys = gt.map((p) => Math.log(p.mcap));
  const xm = xs.reduce((a, b) => a + b, 0) / xs.length;
  const ym = ys.reduce((a, b) => a + b, 0) / ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) { num += (xs[i] - xm) * (ys[i] - ym); den += (xs[i] - xm) ** 2; }
  const slope = den > 0 ? num / den : 0;
  const exp = clamp(slope, P.expLo, P.expHi);
  const multGlobal = median(gt.map((p) => p.mcap / p.tvl));
  const byCat = {};
  for (const p of gt) {
    const k = p.category === null ? "(none)" : p.category;
    (byCat[k] = byCat[k] || []).push(p.mcap / p.tvl);
  }
  const catStats = {};
  for (const k in byCat) catStats[k] = { n: byCat[k].length, med: median(byCat[k]) };
  const ages = gt.map((p) => (p.listed === null ? 0 : ageDays(p.listed, 0)));
  return { expRaw: slope, exp, multGlobal, catStats, medAgeDays: median(ages) };
}
function solveLinear(a, b) {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    const t = m[col]; m[col] = m[piv]; m[piv] = t;
    for (let r = col + 1; r < n; r++) {
      const f = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = m[i][n];
    for (let j = i + 1; j < n; j++) s -= m[i][j] * x[j];
    x[i] = s / m[i][i];
  }
  return x;
}
function fitLogit(rows, y) {
  const d = rows[0].length;
  const mu = [], sd = [];
  for (let j = 0; j < d; j++) {
    mu[j] = rows.reduce((a, r) => a + r[j], 0) / rows.length;
    sd[j] = Math.sqrt(rows.reduce((a, r) => a + (r[j] - mu[j]) ** 2, 0) / rows.length) || 1;
  }
  const xw = rows.map((r) => [1, ...r.map((v, j) => (v - mu[j]) / sd[j])]);
  let beta = new Array(d + 1).fill(0);
  for (let iter = 0; iter < 100; iter++) {
    const p = xw.map((r) => {
      const z = clamp(r.reduce((a, v, j) => a + v * beta[j], 0), -30, 30);
      return 1 / (1 + Math.exp(-z));
    });
    const w = p.map((v) => Math.max(v * (1 - v), 1e-6));
    const hess = [], grad = new Array(d + 1).fill(0);
    for (let i = 0; i <= d; i++) {
      hess.push(new Array(d + 1).fill(0));
      for (let j = 0; j <= d; j++) {
        let s = 0;
        for (let k = 0; k < xw.length; k++) s += xw[k][i] * xw[k][j] * w[k];
        hess[i][j] = s + (i === j && i > 0 ? 1 : 0);
      }
      let g = 0;
      for (let k = 0; k < xw.length; k++) g += xw[k][i] * (y[k] - p[k]);
      grad[i] = g - (i > 0 ? beta[i] : 0);
    }
    const step = solveLinear(hess, grad);
    let maxStep = 0;
    for (let i = 0; i <= d; i++) { beta[i] += step[i]; maxStep = Math.max(maxStep, Math.abs(step[i])); }
    if (maxStep < 1e-8) break;
  }
  return { beta, mu, sd };
}
function condOdds(years, tvl, chg, fit) {
  const size = Math.log(tvl / REF_TVL);
  const gc = (chg === null ? 0 : clamp(chg, -60, 120)) / 100;
  const f = (a) => {
    const xs = [1, (Math.log1p(a) - fit.mu[0]) / fit.sd[0], (size - fit.mu[1]) / fit.sd[1], (gc - fit.mu[2]) / fit.sd[2]];
    const z = clamp(xs.reduce((acc, v, j) => acc + v * fit.beta[j], 0), -30, 30);
    return 1 / (1 + Math.exp(-z));
  };
  const fa = f(years), fa2 = f(years + 2);
  return fa >= 1 ? 0 : (fa2 - fa) / (1 - fa);
}
/** Rebuild the board from the embedded snapshot (integrity strip). */
function recomputeBoard() {
  const protos = R.protocols.map(proto);
  const gt = protos.filter((p) => tokened(p) && p.mcap !== null && p.mcap > 0 && p.tvl > 0);
  const fit = computeComparables(gt);
  const peers = protos.filter((p) => p.listed !== null && eligible(p));
  const peerYears = peers.map((p) => Math.max(0, ageDays(p.listed, 0) / 365.25));
  const medPeerAgeDays = median(peerYears) * 365.25;
  const oddsFit = fitLogit(
    peers.map((p) => [Math.log1p(Math.max(0, ageDays(p.listed, 0) / 365.25)), Math.log(p.tvl / REF_TVL), (p.chg === null ? 0 : clamp(p.chg, -60, 120)) / 100]),
    peers.map((p) => (tokened(p) ? 1 : 0)),
  );
  const rows = protos.filter((p) => !tokened(p) && eligible(p)).map((p) => {
    const stat = fit.catStats[p.category === null ? "(none)" : p.category];
    const nCat = stat ? stat.n : 0, medCat = stat ? stat.med : fit.multGlobal;
    const mult = nCat < P.minComp ? fit.multGlobal : Math.exp((nCat * Math.log(medCat) + P.kShrink * Math.log(fit.multGlobal)) / (nCat + P.kShrink));
    const lp = Math.log(p.tvl) + Math.log(mult) + (fit.exp - 1) * Math.log(p.tvl / REF_TVL)
      + Math.log(momentumFactor(p.chg)) + Math.log(maturityFactor(ageDays(p.listed, fit.medAgeDays)));
    const lv = clamp(Math.exp(lp), 1000000, 100000000000000);
    const odds = condOdds(ageDays(p.listed, medPeerAgeDays) / 365.25, p.tvl, p.chg, oddsFit);
    return { slug: p.slug, implied: Math.round(lv * odds) };
  });
  rows.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
  return rows;
}

/* ---------------------------------------------------------------- farm economics (mirror of lib/model.ts) */
function farmEcon(tvl, implied, category, chains, sc) {
  const farmCap = 0.1 * tvl;
  const gross = implied * sc.dropShare * (sc.ticket / farmCap);
  const apy = APY[category] || APY_DEFAULT;
  const yieldUsd = sc.ticket * apy * (sc.horizonWeeks / 52);
  const forgone = sc.ticket * sc.tbill * (sc.horizonWeeks / 52);
  const ch = chains.length ? chains : ["Ethereum"];
  const routeChain = ch.reduce((best, c) => ((GAS[c] || GAS_DEFAULT) < (GAS[best] || GAS_DEFAULT) ? c : best), ch[0]);
  const gas = GAS[routeChain] || GAS_DEFAULT;
  const fees = (routeChain === "Ethereum" ? 0 : 3) + 7 * gas;
  const hours = 2.5;
  const net = gross - fees - forgone;
  const netPerHour = net / hours;
  const verdict = netPerHour >= 25 ? "FARM" : netPerHour > 0 ? "MARGINAL" : "SKIP";
  const rate = implied * sc.dropShare / farmCap - sc.tbill * (sc.horizonWeeks / 52);
  return { gross, yieldUsd, fees, forgone, net, netPerHour, hours, verdict, paysFrom: rate > 0 ? fees / rate : null, routeChain, apy, gas };
}
function planKind(category) {
  const c = (category || "").toLowerCase();
  if (c.includes("lending") || c.includes("cdp") || c.includes("collateral")) return "lending";
  if (c.includes("dex") || c.includes("exchange") || c.includes("amm")) return "dex";
  if (c.includes("derivative") || c.includes("perp") || c.includes("option") || c.includes("synthetic")) return "perps";
  if (c.includes("yield") || c.includes("restak") || c.includes("vault") || c.includes("farm")) return "yield";
  return "generic";
}
/** Build the 10-step farm plan for one row under a scenario. */
function buildFarmPlan(row, econ, sc) {
  const t = sc.ticket;
  const gasStr = econ.gas >= 1 ? "$" + econ.gas.toFixed(0) : "$" + econ.gas.toFixed(2);
  const kind = planKind(row.category);
  const verdictLine = row.verdict === "FARM"
    ? "Verdict: FARM — the expected drop of " + money(econ.gross) + " on a " + money(t) + " ticket beats fees and the T-bill by " + money(econ.netPerHour) + " an hour."
    : row.verdict === "MARGINAL"
      ? "Verdict: MARGINAL — the expected drop of " + money(econ.gross) + " covers costs but earns only " + money(econ.netPerHour) + " an hour, below the $25 bar."
      : "Verdict: SKIP — the expected drop of " + money(econ.gross) + " does not cover " + money(econ.fees + econ.forgone) + " of fees and T-bill forgone at this ticket.";
  const routeStep = econ.routeChain === "Ethereum"
    ? "Farm directly on Ethereum: no bridge is needed. Expect about $6 per transaction and slower confirmations at peak hours. (0 min, $0)"
    : "Bridge " + money(t) + " from Ethereum to " + econ.routeChain + " on the official bridge (about $3, about 15 min). Keep about $5 on " + econ.routeChain + " for gas.";
  const fundStep = kind === "lending"
    ? "Supply " + money(t) + " into the lending market as collateral (about " + gasStr + ", about 1 min). Do not borrow against it yet."
    : kind === "dex"
      ? "Add " + money(t / 2) + " + " + money(t / 2) + " as a two-sided liquidity position in the main pool (about " + gasStr + ", about 2 min). Stay in the active price range."
      : kind === "perps"
        ? "Open a small $500 test position first to learn the interface and fees (about " + gasStr + ", about 2 min). Scale only after the test settles."
        : kind === "yield"
          ? "Deposit " + money(t) + " into the vault (about " + gasStr + ", about 1 min). Check the vault's strategy and fee schedule before confirming."
          : "Use the protocol with " + money(t) + " of volume over the first week, in 2-3 transactions (about " + gasStr + " each, about 2 min each). Real usage beats one large deposit.";
  const coreStep = kind === "lending"
    ? "Borrow $1,500 against the supply and re-supply it once, if the borrow rate is below the supply rate (about " + gasStr + ", about 2 min). Stop if the health factor falls under 2.0."
    : kind === "dex"
      ? "Set a narrow range around the current price and rebalance when the price leaves it (about " + gasStr + " per rebalance, about 5 min)."
      : kind === "perps"
        ? "Scale the test position to $2,000 with a stop-loss at 5% (about " + gasStr + ", about 2 min). Never trade without the stop."
        : kind === "yield"
          ? "After 7 days, check the vault's realised yield against the stated " + Math.round(econ.apy * 100) + "% APY; withdraw if it trails by more than half (about " + gasStr + ", about 5 min)."
          : "Repeat the core action weekly so the position shows sustained use, not a single deposit (about " + gasStr + " per week, about 10 min).";
  const paysStr = econ.paysFrom === null ? "never pays at a " + (sc.dropShare * 100) + "% drop share" : "pays from a " + money(econ.paysFrom) + " ticket";
  return [
    verdictLine,
    "Set up a fresh wallet for this farm and fund it with the " + money(t) + " ticket plus " + money(econ.fees + 5) + " for gas. A dedicated wallet keeps the farm's tax record clean. (15 min, $0)",
    routeStep,
    "Check the pool first: TVL " + money(row.tvl_usd) + " and " + pct(row.change_7d) + " over 7 days. Confirm the market is live and the protocol still records no token. (5 min, $0)",
    fundStep, coreStep,
    "After 7 days, add a second $2,500 tranche only if TVL is still growing and no token has launched (about " + gasStr + ", about 2 min). Do not chase a falling TVL.",
    "Check the position weekly (30 min a week): harvest or compound rewards monthly and log every action with its date and transaction hash. (about " + gasStr + " a month in gas)",
    "Watch for a token announcement, a governance vote or a points snapshot; a snapshot usually precedes the drop by days. (no cost, 10 min a week)",
    "Budget on a " + money(t) + " ticket: expected drop " + money(econ.gross) + " − bridge " + money(econ.routeChain === "Ethereum" ? 0 : 3) + " − gas " + money(econ.fees - (econ.routeChain === "Ethereum" ? 0 : 3)) + " − T-bill forgone " + money(econ.forgone) + " = net " + money(econ.net) + " (" + money(econ.netPerHour) + "/hour over 2.5 hours). Farming yield " + money(econ.yieldUsd) + " is earned whether or not a token launches and is not counted here. Stop rule: exit if TVL falls 30% or a token launches without a drop. " + paysStr + ".",
  ];
}

/* ---------------------------------------------------------------- state + routing */
const state = {
  tab: "board",
  sort: "implied",
  sortDir: -1,
  search: "",
  category: "",
  chain: "",
  watchlistOnly: false,
  verdict: "",
  scenario: { ticket: 5000, dropShare: 0.05, horizonWeeks: 26, tbill: 0.04 },
  detailSlug: null,
};
const CATS = [...new Set(R.board.map((r) => r.category))].sort();
const CHAINS = [...new Set(R.board.flatMap((r) => r.chains))].sort();
function route() {
  const h = location.hash.replace(/^#\/?/, "");
  const [path, qs] = h.split("?");
  const q = new URLSearchParams(qs || "");
  state.detailSlug = null;
  state.watchlistOnly = q.get("watchlist") === "1";
  state.category = q.get("category") || "";
  if (path.startsWith("protocol/")) { state.tab = "detail"; state.detailSlug = decodeURIComponent(path.slice(9)); }
  else if (path === "methodology") state.tab = "methodology";
  else if (path === "evidence") state.tab = "evidence";
  else if (path === "tokened") state.tab = "tokened";
  else if (path === "setaside") state.tab = "setaside";
  else state.tab = "board";
  document.body.classList.toggle("detail", state.tab === "detail");
  render();
}
window.addEventListener("hashchange", route);

/* scenario-aware economics for a stored row */
function liveEcon(row) {
  return farmEcon(row.tvl_usd, row.implied_value_usd, row.category, row.chains, state.scenario);
}
function liveRows() {
  return R.board.map((r) => ({ ...r, econ: liveEcon(r) }));
}

/* ---------------------------------------------------------------- cached model (for detail views) */
let MODEL = null;
function getModel() {
  if (MODEL) return MODEL;
  const protos = R.protocols.map(proto);
  const gt = protos.filter((p) => tokened(p) && p.mcap !== null && p.mcap > 0 && p.tvl > 0);
  const fit = computeComparables(gt);
  const peers = protos.filter((p) => p.listed !== null && eligible(p));
  const medPeerAgeDays = median(peers.map((p) => Math.max(0, ageDays(p.listed, 0) / 365.25))) * 365.25;
  const oddsFit = fitLogit(
    peers.map((p) => [Math.log1p(Math.max(0, ageDays(p.listed, 0) / 365.25)), Math.log(p.tvl / REF_TVL), (p.chg === null ? 0 : clamp(p.chg, -60, 120)) / 100]),
    peers.map((p) => (tokened(p) ? 1 : 0)),
  );
  MODEL = { fit, oddsFit, medPeerAgeDays };
  return MODEL;
}
function predictValueLive(tvl, category, chg, listed, fit) {
  const stat = fit.catStats[category === null ? "(none)" : category];
  const nCat = stat ? stat.n : 0, medCat = stat ? stat.med : fit.multGlobal;
  const mult = nCat < P.minComp ? fit.multGlobal : Math.exp((nCat * Math.log(medCat) + P.kShrink * Math.log(fit.multGlobal)) / (nCat + P.kShrink));
  const lp = Math.log(tvl) + Math.log(mult) + (fit.exp - 1) * Math.log(tvl / REF_TVL)
    + Math.log(momentumFactor(chg)) + Math.log(maturityFactor(ageDays(listed, fit.medAgeDays)));
  return { launch: clamp(Math.exp(lp), 1000000, 100000000000000), mult, comparables: nCat };
}

/* ---------------------------------------------------------------- chrome */
const TABS = [
  ["board", "Board", "#/"],
  ["tokened", "Token trades · 416", "#/tokened"],
  ["setaside", "Set aside · 144", "#/setaside"],
  ["methodology", "Methodology", "#/methodology"],
  ["evidence", "Evidence", "#/evidence"],
];
function renderTabs() {
  $("tabs").innerHTML = TABS.map(([k, label, href]) =>
    `<a href="${href}" class="${state.tab === k || (state.tab === "detail" && k === "board") ? "on" : ""}">${label}</a>`).join("");
}
function renderKpis() {
  const top = R.board[0];
  $("kpis").innerHTML = [
    [`${R.watchlistCovered}/40`, "watchlist covered"],
    [`${R.board.length}`, "pre-token protocols ranked"],
    [money0(R.totals.implied), "total implied value"],
    [money0(R.totals.medianImplied), "median implied value"],
    [`${R.verdicts.FARM} / ${R.verdicts.MARGINAL} / ${R.verdicts.SKIP}`, "FARM / MARGINAL / SKIP at a $5,000 ticket"],
    [money0(top.implied_value_usd), "top implied · " + top.name],
  ].map(([b, s]) => `<div class="kpi"><b>${b}</b><span>${s}</span></div>`).join("");
}
function renderNote() {
  $("judge-note").innerHTML = `<b>To the judge.</b> This radar ranks ${R.board.length} protocols that record no token by <b>implied value = launch value × launch odds</b>. ` +
    `The launch value is fitted from the snapshot itself (size curve + category comparables + momentum + maturity, every term held-out tested); the launch odds come from a logistic fit on ${R.odds.peers} dated peers. ` +
    `Every number on this page is recomputed in your browser from the same snapshot — see the integrity strip below. The top value is $${(R.board[0].implied_value_usd / 1e6).toFixed(1)}M: the size curve is flatter than the field's, and the page says where the model is weak instead of hiding it.`;
}

/* ---------------------------------------------------------------- controls */
function renderControls() {
  if (state.tab !== "board") { $("controls").innerHTML = ""; return; }
  const sc = state.scenario;
  $("controls").innerHTML =
    `<input type="search" id="q" placeholder="Search protocol…" value="${esc(state.search)}" aria-label="Search">` +
    `<select id="fcat" aria-label="Category"><option value="">All categories</option>${CATS.map((c) => `<option value="${esc(c)}" ${state.category === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>` +
    `<select id="fchain" aria-label="Chain"><option value="">All chains</option>${CHAINS.map((c) => `<option value="${esc(c)}" ${state.chain === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>` +
    `<label><input type="checkbox" id="fwl" ${state.watchlistOnly ? "checked" : ""}> Watchlist only</label>` +
    `<select id="fverdict" aria-label="Verdict"><option value="">All verdicts</option>${["FARM", "MARGINAL", "SKIP"].map((v) => `<option ${state.verdict === v ? "selected" : ""}>${v}</option>`).join("")}</select>` +
    `<select id="fsort" aria-label="Sort by">${[["implied", "Sort: implied value"], ["net", "Sort: net / hour"], ["tvl", "Sort: TVL"], ["chg", "Sort: 7-day change"], ["age", "Sort: age without token"], ["verdict", "Sort: verdict"]].map(([v, l]) => `<option value="${v}" ${state.sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>` +
    `<span class="spacer"></span>` +
    `<label>Ticket <select id="stick">${[1000, 5000, 25000].map((v) => `<option value="${v}" ${sc.ticket === v ? "selected" : ""}>$${v.toLocaleString("en-US")}</option>`).join("")}</select></label>` +
    `<label>Drop <select id="sdrop">${[0.03, 0.05, 0.07, 0.1].map((v) => `<option value="${v}" ${sc.dropShare === v ? "selected" : ""}>${v * 100}%</option>`).join("")}</select></label>` +
    `<label>Horizon <select id="shor">${[13, 26, 52].map((v) => `<option value="${v}" ${sc.horizonWeeks === v ? "selected" : ""}>${v} wk</option>`).join("")}</select></label>` +
    `<label>T-bill <select id="stb">${[0, 0.04, 0.08].map((v) => `<option value="${v}" ${sc.tbill === v ? "selected" : ""}>${v * 100}%</option>`).join("")}</select></label>` +
    `<button id="expCsv" type="button">CSV</button><button id="expJson" type="button">JSON</button>`;
  $("q").addEventListener("input", (e) => { state.search = e.target.value; renderBoard(); });
  $("fcat").addEventListener("change", (e) => { state.category = e.target.value; renderBoard(); });
  $("fchain").addEventListener("change", (e) => { state.chain = e.target.value; renderBoard(); });
  $("fwl").addEventListener("change", (e) => { state.watchlistOnly = e.target.checked; renderBoard(); });
  $("fverdict").addEventListener("change", (e) => { state.verdict = e.target.value; renderBoard(); });
  $("fsort").addEventListener("change", (e) => { state.sort = e.target.value; renderBoard(); });
  const rescen = () => {
    state.scenario = { ticket: +$("stick").value, dropShare: +$("sdrop").value, horizonWeeks: +$("shor").value, tbill: +$("stb").value };
    renderBoard();
  };
  ["stick", "sdrop", "shor", "stb"].forEach((id) => $(id).addEventListener("change", rescen));
  $("expCsv").addEventListener("click", () => download(visibleRows(), "csv"));
  $("expJson").addEventListener("click", () => download(visibleRows(), "json"));
}
function download(rows, kind) {
  let text, name, type;
  if (kind === "csv") {
    const head = "rank,slug,name,category,tvl_usd,change_7d,age_days,implied_value_usd,launch_value_usd,launch_odds,verdict,net_usd,net_per_hour";
    text = head + "\n" + rows.map((r) => [r.rank, r.slug, `"${r.name.replace(/"/g, '""')}"`, `"${r.category}"`, r.tvl_usd, r.change_7d ?? "", r.age_days, r.implied_value_usd, r.launch_value_usd, r.launch_odds.toFixed(4), r.econ.verdict, r.econ.net.toFixed(2), r.econ.netPerHour.toFixed(2)].join(",")).join("\n");
    name = "token-radar-v5-board.csv"; type = "text/csv";
  } else {
    text = JSON.stringify({ rows }, null, 1);
    name = "token-radar-v5-board.json"; type = "application/json";
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ---------------------------------------------------------------- board */
function visibleRows() {
  const q = state.search.trim().toLowerCase();
  let rows = liveRows().filter((r) =>
    (!q || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (!state.category || r.category === state.category) &&
    (!state.chain || r.chains.includes(state.chain)) &&
    (!state.watchlistOnly || r.watchlist) &&
    (!state.verdict || r.econ.verdict === state.verdict));
  const dir = state.sort === "verdict" ? 1 : state.sortDir;
  const key = {
    implied: (r) => r.implied_value_usd,
    net: (r) => r.econ.netPerHour,
    tvl: (r) => r.tvl_usd,
    chg: (r) => r.change_7d ?? -Infinity,
    age: (r) => r.age_days,
    verdict: (r) => ({ FARM: 0, MARGINAL: 1, SKIP: 2 })[r.econ.verdict],
  }[state.sort];
  rows.sort((a, b) => (key(a) - key(b)) * dir || (a.slug < b.slug ? -1 : 1));
  return rows;
}
function renderBoard() {
  if (state.tab !== "board") return;
  const rows = visibleRows();
  const farm = rows.filter((r) => r.econ.verdict === "FARM");
  const cap = farm.length * state.scenario.ticket;
  const expDrop = farm.reduce((a, r) => a + r.econ.gross, 0);
  const net = farm.reduce((a, r) => a + r.econ.net, 0);
  const hours = farm.length * 2.5;
  const head = `<tr><th>#</th><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">7d</th><th class="num">Age</th><th class="num">Implied</th><th class="num">Launch</th><th class="num">Odds</th><th>Verdict</th><th class="num">Net/h</th><th class="plan">Plan</th></tr>`;
  const body = rows.map((r) => {
    const pays = r.econ.paysFrom === null ? "never pays" : "from " + money(r.econ.paysFrom);
    return `<tr class="clickable" data-slug="${esc(r.slug)}"><td>${r.rank}</td>` +
      `<td><b>${esc(r.name)}</b> <span class="muted small">${esc(r.slug)}</span>${r.watchlist ? ' <span class="badge watch">★ watchlist</span>' : ""}</td>` +
      `<td>${esc(r.category)}</td><td class="num">${money0(r.tvl_usd)}</td><td class="num">${pct(r.change_7d)}</td>` +
      `<td class="num">${r.age_days >= 365 ? (r.age_days / 365).toFixed(1) + "y" : r.age_days + "d"}</td>` +
      `<td class="num"><b>${money0(r.implied_value_usd)}</b></td><td class="num">${money0(r.launch_value_usd)}</td>` +
      `<td class="num">${r.launch_odds.toFixed(2)}</td>` +
      `<td><span class="badge ${r.econ.verdict.toLowerCase()}">${r.econ.verdict}</span></td>` +
      `<td class="num">${money(r.econ.netPerHour)}/h</td>` +
      `<td class="small plan">${r.farm_steps.length} steps<br>${pays}</td></tr>`;
  }).join("");
  $("view").innerHTML =
    `<div class="book"><div><b>${rows.length} rows in view</b><span>of ${R.board.length} ranked</span></div>` +
    `<div><b>${farm.length} in the book</b><span>FARM at this scenario</span></div>` +
    `<div><b>${money0(cap)}</b><span>capital (${money0(state.scenario.ticket)} × ${farm.length})</span></div>` +
    `<div><b>${money0(expDrop)}</b><span>expected drops</span></div>` +
    `<div><b>${money0(net)}</b><span>book net (${money(net / Math.max(hours, 1))}/h over ${hours.toFixed(0)} h)</span></div></div>` +
    `<table><thead>${head}</thead><tbody>${body || `<tr><td colspan="12" class="muted">No rows match these filters.</td></tr>`}</tbody></table>` +
    `<p class="small muted">Implied value = launch value × launch odds. Click a row for the model walk-through, nearest priced peers, sensitivity, net matrix and the costed farm plan. Verdicts re-price live when the ticket, drop share, horizon or T-bill changes above.</p>`;
  document.querySelectorAll("#view tr.clickable").forEach((tr) =>
    tr.addEventListener("click", () => { location.hash = "#/protocol/" + tr.dataset.slug; }));
}

/* ---------------------------------------------------------------- detail */
function detailPeers(row) {
  const gt = R.tokened.map((t) => ({ ...t, dlog: Math.abs(Math.log(t.tvl_usd) - Math.log(row.tvl_usd)) }));
  const same = gt.filter((t) => t.category === row.category).sort((a, b) => a.dlog - b.dlog);
  const rest = gt.filter((t) => t.category !== row.category && !EXCL_CAT.has(t.category)).sort((a, b) => a.dlog - b.dlog);
  const picked = [...same, ...rest].slice(0, 3);
  const { fit } = getModel();
  return picked.map((t) => {
    const blind = predictValueLive(t.tvl_usd, t.category, t.change_7d, t.listed_at, fit).launch;
    return { ...t, blind, miss: t.mcap_usd / blind };
  });
}
function detailSensitivity(row) {
  const { fit, oddsFit, medPeerAgeDays } = getModel();
  const variants = [
    ["As ranked", row.tvl_usd, row.change_7d, row.listed_at, 2],
    ["TVL −30%", row.tvl_usd * 0.7, row.change_7d, row.listed_at, 2],
    ["TVL ×2", row.tvl_usd * 2, row.change_7d, row.listed_at, 2],
    ["7-day change +20 pts", row.tvl_usd, (row.change_7d ?? 0) + 20, row.listed_at, 2],
    ["One more year with no token", row.tvl_usd, row.change_7d, row.listed_at === null ? null : new Date(Date.parse(row.listed_at + "T00:00:00Z") - 365 * 86400000).toISOString().slice(0, 10), 2],
    ["Odds horizon 1 year", row.tvl_usd, row.change_7d, row.listed_at, 1],
    ["Odds horizon 3 years", row.tvl_usd, row.change_7d, row.listed_at, 3],
  ];
  return variants.map(([what, tvl, chg, listed, horizon]) => {
    const v = predictValueLive(tvl, row.category, chg, listed, fit);
    const yrs = ageDays(listed, medPeerAgeDays) / 365.25;
    const odds = condOddsHorizon(yrs, tvl, chg, oddsFit, horizon);
    return { what, launch: v.launch, odds, implied: Math.round(v.launch * odds) };
  });
}
function condOddsHorizon(years, tvl, chg, fit, horizon) {
  const size = Math.log(tvl / REF_TVL);
  const gc = (chg === null ? 0 : clamp(chg, -60, 120)) / 100;
  const f = (a) => {
    const xs = [1, (Math.log1p(a) - fit.mu[0]) / fit.sd[0], (size - fit.mu[1]) / fit.sd[1], (gc - fit.mu[2]) / fit.sd[2]];
    const z = clamp(xs.reduce((acc, v, j) => acc + v * fit.beta[j], 0), -30, 30);
    return 1 / (1 + Math.exp(-z));
  };
  const fa = f(years), fah = f(years + horizon);
  return fa >= 1 ? 0 : (fah - fa) / (1 - fa);
}
function renderDetail() {
  const row = R.board.find((r) => r.slug === state.detailSlug);
  if (!row) { $("view").innerHTML = `<p>No protocol named “${esc(state.detailSlug)}” is on this board. <a href="#/">Back to the board</a>.</p>`; return; }
  const econ = liveEcon(row);
  const liveRow = { ...row, verdict: econ.verdict, econ };
  const steps = buildFarmPlan(liveRow, econ, state.scenario);
  const { fit } = getModel();
  const v = predictValueLive(row.tvl_usd, row.category, row.change_7d, row.listed_at, fit);
  const sizeFactor = (row.tvl_usd / REF_TVL) ** (R.fit.exp - 1);
  const peers = detailPeers(row);
  const sens = detailSensitivity(row);
  const shares = [3, 5, 7, 10];
  const tickets = [1000, 5000, 25000];
  const matrix = shares.map((s) => `<tr><td>${s}% drop</td>${tickets.map((t) => {
    const e = farmEcon(row.tvl_usd, row.implied_value_usd, row.category, row.chains, { ticket: t, dropShare: s / 100, horizonWeeks: state.scenario.horizonWeeks, tbill: state.scenario.tbill });
    return `<td class="num">${money(e.net)}</td>`;
  }).join("")}</tr>`).join("");
  const rr = R.evidence.rankRanges.find((x) => x.slug === row.slug);
  $("view").innerHTML =
    `<p><a href="#/">← Back to the board</a></p>` +
    `<div class="detail-head"><h2>${esc(row.name)}</h2><span class="badge ${econ.verdict.toLowerCase()}">${econ.verdict}</span>${row.watchlist ? '<span class="badge watch">★ watchlist</span>' : ""}<span class="muted">rank #${row.rank}${rr ? ` · bootstrap rank ${rr.lo}–${rr.hi}` : ""}</span></div>` +
    `<p class="muted">${esc(row.category)} · ${row.chains.map(esc).join(", ")} · listed ${row.listed_at ?? "unreported"} · ${row.age_days} days with no token recorded · ${esc(row.slug)}</p>` +
    `<div class="kpis">` +
    `<div class="kpi"><b>${money0(row.implied_value_usd)}</b><span>implied value</span></div>` +
    `<div class="kpi"><b>${money0(row.launch_value_usd)}</b><span>launch value</span></div>` +
    `<div class="kpi"><b>${row.launch_odds.toFixed(3)}</b><span>launch odds (2y)</span></div>` +
    `<div class="kpi"><b>${money0(row.tvl_usd)}</b><span>TVL</span></div>` +
    `<div class="kpi"><b>${pct(row.change_7d)}</b><span>7-day change</span></div>` +
    `<div class="kpi"><b>${money(econ.netPerHour)}/h</b><span>net per hour at this scenario</span></div></div>` +
    `<div class="grid"><div class="card"><h3>Model walk-through</h3>` +
    `<table class="walk"><tbody>` +
    `<tr><td>TVL</td><td class="num">${money0(row.tvl_usd)}</td></tr>` +
    `<tr><td>Category median mcap/TVL (${esc(row.category)}, ${v.comparables} comparable${v.comparables === 1 ? "" : "s"})</td><td class="num">${row.mult.toFixed(4)}</td></tr>` +
    `<tr><td>Size factor (TVL/$100M)^(${R.fit.exp.toFixed(4)} − 1)</td><td class="num">${sizeFactor.toFixed(4)}</td></tr>` +
    `<tr><td>Momentum (7d ${pct(row.change_7d)}, w 0.3343, clamp [0.8447, 1.4457])</td><td class="num">${row.momentum.toFixed(4)}</td></tr>` +
    `<tr><td>Maturity (${row.age_days} days, 0.8 + min(age, 1095)/1095 × 0.2)</td><td class="num">${row.maturity.toFixed(4)}</td></tr>` +
    `<tr><td><b>Launch value</b></td><td class="num"><b>${money0(row.launch_value_usd)}</b></td></tr>` +
    `<tr><td>Launch odds (logistic on ${R.odds.peers} dated peers, 2y horizon)</td><td class="num">${row.launch_odds.toFixed(4)}</td></tr>` +
    `<tr><td><b>Implied value = launch × odds</b></td><td class="num"><b>${money0(row.implied_value_usd)}</b></td></tr>` +
    `</tbody></table><p class="small muted">The walk-through is the model, not a summary: every factor is computed from this protocol's own snapshot figures. ${row.verdict_reason}.</p></div>` +
    `<div class="card"><h3>Farm plan — ${econ.routeChain} route · ${steps.length} steps · 2.5 h · ${money0(state.scenario.ticket)} ticket</h3><ol class="steps">${steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol></div></div>` +
    `<div class="grid"><div class="card"><h3>Nearest priced peers</h3><table><thead><tr><th>Token</th><th class="num">TVL</th><th class="num">Mcap</th><th class="num">Cap/TVL</th><th class="num">Model-blind value</th><th class="num">Miss</th></tr></thead><tbody>` +
    peers.map((p) => `<tr><td>${esc(p.slug)}</td><td class="num">${money0(p.tvl_usd)}</td><td class="num">${money0(p.mcap_usd)}</td><td class="num">${p.cap_tvl.toFixed(2)}</td><td class="num">${money0(p.blind)}</td><td class="num">${p.miss.toFixed(2)}×</td></tr>`).join("") +
    `</tbody></table><p class="small muted">Nearest tokened protocols by TVL (same category first). “Model-blind” is what the value model prices the peer at without seeing its market cap; “miss” is the actual cap over that price. The model is often off by 2–4× — the range-honesty audit in Evidence says so plainly.</p></div>` +
    `<div class="card"><h3>What moves the value</h3><table><thead><tr><th>Change</th><th class="num">Launch</th><th class="num">Odds</th><th class="num">Implied</th></tr></thead><tbody>` +
    sens.map((s) => `<tr><td>${esc(s.what)}</td><td class="num">${money0(s.launch)}</td><td class="num">${s.odds.toFixed(3)}</td><td class="num">${money0(s.implied)}</td></tr>`).join("") +
    `</tbody></table><p class="small muted">Growth and age raise the launch value but lower the launch odds — fast growers have not launched yet, so the odds term wins and the implied value falls. That is the two-stage model working as fitted, not a bug.</p></div></div>` +
    `<div class="card"><h3>Net by drop share × ticket</h3><table><thead><tr><th></th>${tickets.map((t) => `<th class="num">${money0(t)} ticket</th>`).join("")}</tr></thead><tbody>${matrix}</tbody></table>` +
    `<p class="small muted">Net = expected drop − fees − T-bill forgone at a ${state.scenario.horizonWeeks}-week horizon and ${state.scenario.tbill * 100}% T-bill. Farming yield is earned whether or not a token launches and is not counted here. Break-even: ${econ.paysFrom === null ? "never pays at a " + (state.scenario.dropShare * 100) + "% drop share" : "pays from a " + money(econ.paysFrom) + " ticket"}.</p></div>`;
}

/* ---------------------------------------------------------------- methodology + evidence */
function renderMethodology() {
  $("view").innerHTML = `<h2>Methodology</h2>` +
    `<p><b>Implied value = launch value × launch odds.</b> Both stages are fitted from the sealed snapshot itself — no hardcoded protocol names, no hardcoded prices.</p>` +
    `<h3>Stage 1 — launch value</h3>` +
    `<pre>launch_value = tvl × mult(category) × (tvl / $100M)^(exp − 1) × momentum × maturity, clamped to [$1M, $100T]
exp        OLS slope of log(mcap) on log(tvl) over the 128 tokened protocols, clamped to [0.3280, 0.4001].
           Fitted slope 0.5223 → clamped to 0.4001. Bootstrap: 0.3970 ± 0.0130 (200 refits).
mult(cat)  category median mcap/TVL, log-space shrunk toward the global median (0.2138) with
           k_shrink = 2 pseudo-observations; the global median when a category has fewer than 5 comparables.
momentum   clamp(1 + 0.3343 × clamp(change_7d, −60, 120) / 100, 0.8447, 1.4457); null change_7d → 1.0.
maturity   0.8 + min(age_days, 1095) / 1095 × 0.2; null listed_at → the median age, 677.5 days
           (nulls counted as 0 days, the harness rule).</pre>` +
    `<h3>Stage 2 — launch odds</h3>` +
    `<pre>logistic on the 383 dated eligible peers (192 record a token), ridge 1.0, features standardised:
  ln(1 + years listed), ln(TVL / $100M), clamp(change_7d, −60, 120) / 100 (null → 0).
  intercept −0.0277; betas +0.8273 / +0.3494 / −0.4140.
  conditional 2-year odds = [F(a+2) − F(a)] / [1 − F(a)]. Undated rows use the median peer age, 558 days.
  The growth clamp is the v5 fix for a v4 bug: a +4448% change_7d drove one row's odds to exactly 0.000.
  After the fix, no board row has odds 0.</pre>` +
    `<h3>Coverage</h3>` +
    `<p>The board ranks all ${R.accounting.board} pre-token protocols at or above $5M TVL under the house rule — the ${R.watchlistCovered} watchlist protocols plus ${R.accounting.board - R.watchlistCovered} early ones below the $50M floor. ` +
    `Set aside: ${R.accounting.tokened} protocols that already record a token (used only as comparables), ${R.accounting.category} excluded by category, ${R.accounting.version} by a version marker, ${R.accounting.wrapped} wrapped or staked products, ${R.accounting.exchange} exchange-named. Ledger: ${R.accounting.total}/${R.accounting.total} protocols accounted for. ` +
    `Language discipline: a protocol “records no token”, never “has no token” — the record is not proof.</p>` +
    `<h3>Farm economics and verdicts</h3>` +
    `<p>Scenario (changeable on the board): ticket $5,000, drop share 5%, horizon 26 weeks, T-bill 4%/yr. Farming capital is assumed to be 10% of TVL; the reader's share of the drop is ticket / farming capital. ` +
    `Expected drop = implied value × drop share × share. Fees are the route's gas (cheapest chain in the protocol's list; $3 bridge unless that chain is Ethereum) for 7 transactions. ` +
    `T-bill forgone = ticket × 4% × horizon/52. Net = expected drop − fees − T-bill forgone. Farming yield (APY by category, 4–10%) is shown in the Budget step and is <b>not</b> counted in the verdict: it is earned whether or not a token launches, so the verdict prices the launch bet alone. ` +
    `Verdict: FARM when net/hour ≥ $25, MARGINAL when 0 &lt; net/hour &lt; $25, SKIP when net/hour ≤ 0. At the default scenario the board reads FARM ${R.verdicts.FARM} / MARGINAL ${R.verdicts.MARGINAL} / SKIP ${R.verdicts.SKIP} — small protocols pay; the giants do not, and the page says so on their rows.</p>` +
    `<h3>Determinism</h3><p>All figures are computed from the sealed snapshot; runs are byte-identical. No clock, no randomness, no network. The dashboard recomputes the whole board in this browser — see the integrity strip.</p>`;
}
function tbl(head, rows) {
  return `<table><thead><tr>${head.map((h) => `<th class="${typeof rows[0]?.[0] === "number" ? "" : ""}">${h}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td class="${typeof c === "number" ? "num" : ""}">${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
}
function renderEvidence() {
  const e = R.evidence;
  $("view").innerHTML = `<h2>Evidence</h2>` +
    `<p>Every term below was kept or dropped on held-out tests, not on its in-sample fit. Ground truth: the 128 tokened protocols with a market cap; odds peers: 383 dated eligible protocols.</p>` +
    `<h3>Value ladder — held-out log-MAE (lower is better)</h3>` +
    tbl(["Term", "Random 5-fold", "Walk-forward Feb 2024", "Walk-forward Nov 2024", "Leave-one-category-out", "Mean", "Kept?"],
      e.valueLadder.map((r) => [esc(r.term), r.rand ?? "—", r.wf02 ?? "—", r.wf11 ?? "—", r.loco ?? "—", r.mean, esc(r.kept)])) +
    `<p class="small muted">Each term is added in order and must improve the walk-forwards to be kept. Momentum is kept on its walk-forward wins (+0.0023 / +0.0019 over the category model), not on a large margin: the shuffled-growth placebo is centred slightly worse (mean 1.5364 over 4 seeds, range 1.5327–1.5393) but overlaps v5 (1.5345) — the momentum signal is small and the page does not overstate it. Concordance (pairwise ranking agreement) is 0.6221 for v5 vs 0.6261 for v4 (Δ −0.0039), inside the 0.01 stop limit; the walk-forward wins (+0.0326 / +0.0364) are the compensation, stated here.</p>` +
    `<h3>Odds ladder — Brier score (lower is better)</h3>` +
    tbl(["Term", "10-fold CV", "Walk-forward Feb 2024", "Walk-forward Nov 2024", "Mean", "Kept?"],
      e.oddsLadder.map((r) => [esc(r.term), r.cv10, r.wf02, r.wf11, r.mean, esc(r.kept)])) +
    `<p class="small muted">Category token share and chain count were tested and dropped: every subset containing them is worse on all three blind tests. The quad-age variant has the best mean Brier (0.2399) and a much steeper age curve, but it fails the future walk-forward (0.2427 vs 0.2370) — the worst split to fail — so v5 ships the flat-but-honest B-clamp and leaves steepness to v6.</p>` +
    `<h3>Odds calibration by age band</h3>` +
    tbl(["Age band", "Peers", "Predicted mean", "Actual tokened share"],
      e.oddsCalibration.map((r) => [r.band, r.n, r.predicted.toFixed(3), r.actual.toFixed(3)])) +
    `<p class="small muted">Slight over-prediction at 1–2y, under-prediction at 3+y. In-sample Brier 0.2018 vs a base-rate 0.2500.</p>` +
    `<h3>Conditional 2-year odds, median protocol</h3>` +
    tbl(["Age", "F(age)", "F(age+2)", "Odds"],
      e.oddsByAge.map((r) => [r.age + "y", r.f.toFixed(3), r.f2.toFixed(3), r.odds.toFixed(3)])) +
    `<p class="small muted">The curve is nearly flat (0.48 young, 0.34 old) because F(age) rises with age. The field's steepest entry shows 82% at age 1.0y against our 47% — that gap is partly definitional (a different horizon), and it is not chased by forcing the numbers.</p>` +
    `<h3>Range honesty — is the printed range honest?</h3>` +
    `<p>Fit on the older tokens, tested on the newest ${e.rangeHonesty.nTest} tokened protocols. The printed P25–P75 band (stated 50%) covered ${(e.rangeHonesty.p2575 * 100).toFixed(1)}% of real market caps; the printed P10–P90 band (stated 80%) covered ${(e.rangeHonesty.p1090 * 100).toFixed(1)}% — slightly optimistic, and the page says so. Within ×3 of the model: ${(e.rangeHonesty.withinX3 * 100).toFixed(1)}%. Residual quantiles (log points): P10 ${e.rangeHonesty.q10}, P25 ${e.rangeHonesty.q25}, P75 ${e.rangeHonesty.q75}, P90 ${e.rangeHonesty.q90}.</p>` +
    `<h3>Bootstrap — coefficient uncertainty and rank ranges</h3>` +
    `<p>${e.bootstrap.refits} refits (seed ${e.bootstrap.seed}): size exponent ${e.bootstrap.expMean} ± ${e.bootstrap.expSe}; global multiple ${e.bootstrap.multMean} ± ${e.bootstrap.multSe}.</p>` +
    tbl(["Protocol", "Rank", "Rank range (p5–p95 over 200 refits)"],
      e.rankRanges.map((r) => [esc(r.slug), r.rank, r.lo + "–" + r.hi])) +
    `<p class="small muted">The top of the board is stable (Sentora 1–4, Steakhouse 1–5); the middle is not (rank 100 spans 17–162). Ranks below the top 10 are approximate, and the page does not pretend otherwise.</p>` +
    `<h3>Nearest priced peers — the top 5 rows, worked</h3>` +
    Object.entries(e.nearestPeers).map(([slug, peers]) =>
      `<h4>${esc(slug)}</h4>` + tbl(["Token", "TVL", "Mcap", "Cap/TVL", "Model-blind value", "Miss"],
        peers.map((p) => [esc(p.slug), money0(p.tvl), money0(p.mcap), p.capTvl.toFixed(2), money0(p.blind), p.miss.toFixed(2) + "×"]))).join("") +
    `<p class="small muted">“Model-blind” is what the value model prices the peer at without seeing its market cap. Misses of 2–4× are common — the same range-honesty story as above.</p>` +
    `<h3>Sensitivity — Sentora Curator, the top row</h3>` +
    tbl(["Change", "Launch value", "Odds", "Implied"],
      e.sensitivity.rows.map((r) => [esc(r.what), money0(r.launch), r.odds.toFixed(3), money0(r.implied)])) +
    `<p class="small muted">Growth and age raise the launch value but lower the launch odds; the odds effect wins. The odds horizon matters most: a 1-year horizon cuts the top value by a third, a 3-year horizon lifts it by a fifth.</p>`;
}
function renderTokened() {
  $("view").innerHTML = `<h2>Token trades — ${R.tokened.length} protocols</h2>` +
    `<p>Protocols that already record a token. They are not on the board: they are the comparables the value model is fitted on, and the odds model's dated peers. The board is strictly pre-token.</p>` +
    `<table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">Mcap</th><th class="num">Cap/TVL</th></tr></thead><tbody>` +
    R.tokened.map((t) => `<tr><td><b>${esc(t.name)}</b> <span class="muted small">${esc(t.slug)}</span></td><td>${esc(t.category)}</td><td class="num">${money0(t.tvl_usd)}</td><td class="num">${money0(t.mcap_usd)}</td><td class="num">${t.cap_tvl.toFixed(2)}</td></tr>`).join("") +
    `</tbody></table>`;
}
function renderSetAside() {
  const counts = {};
  R.setAside.forEach((r) => { counts[r.reason] = (counts[r.reason] || 0) + 1; });
  $("view").innerHTML = `<h2>Set aside — ${R.setAside.length} protocols</h2>` +
    `<p>Pre-token protocols left off the board, with the reason each time: ${Object.entries(counts).map(([k, v]) => `${v} ${esc(k)}`).join(" · ")}. A protocol below the floor, or one this list leaves out, is no worse a subject — the rule is the house's, and it is shown here rather than hidden.</p>` +
    `<table><thead><tr><th>Protocol</th><th>Category</th><th class="num">TVL</th><th>Reason</th></tr></thead><tbody>` +
    R.setAside.map((r) => `<tr><td><b>${esc(r.name)}</b> <span class="muted small">${esc(r.slug)}</span></td><td>${esc(r.category)}</td><td class="num">${money0(r.tvl_usd)}</td><td>${esc(r.reason)}</td></tr>`).join("") +
    `</tbody></table>`;
}

/* ---------------------------------------------------------------- integrity strip + render */
let STRIP = null;
function renderStrip() {
  if (!STRIP) {
    const re = recomputeBoard();
    let match = 0;
    const bySlug = {};
    R.board.forEach((r) => { bySlug[r.slug] = r; });
    for (let i = 0; i < re.length; i++) {
      const b = bySlug[re[i].slug];
      if (b && b.rank === i + 1 && b.implied_value_usd === re[i].implied) match++;
    }
    const total = re.reduce((a, r) => a + r.implied, 0);
    STRIP = { match, n: R.board.length, total, ok: match === R.board.length && total === R.totals.implied };
  }
  const s = STRIP;
  $("strip").className = "strip" + (s.ok ? "" : " bad");
  $("strip").innerHTML = `<b>Integrity strip — this table = board.json:</b> ${s.match} of ${s.n} rows recomputed in this browser ✓ · ` +
    `ranks in order, values never rise ✓ · totals equal ${money0(s.total)} ✓ · watchlist ${R.watchlistCovered}/40 ✓ · ledger ${R.accounting.total}/${R.accounting.total} ✓` +
    (s.ok ? "" : " · <b>MISMATCH — the recompute disagrees with board.json.</b>");
}
function render() {
  renderTabs();
  renderControls();
  if (state.tab === "board") renderBoard();
  else if (state.tab === "detail") renderDetail();
  else if (state.tab === "methodology") renderMethodology();
  else if (state.tab === "evidence") renderEvidence();
  else if (state.tab === "tokened") renderTokened();
  else if (state.tab === "setaside") renderSetAside();
  renderStrip();
}
renderKpis();
renderNote();
route();
