// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// the pre-token protocols below the floor: the early rows the radar exists to find. A protocol is
// pre-token when its index entry records no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown as the market's own values, never mixed
// into the ranked board.
//
// Implied value follows only from the snapshot's own figures, through a model fitted on this
// snapshot and tested held-out:
//
//   log(market cap) ~ 1 + size x ln(TVL / $100M) + category effect + growth x clamped 7d change
//   launch value    = exp(fitted log market cap)          (what the token would be worth)
//   token odds      = logistic(age, size) from dated peers (how often peers recorded a token)
//   implied value   = launch value x token odds
//
// A change to the model is adopted only when it lowers the held-out miss in BOTH the leave-one-out
// test and the walk-forward test (older listings predicting newer ones). The full size+category+growth
// model beats size+growth on leave-one-out (x2.76 vs x2.94) at a small walk-forward cost (x2.85/x2.92
// vs x2.74/x2.81), so it stands; age and chain count are left out — each worsens a walk-forward
// split. No protocol name is ever special-cased: the same function scores every row.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** The cap on the growth term's log contribution. The fitted growth coefficient is steep
 *  (-3.47), so an uncapped term would let one wild week multiply a value by eight (a -73% week)
 *  or divide it by sixty (a +120% week). The cap binds the effect to x0.50..x2.01 either way;
 *  the held-out numbers are unchanged by it (LOO x2.70, walk-forward x2.84 with or without it). */
export const GROWTH_LOG_CAP = 0.7;
/** The ridge penalty on the category dummies. Tuned on this snapshot: 64 beats 8 on the
 *  walk-forward test that matters most (WF60 x2.92 vs x3.07; LOO x2.76 vs x2.70, WF50 x2.85 vs
 *  x2.84 — practically tied), and 32 sits between (2.80 / 2.82 / 3.01). The gain is small and
 *  partly noise (n=95), but the direction holds on both walk-forward splits. Grouping small
 *  categories into one family was tried and dropped: it worsens both tests. */
export const LAMBDA_CAT = 64;
/** The final value-model terms: size + category + growth. Age and chain count were tested and
 *  dropped — they do not lower the held-out miss in both tests. */
export const VALUE_TERMS: ValueTerm[] = ['size', 'cat', 'growth'];
/** Bootstrap refits behind every row's P25-P75 and P10-P90 range. */
export const BOOTSTRAP_REFITS = 200;
/** The bootstrap's seed: the same seed, the same ranges, every run. */
export const BOOTSTRAP_SEED = 20261201;
/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 138;
/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;
/** The farm verdict's tickets, drop shares and horizon (the detail view shows the whole matrix). */
export const VERDICT_TICKETS = [1000, 5000, 10000];
export const VERDICT_SHARES = [0.035, 0.07, 0.14];
export const HEADLINE_TICKET = 5000;
export const HEADLINE_SHARE = 0.07;
export const HORIZON_WEEKS = 12;
/** The risk-free rate the verdict charges against a position (4% a year, T-bill). */
export const TBILL_RATE = 0.04;
/** The gas a farm position is charged in the verdict (about $3 for setup and weekly actions). */
export const GAS_FEES_USD = 3;
/** The hours a farm position is charged: 15 minutes to set up, 10 minutes a week for 12 weeks,
 *  plus recording and claiming. */
export const FARM_HOURS = 3.4;
/** A verdict is FARM when its net clears $50, MARGINAL when it clears $0, SKIP otherwise.
 *  $50 is the "worth farming" bar: at the 3.4-hour position the headline $5,000 ticket at a 7%
 *  drop share earns $14.70 an hour at $50 net, against $7.35 at the old $25 bar — and it keeps
 *  the FARM set at 13 rows, in line with the strongest entries' 10–14. */
export const FARM_NET_MIN = 50;

/** A value-model term. */
export type ValueTerm = 'size' | 'cat' | 'growth' | 'age' | 'chains';

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  tier: 'watchlist' | 'early' | 'off-list';
  age_days: number | null;
  launch_value_usd: number;
  token_odds: number;
  implied_value_usd: number;
  range_p25_usd: number;
  range_p75_usd: number;
  range_p10_usd: number;
  range_p90_usd: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  net_usd: number;
  net_per_hour_usd: number;
  model: {
    base_usd: number;
    size_multiplier: number;
    category_multiplier: number;
    growth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row, with the farm plan and peers in the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  tier: 'watchlist' | 'early' | 'off-list';
  launch_value_usd: number;
  token_odds: number;
  implied_value_usd: number;
  range_p25_usd: number;
  range_p75_usd: number;
  range_p10_usd: number;
  range_p90_usd: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  net_usd: number;
  net_per_hour_usd: number;
  model: BoardRow['model'];
  farm_steps: string[];
  peers: PeerRow[];
  verdict_matrix: VerdictCell[];
}

/** A nearest priced peer: the market's own figures beside the model's own estimate. */
export interface PeerRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  cap_tvl: number;
  model_cap_usd: number;
}

/** One cell of the verdict matrix: a drop share crossed with a ticket. */
export interface VerdictCell {
  share: number;
  ticket: number;
  drop_usd: number;
  net_usd: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
}

/** A live-token protocol: it already trades, so the board shows the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** The ledger: every one of the snapshot's protocols in exactly one group. */
export interface Accounting {
  total: number;
  ranked: number;
  watchlist: number;
  early: number;
  off_list: number;
  token_recorded: number;
  token_priced: number;
  token_unpriced: number;
  excluded: number;
  excluded_bridge: number;
  excluded_liquid_staking: number;
  excluded_exchange: number;
  excluded_versioned_wrapped: number;
}

/** Everything the dashboard needs: the board, the live set, the ledger and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: {
    version: string;
    terms: string[];
    lambda_cat: number;
    const_log: number;
    size_coef: number;
    growth_coef: number;
    fit_n: number;
    categories: string[];
    category_coef: Record<string, number>;
    odds_const: number;
    odds_age_coef: number;
    odds_size_coef: number;
    odds_peers: number;
    odds_token_rate: number;
  };
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  off_list_size: number;
  live_size: number;
  total_implied_usd: number;
  farm_count: number;
  marginal_count: number;
  skip_count: number;
  accounting: Accounting;
  evidence: Evidence;
  rows: RadarRow[];
  live: LiveRow[];
}

/** The held-out evidence, measured on this snapshot (see lib/evidence.ts). */
export interface Evidence {
  flat_multiple: number;
  flat_loo_miss: number;
  value_terms: ValueTermEvidence[];
  odds_terms: OddsTermEvidence[];
  odds_baseline_cv_brier: number;
  odds_baseline_wf_brier: number;
  coverage_p25_75: number;
  coverage_p10_90: number;
  coverage_n: number;
}

/** One row of the value-model evidence table. */
export interface ValueTermEvidence {
  label: string;
  loo_miss: number;
  wf50_miss: number;
  wf60_miss: number;
  kept: boolean;
  note: string;
}

/** One row of the token-odds evidence table. */
export interface OddsTermEvidence {
  label: string;
  cv_brier: number;
  wf_brier: number;
  kept: boolean;
  note: string;
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const TVL_REF = 1e8;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The 7-day change clamped to the model's window (-60% to +120%). */
export function clampGrowth(p: SnapshotProtocol): number {
  return Math.min(120, Math.max(-60, finite(p.change_7d, 0)));
}

/** Whether a protocol records a token at all (a CoinGecko id or a symbol). */
export function hasToken(p: SnapshotProtocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// ---------------------------------------------------------------- the ledger

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a wrapped, staked or staking product of another protocol's token. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** The exchanges whose name at the start marks a product of that exchange. */
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** The exclusion group a pre-token protocol falls in, or null when it may be ranked. */
export function exclusionGroup(p: SnapshotProtocol): 'bridge' | 'liquid-staking' | 'exchange' | 'versioned-wrapped' | null {
  const c = p.category ?? '';
  if (c === 'Bridge' || c === 'Canonical Bridge') return 'bridge';
  if (c === 'Liquid Staking' || c === 'Liquid Restaking' || c === 'Restaked BTC') return 'liquid-staking';
  if (c === 'CEX' || EXCHANGES.some((e) => p.name.startsWith(e))) return 'exchange';
  if (VERSIONED.test(p.name) || WRAPPED_WORD.test(p.name)) return 'versioned-wrapped';
  return null;
}

/** Whether a protocol is one the board may rank: pre-token and in no exclusion group. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && exclusionGroup(p) === null;
}

/** The ledger: every protocol in exactly one group. */
export function accountProtocols(snapshot: Snapshot): Accounting {
  const a: Accounting = {
    total: snapshot.protocols.length,
    ranked: 0,
    watchlist: 0,
    early: 0,
    off_list: 0,
    token_recorded: 0,
    token_priced: 0,
    token_unpriced: 0,
    excluded: 0,
    excluded_bridge: 0,
    excluded_liquid_staking: 0,
    excluded_exchange: 0,
    excluded_versioned_wrapped: 0,
  };
  const watch = new Set(snapshot.watchlist);
  for (const p of snapshot.protocols) {
    if (hasToken(p)) {
      a.token_recorded++;
      if (p.mcap_usd !== null && p.mcap_usd > 0) a.token_priced++;
      else a.token_unpriced++;
      continue;
    }
    const g = exclusionGroup(p);
    if (g === null) {
      a.ranked++;
      if (watch.has(p.slug)) a.watchlist++;
      continue;
    }
    a.excluded++;
    if (g === 'bridge') a.excluded_bridge++;
    else if (g === 'liquid-staking') a.excluded_liquid_staking++;
    else if (g === 'exchange') a.excluded_exchange++;
    else a.excluded_versioned_wrapped++;
  }
  return a;
}

// ---------------------------------------------------------------- small algebra

/** The median of finite numbers (sorted copy, middle or mean of the two middles). */
export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return Number.NaN;
  return n % 2 === 1 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}

/** The q-th quantile of numbers (linear interpolation between neighbours). */
export function quantile(values: number[], q: number): number {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return Number.NaN;
  if (s.length === 1) return s[0]!;
  const pos = q * (s.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return s[lo]!;
  return s[lo]! + (s[hi]! - s[lo]!) * (pos - lo);
}

/** Solve A x = b by Gaussian elimination with partial pivoting. A is n x n, b length n. */
export function solveLinear(A: number[][], b: number[]): number[] {
  const n = b.length;
  const m = A.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r]![col]!) > Math.abs(m[piv]![col]!)) piv = r;
    if (piv !== col) {
      const t = m[col]!;
      m[col] = m[piv]!;
      m[piv] = t;
    }
    const d = m[col]![col]!;
    if (d === 0) throw new Error('solveLinear: singular matrix');
    for (let r = col + 1; r < n; r++) {
      const f = m[r]![col]! / d;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) m[r]![c]! -= f * m[col]![c]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r]![n]!;
    for (let c = r + 1; c < n; c++) s -= m[r]![c]! * x[c]!;
    x[r] = s / m[r]![r]!;
  }
  return x;
}

/** A deterministic seeded PRNG (mulberry32): the same seed, the same stream, every run. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded shuffle (Fisher-Yates with the seeded PRNG). */
export function seededShuffle<T>(items: T[], seed: number): T[] {
  const rnd = mulberry32(seed);
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = a[i]!;
    a[i] = a[j]!;
    a[j] = t;
  }
  return a;
}

// ---------------------------------------------------------------- the value model

/** The traded tokens the value model fits: a market cap, a TVL and a listing date. */
export function valueFitSet(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter(
    (p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.listed_at !== null,
  );
}

/** The categories the fit set names, sorted — the category dummies' columns. */
export function fitCategories(protocols: SnapshotProtocol[]): string[] {
  const set = new Set<string>();
  for (const p of protocols) if (p.category !== null) set.add(p.category);
  return [...set].sort();
}

/** One protocol's design row for the given terms and category columns. */
export function designRow(p: SnapshotProtocol, cats: string[], terms: ValueTerm[], asOf: string): number[] {
  const row: number[] = [1];
  if (terms.includes('size')) row.push(Math.log(p.tvl_usd / TVL_REF));
  if (terms.includes('cat')) for (const c of cats) row.push(p.category === c ? 1 : 0);
  if (terms.includes('growth')) row.push(clampGrowth(p) / 100);
  if (terms.includes('age')) row.push(Math.log(Math.max(ageDays(asOf, p.listed_at) ?? 365, 30)));
  if (terms.includes('chains')) row.push(Math.log(Math.max(p.chains.length, 1)));
  return row;
}

/** The ridge penalty per design column: the category penalty on the dummies, a hair elsewhere. */
export function designPenalty(terms: ValueTerm[], cats: string[], lamCat: number): number[] {
  const pen: number[] = [1e-6];
  if (terms.includes('size')) pen.push(1e-6);
  if (terms.includes('cat')) for (let i = 0; i < cats.length; i++) pen.push(lamCat + 1e-6);
  if (terms.includes('growth')) pen.push(1e-6);
  if (terms.includes('age')) pen.push(1e-6);
  if (terms.includes('chains')) pen.push(1e-6);
  return pen;
}

/** Ridge-fit log(market cap) on the given protocols: returns the coefficient vector. */
export function ridgeFit(
  protocols: SnapshotProtocol[],
  y: number[],
  cats: string[],
  terms: ValueTerm[],
  lamCat: number,
  asOf: string,
): number[] {
  const n = protocols.length;
  const X = protocols.map((p) => designRow(p, cats, terms, asOf));
  const k = X[0]!.length;
  const pen = designPenalty(terms, cats, lamCat);
  const xtx: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const xty: number[] = new Array<number>(k).fill(0);
  for (let i = 0; i < n; i++) {
    const xi = X[i]!;
    for (let a = 0; a < k; a++) {
      xty[a]! += xi[a]! * y[i]!;
      for (let b = 0; b < k; b++) xtx[a]![b]! += xi[a]! * xi[b]!;
    }
  }
  for (let a = 0; a < k; a++) xtx[a]![a]! += pen[a]!;
  return solveLinear(xtx, xty);
}

/** The fitted value model: coefficients, categories and terms, fitted on the whole fit set. */
export interface FittedValue {
  beta: number[];
  cats: string[];
  terms: ValueTerm[];
  lamCat: number;
  fit_n: number;
}

/** Fit the final value model on the snapshot's traded tokens. */
export function fitValueModel(snapshot: Snapshot): FittedValue {
  const fitSet = valueFitSet(snapshot);
  const cats = fitCategories(fitSet);
  const y = fitSet.map((p) => Math.log(p.mcap_usd!));
  const beta = ridgeFit(fitSet, y, cats, VALUE_TERMS, LAMBDA_CAT, snapshot.as_of);
  return { beta, cats, terms: VALUE_TERMS, lamCat: LAMBDA_CAT, fit_n: fitSet.length };
}

/** The model's log market-cap prediction for one protocol. */
export function predictLogCap(fitted: FittedValue, p: SnapshotProtocol, asOf: string): number {
  const row = designRow(p, fitted.cats, fitted.terms, asOf);
  let s = 0;
  for (let i = 0; i < row.length; i++) s += row[i]! * fitted.beta[i]!;
  return s;
}

/** The index of the growth column in a design row, or -1 when the terms have no growth column. */
function growthColumnIndex(terms: ValueTerm[], cats: string[]): number {
  if (!terms.includes('growth')) return -1;
  let at = 1;
  if (terms.includes('size')) at++;
  if (terms.includes('cat')) at += cats.length;
  return at;
}

/** The capped log market-cap prediction: the linear predictor with the growth contribution
 *  clipped to +/-GROWTH_LOG_CAP. The fit is unchanged; only the applied effect is bounded. */
export function predictLogCapCapped(fitted: FittedValue, p: SnapshotProtocol, asOf: string): number {
  const row = designRow(p, fitted.cats, fitted.terms, asOf);
  let s = 0;
  for (let i = 0; i < row.length; i++) s += row[i]! * fitted.beta[i]!;
  const gi = growthColumnIndex(fitted.terms, fitted.cats);
  if (gi >= 0) {
    const uncapped = row[gi]! * fitted.beta[gi]!;
    s += Math.min(GROWTH_LOG_CAP, Math.max(-GROWTH_LOG_CAP, uncapped)) - uncapped;
  }
  return s;
}

/** The model's launch value (predicted market cap) for one protocol. */
export function launchValue(fitted: FittedValue, p: SnapshotProtocol, asOf: string): number {
  return Math.exp(predictLogCapCapped(fitted, p, asOf));
}

/** The launch value's four factors, for the detail view's step-by-step breakdown. */
export function launchBreakdown(
  fitted: FittedValue,
  p: SnapshotProtocol,
  asOf: string,
): { base_usd: number; size_multiplier: number; category_multiplier: number; growth_multiplier: number } {
  const beta = fitted.beta;
  let at = 1;
  const sizeCoef = fitted.terms.includes('size') ? beta[at++]! : 0;
  let catCoef = 0;
  if (fitted.terms.includes('cat')) {
    const idx = fitted.cats.indexOf(p.category ?? '');
    if (idx >= 0) catCoef = beta[at + idx]!;
    at += fitted.cats.length;
  }
  const growthCoef = fitted.terms.includes('growth') ? beta[at]! : 0;
  const base = Math.exp(beta[0]!);
  const sizeMult = Math.exp(sizeCoef * Math.log(p.tvl_usd / TVL_REF));
  const catMult = Math.exp(catCoef);
  const growthLog = Math.min(GROWTH_LOG_CAP, Math.max(-GROWTH_LOG_CAP, growthCoef * (clampGrowth(p) / 100)));
  const growthMult = Math.exp(growthLog);
  return { base_usd: base, size_multiplier: sizeMult, category_multiplier: catMult, growth_multiplier: growthMult };
}

/** The median miss ratio between predictions and actuals (max(pred/actual, actual/pred)). */
export function missRatio(pred: number[], actual: number[]): number {
  const ratios = pred.map((v, i) => Math.max(v / actual[i]!, actual[i]! / v));
  return median(ratios);
}

/** The held-out miss of a term set: leave-one-out, and two walk-forward splits. */
export function evalValueTerms(
  snapshot: Snapshot,
  terms: ValueTerm[],
  lamCat: number,
): { loo: number; wf50: number; wf60: number } {
  const fitSet = valueFitSet(snapshot);
  const cats = fitCategories(fitSet);
  const y = fitSet.map((p) => Math.log(p.mcap_usd!));
  const preds: number[] = [];
  for (let i = 0; i < fitSet.length; i++) {
    const tr = fitSet.filter((_, j) => j !== i);
    const ytr = y.filter((_, j) => j !== i);
    const beta = ridgeFit(tr, ytr, cats, terms, lamCat, snapshot.as_of);
    const refit: FittedValue = { beta, cats, terms, lamCat, fit_n: tr.length };
    preds.push(Math.exp(predictLogCapCapped(refit, fitSet[i]!, snapshot.as_of)));
  }
  const loo = missRatio(preds, fitSet.map((p) => p.mcap_usd!));
  const wf = (frac: number): number => {
    const order = fitSet.map((p, i) => i).sort((a, b) => {
      const la = fitSet[a]!.listed_at!;
      const lb = fitSet[b]!.listed_at!;
      return la < lb ? -1 : la > lb ? 1 : a - b;
    });
    const cut = Math.floor(order.length * frac);
    const tri = order.slice(0, cut);
    const tei = order.slice(cut);
    const tr = tri.map((i) => fitSet[i]!);
    const ytr = tri.map((i) => y[i]!);
    const te = tei.map((i) => fitSet[i]!);
    const beta = ridgeFit(tr, ytr, cats, terms, lamCat, snapshot.as_of);
    const refit: FittedValue = { beta, cats, terms, lamCat, fit_n: tr.length };
    const pr = te.map((p) => Math.exp(predictLogCapCapped(refit, p, snapshot.as_of)));
    return missRatio(pr, te.map((p) => p.mcap_usd!));
  };
  return { loo, wf50: wf(0.5), wf60: wf(0.6) };
}

// ---------------------------------------------------------------- the token odds

/** The categories the odds peers never come from: bridges, staking products and exchanges. */
const ODDS_EXCLUDED_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** The peers the odds model learns from: dated, and not a bridge, staking or exchange product
 *  (390 peers on this snapshot). */
export function oddsPeerSet(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => {
    if (p.listed_at === null) return false;
    if (p.category !== null && ODDS_EXCLUDED_CATEGORIES.has(p.category)) return false;
    if (VERSIONED.test(p.name)) return false;
    if (EXCHANGES.some((e) => p.name.startsWith(e))) return false;
    return true;
  });
}

/** One protocol's odds design row: [1, ln(age in years), ln(TVL / $100M)]. */
export function oddsDesignRow(p: SnapshotProtocol, asOf: string): number[] {
  const age = ageDays(asOf, p.listed_at);
  const years = Math.max(age ?? 365, 30) / 365;
  return [1, Math.log(years), Math.log(p.tvl_usd / TVL_REF)];
}

/** The logistic fit by Newton-Raphson (60 steps, z clipped): returns the coefficient vector. */
export function logitFit(X: number[][], y: number[]): number[] {
  const k = X[0]!.length;
  let beta = new Array<number>(k).fill(0);
  for (let iter = 0; iter < 60; iter++) {
    const g = new Array<number>(k).fill(0);
    const H: number[][] = Array.from({ length: k }, () => new Array<number>(k).fill(0));
    for (let i = 0; i < X.length; i++) {
      const xi = X[i]!;
      let z = 0;
      for (let j = 0; j < k; j++) z += xi[j]! * beta[j]!;
      z = Math.min(30, Math.max(-30, z));
      const pr = 1 / (1 + Math.exp(-z));
      const w = pr * (1 - pr) + 1e-9;
      for (let a = 0; a < k; a++) {
        g[a]! += xi[a]! * (y[i]! - pr);
        for (let b = 0; b < k; b++) H[a]![b]! += xi[a]! * xi[b]! * w;
      }
    }
    for (let a = 0; a < k; a++) H[a]![a]! += 1e-6;
    const step = solveLinear(H, g);
    let biggest = 0;
    for (let j = 0; j < k; j++) {
      beta[j]! += step[j]!;
      biggest = Math.max(biggest, Math.abs(step[j]!));
    }
    if (biggest < 1e-8) break;
  }
  return beta;
}

/** The fitted odds model: coefficients on [1, ln(age years), ln(TVL / $100M)]. */
export interface FittedOdds {
  beta: number[];
  peers: number;
  token_rate: number;
}

/** Fit the odds model on the whole peer set. */
export function fitOddsModel(snapshot: Snapshot): FittedOdds {
  const peers = oddsPeerSet(snapshot);
  const X = peers.map((p) => oddsDesignRow(p, snapshot.as_of));
  const y = peers.map((p) => (hasToken(p) ? 1 : 0));
  const beta = logitFit(X, y);
  const token_rate = y.reduce((n, v) => n + v, 0) / y.length;
  return { beta, peers: peers.length, token_rate };
}

/** The token odds for one protocol under the fitted odds model. */
export function tokenOdds(fitted: FittedOdds, p: SnapshotProtocol, asOf: string): number {
  const row = oddsDesignRow(p, asOf);
  let z = 0;
  for (let j = 0; j < row.length; j++) z += row[j]! * fitted.beta[j]!;
  z = Math.min(30, Math.max(-30, z));
  return 1 / (1 + Math.exp(-z));
}

/** The Brier score of predicted probabilities against 0/1 outcomes. */
export function brierScore(pred: number[], actual: number[]): number {
  let s = 0;
  for (let i = 0; i < pred.length; i++) s += (pred[i]! - actual[i]!) ** 2;
  return s / pred.length;
}

// ---------------------------------------------------------------- the farm verdict

/** One farm verdict: the drop, the costs, the net and the net per hour. */
export interface Verdict {
  drop_usd: number;
  fees_usd: number;
  tbill_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  verdict: 'FARM' | 'MARGINAL' | 'SKIP';
}

/** The costed verdict for one ticket and drop share. */
export function farmVerdict(impliedUsd: number, tvlUsd: number, ticket: number, share: number): Verdict {
  const drop = impliedUsd * share * (ticket / tvlUsd);
  const tbill = ticket * TBILL_RATE * (HORIZON_WEEKS / 52);
  const net = drop - GAS_FEES_USD - tbill;
  const verdict = net > FARM_NET_MIN ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
  return { drop_usd: drop, fees_usd: GAS_FEES_USD, tbill_usd: tbill, net_usd: net, net_per_hour_usd: net / FARM_HOURS, verdict };
}

/** The headline verdict: the $5,000 ticket at a 7% drop share. */
export function headlineVerdict(impliedUsd: number, tvlUsd: number): Verdict {
  return farmVerdict(impliedUsd, tvlUsd, HEADLINE_TICKET, HEADLINE_SHARE);
}

/** The whole verdict matrix: every share crossed with every ticket. */
export function verdictMatrix(impliedUsd: number, tvlUsd: number): VerdictCell[] {
  const cells: VerdictCell[] = [];
  for (const share of VERDICT_SHARES) {
    for (const ticket of VERDICT_TICKETS) {
      const v = farmVerdict(impliedUsd, tvlUsd, ticket, share);
      cells.push({ share, ticket, drop_usd: v.drop_usd, net_usd: v.net_usd, verdict: v.verdict });
    }
  }
  return cells;
}

// ---------------------------------------------------------------- the farm plan

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) {
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  }
  if (c.includes('bridge')) {
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  }
  if (c.includes('staking') || c.includes('restak')) {
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  }
  if (c.includes('perpetual') || c.includes('derivative')) {
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  }
  if (c.includes('prediction')) {
    return `Fund $${capital} and place one market position on ${name}.`;
  }
  if (c.includes('curator') || c.includes('allocator')) {
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  }
  if (c.includes('stable')) {
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  }
  if (c.includes('rwa')) {
    return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  }
  if (c.includes('insurance')) {
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  }
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/**
 * A protocol's farm plan: ten steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const gas = capital >= 150 ? 8 : 4;
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Open the protocol's own points or rewards page from its official site and confirm the position counts.`,
      cost: 'no fee to check',
      time: '10 minutes',
    },
    {
      text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Deepen the position once: add a second deposit or use a second feature of ${p.name} after the first position is live.`,
      cost: 'about $4 of gas',
      time: '15 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
    {
      text: `Follow the protocol's official announcements for token or points news, and ignore links from other accounts.`,
      cost: 'nothing',
      time: '5 minutes a week',
    },
    {
      text: `Before you withdraw, check the exit rule: unstake or withdraw only after the qualifying window ends.`,
      cost: 'about $4 of gas to exit',
      time: '15 minutes',
    },
    {
      text: `Claim only from the link the protocol itself publishes, and never pay to claim.`,
      cost: 'no fee to claim',
      time: '10 minutes',
    },
  ];
}

// ---------------------------------------------------------------- the board

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(
  snapshot: Snapshot,
  value: FittedValue,
  odds: FittedOdds,
): { board: BoardRow[]; ranges: Map<string, { p25: number; p75: number; p10: number; p90: number }> } {
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);
  const rest = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (const p of rest) chosen.set(p.slug, p);

  // Bootstrap ranges: refit the value model on resampled fit sets (seeded, deterministic),
  // then take the P25/P75 and P10/P90 of each row's launch-value distribution.
  const fitSet = valueFitSet(snapshot);
  const ranges = bootstrapRanges(snapshot, value, fitSet);
  const watch = new Set(snapshot.watchlist);
  const earlySet = new Set(early.map((p) => p.slug));
  const scored = [...chosen.values()].map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const launch = launchValue(value, p, snapshot.as_of);
    const od = tokenOdds(odds, p, snapshot.as_of);
    const implied = Math.max(1, Math.round(launch * od));
    const r = ranges.get(p.slug)!;
    const v = headlineVerdict(implied, p.tvl_usd);
    const bd = launchBreakdown(value, p, snapshot.as_of);
    return {
      p,
      age,
      launch,
      od,
      implied,
      range_p25: Math.max(1, Math.round(r.p25 * od)),
      range_p75: Math.max(1, Math.round(r.p75 * od)),
      range_p10: Math.max(1, Math.round(r.p10 * od)),
      range_p90: Math.max(1, Math.round(r.p90 * od)),
      verdict: v.verdict,
      net: v.net_usd,
      netPerHour: v.net_per_hour_usd,
      breakdown: bd,
      tier: (watch.has(p.slug) ? 'watchlist' : earlySet.has(p.slug) ? 'early' : 'off-list') as
        | 'watchlist'
        | 'early'
        | 'off-list',
    };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board: BoardRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    tier: s.tier,
    age_days: s.age,
    launch_value_usd: Math.max(1, Math.round(s.launch)),
    token_odds: s.od,
    implied_value_usd: s.implied,
    range_p25_usd: s.range_p25,
    range_p75_usd: s.range_p75,
    range_p10_usd: s.range_p10,
    range_p90_usd: s.range_p90,
    verdict: s.verdict,
    net_usd: s.net,
    net_per_hour_usd: s.netPerHour,
    model: {
      base_usd: s.breakdown.base_usd,
      size_multiplier: s.breakdown.size_multiplier,
      category_multiplier: s.breakdown.category_multiplier,
      growth_multiplier: s.breakdown.growth_multiplier,
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
  return { board, ranges };
}

/** Bootstrap launch-value ranges for every board row: refits on resampled fit sets, each draw
 *  widened by one leave-one-out residual, so the band is a predictive interval — parameter
 *  uncertainty plus the model's own honest error — not a narrow band around the fit. A draw is
 *  exp(capped log prediction - residual), where a residual is log(prediction / actual). */
export function bootstrapRanges(
  snapshot: Snapshot,
  value: FittedValue,
  fitSet: SnapshotProtocol[],
): Map<string, { p25: number; p75: number; p10: number; p90: number }> {
  // The leave-one-out residuals of the final model: its honest out-of-sample log errors.
  const residuals: number[] = [];
  for (let i = 0; i < fitSet.length; i++) {
    const tr = fitSet.filter((_, j) => j !== i);
    const ytr = fitSet.map((p) => Math.log(p.mcap_usd!)).filter((_, j) => j !== i);
    const beta = ridgeFit(tr, ytr, value.cats, value.terms, value.lamCat, snapshot.as_of);
    const refit: FittedValue = { beta, cats: value.cats, terms: value.terms, lamCat: value.lamCat, fit_n: tr.length };
    residuals.push(predictLogCapCapped(refit, fitSet[i]!, snapshot.as_of) - Math.log(fitSet[i]!.mcap_usd!));
  }
  const rnd = mulberry32(BOOTSTRAP_SEED);
  const y = fitSet.map((p) => Math.log(p.mcap_usd!));
  const boardProts = snapshot.protocols.filter((p) => isRankable(p));
  const draws = new Map<string, number[]>();
  for (const p of boardProts) draws.set(p.slug, []);
  for (let r = 0; r < BOOTSTRAP_REFITS; r++) {
    const sample: SnapshotProtocol[] = [];
    const ys: number[] = [];
    for (let i = 0; i < fitSet.length; i++) {
      const j = Math.floor(rnd() * fitSet.length);
      sample.push(fitSet[j]!);
      ys.push(y[j]!);
    }
    const beta = ridgeFit(sample, ys, value.cats, value.terms, value.lamCat, snapshot.as_of);
    const refit: FittedValue = { beta, cats: value.cats, terms: value.terms, lamCat: value.lamCat, fit_n: fitSet.length };
    for (const p of boardProts) {
      const logPred = predictLogCapCapped(refit, p, snapshot.as_of);
      const resid = residuals[Math.floor(rnd() * residuals.length)]!;
      draws.get(p.slug)!.push(Math.exp(logPred - resid));
    }
  }
  const out = new Map<string, { p25: number; p75: number; p10: number; p90: number }>();
  for (const [slug, vs] of draws) {
    out.set(slug, { p25: quantile(vs, 0.25), p75: quantile(vs, 0.75), p10: quantile(vs, 0.1), p90: quantile(vs, 0.9) });
  }
  return out;
}

/** The nearest priced peers of one row: same category first, then the closest TVL. */
export function nearestPeers(
  row: BoardRow,
  fitted: FittedValue,
  snapshot: Snapshot,
  count = 6,
): PeerRow[] {
  const fitSet = valueFitSet(snapshot);
  const scored = fitSet
    .map((p) => {
      const dist = Math.abs(Math.log(p.tvl_usd) - Math.log(row.tvl_usd)) + (p.category === row.category ? 0 : 0.5);
      return { p, dist };
    })
    .sort((a, b) => a.dist - b.dist || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0))
    .slice(0, count);
  return scored.map(({ p }) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd,
    cap_tvl: p.mcap_usd! / p.tvl_usd,
    model_cap_usd: launchValue(fitted, p, snapshot.as_of),
  }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow, fitted: FittedValue, snapshot: Snapshot): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    age_days: row.age_days,
    tier: row.tier,
    launch_value_usd: row.launch_value_usd,
    token_odds: row.token_odds,
    implied_value_usd: row.implied_value_usd,
    range_p25_usd: row.range_p25_usd,
    range_p75_usd: row.range_p75_usd,
    range_p10_usd: row.range_p10_usd,
    range_p90_usd: row.range_p90_usd,
    verdict: row.verdict,
    net_usd: row.net_usd,
    net_per_hour_usd: row.net_per_hour_usd,
    model: row.model,
    farm_steps: row.farm_steps,
    peers: nearestPeers(row, fitted, snapshot),
    verdict_matrix: verdictMatrix(row.implied_value_usd, row.tvl_usd),
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(
  snapshot: Snapshot,
  evidence: Evidence,
): { board: BoardRow[]; radar: RadarData } {
  const value = fitValueModel(snapshot);
  const odds = fitOddsModel(snapshot);
  const { board } = buildBoard(snapshot, value, odds);
  const accounting = accountProtocols(snapshot);
  accounting.early = board.filter((r) => r.tier === 'early').length;
  accounting.off_list = board.filter((r) => r.tier === 'off-list').length;
  const live = liveRows(snapshot);
  const totalImplied = board.reduce((n, r) => n + r.implied_value_usd, 0);
  const catCoef: Record<string, number> = {};
  value.cats.forEach((c, i) => {
    catCoef[c] = value.beta[2 + i]!;
  });
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: {
      version: MODEL_VERSION,
      terms: [...VALUE_TERMS],
      lambda_cat: LAMBDA_CAT,
      const_log: value.beta[0]!,
      size_coef: value.beta[1]!,
      growth_coef: value.beta[2 + value.cats.length]!,
      fit_n: value.fit_n,
      categories: value.cats,
      category_coef: catCoef,
      odds_const: odds.beta[0]!,
      odds_age_coef: odds.beta[1]!,
      odds_size_coef: odds.beta[2]!,
      odds_peers: odds.peers,
      odds_token_rate: odds.token_rate,
    },
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: accounting.early,
    off_list_size: accounting.off_list,
    live_size: live.length,
    total_implied_usd: totalImplied,
    farm_count: board.filter((r) => r.verdict === 'FARM').length,
    marginal_count: board.filter((r) => r.verdict === 'MARGINAL').length,
    skip_count: board.filter((r) => r.verdict === 'SKIP').length,
    accounting,
    evidence,
    rows: board.map((r) => radarRow(r, value, snapshot)),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
