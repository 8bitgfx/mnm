# Quant pack

For trading strategies, backtests, forecasts of prices or returns, and any claim made from financial time series.

## Method

1. **Pin the splits by date, not by row fraction**, the same dates on every series. Open the final test window once; every number after that has been seen by the search.
2. **Count every trial.** Each variant, parameter setting or idea tried counts toward the multiple-testing bar, failures included. `checks.py dsr --trials N` deflates the winner's Sharpe by what the best of N noise trials would reach.
3. **Compare at matched risk.** The baseline is buy-and-hold of the same asset (or a static position of the same average exposure), scaled to the strategy's volatility. Cash, zero, or an unscaled index flatters anything with leverage.
4. **Count independent observations.** Overlapping h-step returns sampled every step carry about n/h; correlated assets are not independent (`checks.py neff`). Prefer panel or block-bootstrap estimators to pooled row counts.
5. **Point in time.** Every input must be known when the decision is made: publication lags, revised data (use first-release vintages), closed bars only, today's index members applied to the past (survivorship).
6. **Costs before claims.** Fees per side, spread, funding or borrow, slippage at your size, and minimum order sizes. A gross result is a hypothesis.
7. **Forward record before money.** Pre-register the rule, record forward predictions append-only, and size the confirmation: at a small edge, a year of daily data proves little.

## Gates (`checks.py`, 0 tokens)

```bash
python "<skill_dir>/scripts/checks.py" dsr --returns best.txt --sharpes all_trials.txt --audit-log .mnm/audits.jsonl
python "<skill_dir>/scripts/checks.py" neff --data outcomes.csv --horizon 5 --audit-log .mnm/audits.jsonl
```

Give data, not guesses: `--returns`, `--sharpes` and `--data` measure the moments, the spread of the trials, the autocorrelation and the correlation between series. Each output's `basis` says which inputs were measured and which assumed. `QUALIFY_CLAIM` from either means the claimed significance does not survive selection or the real sample size. `min_track_record` is how many periods this Sharpe needs before it clears the bar.

## Reviewer adds

Lookahead (a value used before it existed, a same-bar fill at the signal's own price); a threshold or universe chosen with hindsight; leverage passed off as edge (compare at equal risk); annualisation errors (daily vs bar Sharpe, sqrt(252) on overlapping returns); a test window that was used to tune; costs left out "because it trades rarely"; one lucky regime; a result that disappears when the start date moves.

## Socratic Questioner adds

Would a static position with the same average exposure do as well? What did all the variants that were not kept look like? Who is on the other side of this trade, and why do they keep paying? How many years of live data would it take to tell this edge from zero?

## Scout sources

SSRN and arXiv q-fin, the factor-replication literature (e.g. Hou, Xue and Zhang), Bailey and Lopez de Prado on backtest overfitting and the deflated Sharpe ratio, exchange fee schedules and API docs.
