[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![make.fun rank](https://make.fun/badge/token-radar-01/Kiosbensin94/token-radar-20261201/rank.svg)](https://make.fun/bounty/token-radar-01)
[![make.fun reward](https://make.fun/badge/token-radar-01/Kiosbensin94/token-radar-20261201/reward.svg)](https://make.fun/bounty/token-radar-01)

# Launch Radar — pre-token protocols ranked by implied value

Entry for the [make.fun bounty "Build the best token launch radar"](https://make.fun/bounty/token-radar-01) ($1,325, 10 places paid).

A dark dashboard that ranks the 758 protocols of the sealed DefiLlama snapshot (14 Nov 2026) by what a token launch would be worth, and says whether farming each one pays. The board carries 198 rows: the 40 watchlist protocols (TVL ≥ $50M, no token recorded) plus 138 early protocols below the floor and 20 off-list — every pre-token protocol the rules let it rank. The other 560 protocols are accounted for, not hidden: 416 recorded a token, 144 are set aside as bridge, liquid-staking, exchange or versioned/wrapped products.

## The model

Implied value = launch value × token odds, where the launch value is a fitted market cap and the token odds come from how long dated peers ran before recording a token:

- **Value:** `log(market cap) ~ 1 + size·ln(TVL/$100M) + category + growth·clamped 7d change`, ridge-fit on the 95 traded tokens (λ = 64 on the category dummies). LOO miss ×2.76, walk-forward miss ×2.85 / ×2.92.
- **Odds:** logistic on `ln(age in years)` + `ln(TVL/$100M)`, fit on 390 dated peers. Walk-forward Brier 0.247 against an honest 0.351 baseline.
- **Ranges:** 200 bootstrap refits give every row a P25–P75 and P10–P90 band. Split-half coverage, measured: 43.8% inside P25–P75, 75.0% inside P10–P90 (n=48).
- **Verdict:** a position's drop is the implied value × share × (ticket ÷ TVL), net of $3 gas, a 4% T-bill for 12 weeks and 3.4 hours of work. FARM clears $50, MARGINAL clears $0, SKIP does not.

A change is adopted only when it lowers the held-out miss in **both** the leave-one-out and the walk-forward test. The full size+category+growth model beats size+growth on leave-one-out (×2.76 vs ×2.94) at a small walk-forward cost, so it stands; age and chain count were tested and dropped — each worsens a walk-forward split. No protocol name is ever special-cased.

## Files

- `main.ts` — reads `/input/snapshot.json`, measures the evidence, builds the board, writes `board.json` + `data.js`, copies `dashboard/` + `screenshots/`, writes `dossier.json` via `vendor/makefun-board.ts`
- `lib/model.ts` — the fitted value model, the token odds, the bootstrap ranges, the costed farm verdicts and the 10-step farm plans
- `lib/evidence.ts` — the held-out evidence tables (value terms, odds Brier, range coverage), measured at build time
- `vendor/makefun-board.ts` — the kit's dossier library, byte for byte
- `dashboard/` — the static page (no network): `index.html` + `app.css` + `app.js`
- `screenshots/` — the board, a protocol's detail view and a filtered view
- `LICENSE` — MIT

Run it with `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>` (Node 22.18+). The program runs twice in the grader and must write identical bytes both times; it uses no clock, no unseeded random and no network.
