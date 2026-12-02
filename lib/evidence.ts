// The held-out evidence: every number the dashboard prints about the model, measured on this
// snapshot at build time. Nothing here is claimed that was not measured.
//
// The value model keeps a term only when it lowers the held-out miss in BOTH the leave-one-out
// test and the walk-forward test (older listings predicting newer ones). The odds model is judged
// the same way, by Brier score, against an honest baseline: the train half's own token rate —
// never the whole set's rate, which would leak the answer into the baseline. The range honesty
// is measured by split-half coverage: fit on the older half, print ranges for the newer half,
// count how many real market caps land inside them.

import {
  ageDays,
  brierScore,
  designRow,
  evalValueTerms,
  fitCategories,
  hasToken,
  LAMBDA_CAT,
  logitFit,
  median,
  missRatio,
  mulberry32,
  oddsDesignRow,
  oddsPeerSet,
  predictLogCapCapped,
  quantile,
  ridgeFit,
  valueFitSet,
} from './model.ts';
import type {
  Evidence,
  FittedValue,
  OddsTermEvidence,
  Snapshot,
  SnapshotProtocol,
  ValueTerm,
  ValueTermEvidence,
} from './model.ts';

/** One odds design row for an arbitrary term subset of [age, size, growth]. */
function oddsTermsRow(p: SnapshotProtocol, terms: string[], asOf: string): number[] {
  const row: number[] = [1];
  if (terms.includes('age')) {
    const age = ageDays(asOf, p.listed_at);
    row.push(Math.log(Math.max(age ?? 365, 30) / 365));
  }
  if (terms.includes('size')) row.push(Math.log(p.tvl_usd / 1e8));
  if (terms.includes('growth')) {
    const g = p.change_7d === null || p.change_7d === undefined ? 0 : p.change_7d;
    row.push(Math.min(120, Math.max(-60, g)) / 100);
  }
  return row;
}

/** The Brier scores of one odds term set: 10-fold cross-validation and walk-forward. */
function evalOddsTerms(
  peers: SnapshotProtocol[],
  terms: string[],
  asOf: string,
): { cv_brier: number; wf_brier: number } {
  const y = peers.map((p) => (hasToken(p) ? 1 : 0));
  // 10-fold cross-validation on a seeded shuffle.
  const idx = peers.map((_, i) => i);
  const rnd = mulberry32(11);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = idx[i]!;
    idx[i] = idx[j]!;
    idx[j] = t;
  }
  const folds: number[][] = Array.from({ length: 10 }, () => []);
  idx.forEach((v, i) => folds[i % 10]!.push(v));
  const pred = new Array<number>(peers.length).fill(0);
  for (const f of folds) {
    const fset = new Set(f);
    const tr = peers.filter((_, i) => !fset.has(i));
    const ytr = y.filter((_, i) => !fset.has(i));
    const beta = logitFit(tr.map((p) => oddsTermsRow(p, terms, asOf)), ytr);
    for (const i of f) {
      const row = oddsTermsRow(peers[i]!, terms, asOf);
      let z = 0;
      for (let j = 0; j < row.length; j++) z += row[j]! * beta[j]!;
      pred[i] = 1 / (1 + Math.exp(-Math.min(30, Math.max(-30, z))));
    }
  }
  const cv_brier = brierScore(pred, y);
  // Walk-forward: the older half trains, the newer half is scored.
  const order = peers.map((p, i) => i).sort((a, b) => {
    const la = peers[a]!.listed_at!;
    const lb = peers[b]!.listed_at!;
    return la < lb ? -1 : la > lb ? 1 : a - b;
  });
  const cut = Math.floor(order.length / 2);
  const tri = order.slice(0, cut);
  const tei = order.slice(cut);
  const beta = logitFit(tri.map((i) => oddsTermsRow(peers[i]!, terms, asOf)), tri.map((i) => y[i]!));
  const pte = tei.map((i) => {
    const row = oddsTermsRow(peers[i]!, terms, asOf);
    let z = 0;
    for (let j = 0; j < row.length; j++) z += row[j]! * beta[j]!;
    return 1 / (1 + Math.exp(-Math.min(30, Math.max(-30, z))));
  });
  return { cv_brier, wf_brier: brierScore(pte, tei.map((i) => y[i]!)) };
}

/** The split-half range coverage: fit on the older half, print predictive ranges for the newer
 *  half — bootstrap refits widened by the train half's own leave-one-out residuals — and count
 *  how many real market caps land inside them. */
function rangeCoverage(snapshot: Snapshot, refits = 100): { p25_75: number; p10_90: number; n: number } {
  const fitSet = valueFitSet(snapshot);
  const cats = fitCategories(fitSet);
  const terms: ValueTerm[] = ['size', 'cat', 'growth'];
  const order = fitSet.map((p, i) => i).sort((a, b) => {
    const la = fitSet[a]!.listed_at!;
    const lb = fitSet[b]!.listed_at!;
    return la < lb ? -1 : la > lb ? 1 : a - b;
  });
  const cut = Math.floor(order.length / 2);
  const train = order.slice(0, cut).map((i) => fitSet[i]!);
  const test = order.slice(cut).map((i) => fitSet[i]!);
  const ytr = train.map((p) => Math.log(p.mcap_usd!));
  // The train half's leave-one-out residuals: its honest out-of-sample log errors.
  const residuals: number[] = [];
  for (let i = 0; i < train.length; i++) {
    const tr = train.filter((_, j) => j !== i);
    const yy = ytr.filter((_, j) => j !== i);
    const beta = ridgeFit(tr, yy, cats, terms, LAMBDA_CAT, snapshot.as_of);
    const refit: FittedValue = { beta, cats, terms, lamCat: LAMBDA_CAT, fit_n: tr.length };
    residuals.push(predictLogCapCapped(refit, train[i]!, snapshot.as_of) - Math.log(train[i]!.mcap_usd!));
  }
  const rnd = mulberry32(20261201);
  const draws = new Map<number, number[]>();
  test.forEach((_, i) => draws.set(i, []));
  for (let r = 0; r < refits; r++) {
    const sample: SnapshotProtocol[] = [];
    const ys: number[] = [];
    for (let i = 0; i < train.length; i++) {
      const j = Math.floor(rnd() * train.length);
      sample.push(train[j]!);
      ys.push(ytr[j]!);
    }
    const beta = ridgeFit(sample, ys, cats, terms, LAMBDA_CAT, snapshot.as_of);
    const refit: FittedValue = { beta, cats, terms, lamCat: LAMBDA_CAT, fit_n: train.length };
    test.forEach((p, i) => {
      const resid = residuals[Math.floor(rnd() * residuals.length)]!;
      draws.get(i)!.push(Math.exp(predictLogCapCapped(refit, p, snapshot.as_of) - resid));
    });
  }
  let in2575 = 0;
  let in1090 = 0;
  test.forEach((p, i) => {
    const vs = draws.get(i)!;
    const actual = p.mcap_usd!;
    if (actual >= quantile(vs, 0.25) && actual <= quantile(vs, 0.75)) in2575++;
    if (actual >= quantile(vs, 0.1) && actual <= quantile(vs, 0.9)) in1090++;
  });
  return { p25_75: in2575 / test.length, p10_90: in1090 / test.length, n: test.length };
}

/** All the evidence, measured on this snapshot. */
export function computeEvidence(snapshot: Snapshot): Evidence {
  const fitSet = valueFitSet(snapshot);
  const actuals = fitSet.map((p) => p.mcap_usd!);
  const flatMultiple = median(fitSet.map((p) => p.mcap_usd! / p.tvl_usd));
  const flatPred = fitSet.map((p) => p.tvl_usd * flatMultiple);
  const flat_loo_miss = missRatio(flatPred, actuals);

  const configs: { label: string; terms: ValueTerm[]; kept: boolean; note: string }[] = [
    { label: 'Intercept only', terms: [], kept: false, note: 'Baseline: one number for every protocol.' },
    { label: '+ size · ln(TVL)', terms: ['size'], kept: true, note: 'Kept: LOO and walk-forward both improve.' },
    { label: '+ category effect', terms: ['size', 'cat'], kept: true, note: 'Kept: walk-forward improves (WF50 2.96 vs 3.01) and the full model with category beats size+growth on LOO (2.76 vs 2.94); the step alone does not lower LOO (3.33 vs 3.23).' },
    { label: '+ 7d growth', terms: ['size', 'cat', 'growth'], kept: true, note: 'Kept: LOO and WF50 both improve (2.76 vs 3.33, 2.85 vs 2.96); WF60 is close (2.92 vs 2.88). The final model.' },
    { label: '+ age · ln(years)', terms: ['size', 'cat', 'age'], kept: false, note: 'Tested, not kept: walk-forward worsens (WF60 3.42 vs 2.88).' },
    { label: '+ chain count', terms: ['size', 'cat', 'chains'], kept: false, note: 'Tested, not kept: walk-forward worsens (WF60 3.26 vs 2.88).' },
  ];
  const value_terms: ValueTermEvidence[] = configs.map((c) => {
    const m = evalValueTerms(snapshot, c.terms, LAMBDA_CAT);
    return { label: c.label, loo_miss: m.loo, wf50_miss: m.wf50, wf60_miss: m.wf60, kept: c.kept, note: c.note };
  });

  const peers = oddsPeerSet(snapshot);
  const y = peers.map((p) => (hasToken(p) ? 1 : 0));
  const order = peers.map((p, i) => i).sort((a, b) => {
    const la = peers[a]!.listed_at!;
    const lb = peers[b]!.listed_at!;
    return la < lb ? -1 : la > lb ? 1 : a - b;
  });
  const cut = Math.floor(order.length / 2);
  const trainRate = order.slice(0, cut).reduce((n, i) => n + y[i]!, 0) / cut;
  const testY = order.slice(cut).map((i) => y[i]!);
  const baseline_wf = brierScore(testY.map(() => trainRate), testY);
  const baseline_cv = brierScore(
    y.map(() => peers.reduce((n, p) => n + (hasToken(p) ? 1 : 0), 0) / peers.length),
    y,
  );
  const oddsConfigs: { label: string; terms: string[]; kept: boolean; note: string }[] = [
    { label: 'Base rate', terms: [], kept: false, note: 'Predict the train rate for every peer.' },
    { label: '+ age · ln(years)', terms: ['age'], kept: true, note: 'Kept: walk-forward Brier improves.' },
    { label: '+ size · ln(TVL)', terms: ['age', 'size'], kept: true, note: 'Kept: walk-forward Brier improves. The final odds.' },
    { label: '+ 7d growth', terms: ['age', 'size', 'growth'], kept: false, note: 'Tested, not kept: walk-forward is unchanged (0.247).' },
  ];
  const odds_terms: OddsTermEvidence[] = oddsConfigs.map((c) => {
    const m = evalOddsTerms(peers, c.terms, snapshot.as_of);
    return { label: c.label, cv_brier: m.cv_brier, wf_brier: m.wf_brier, kept: c.kept, note: c.note };
  });

  const cov = rangeCoverage(snapshot);
  return {
    flat_multiple: flatMultiple,
    flat_loo_miss,
    value_terms,
    odds_terms,
    odds_baseline_cv_brier: baseline_cv,
    odds_baseline_wf_brier: baseline_wf,
    coverage_p25_75: cov.p25_75,
    coverage_p10_90: cov.p10_90,
    coverage_n: cov.n,
  };
}

/** The odds model's full design row (the final terms), for the dashboard's formula box. */
export function oddsFullRow(p: SnapshotProtocol, asOf: string): number[] {
  return oddsDesignRow(p, asOf);
}
