# ML pack

For training, evaluating or fine-tuning models: tables, text, code, images, LLMs, RL.

## Start

1. Run the data gate in [phase0-audit.md](./phase0-audit.md) before any tuning: leakage, splits, baselines.
2. If outputs are judged by a model or people (generation, LLM fine-tunes, shaped rewards), build the ruler first with [metric-first.md](./metric-first.md).
3. Open the ledger with the ML flags so the Watchdog can raise its alarms:
   ```bash
   python "<skill_dir>/scripts/ledger.py" init --file experiments.tsv --metric <metric> --goal <min|max> \
     --budget-s <sec> --min-delta <delta> --dummy-val <val> --max-gap <gap> --split-type <split> \
     --secondary-metric <sec> --audit-log .mnm/audits.jsonl --resume
   ```

## Checks (`audit.py`, 0 tokens)

`duplicates`, `groups`, `leak-scan`, `temporal`, `near-dup` (text, code, any modality), `judge-agreement`, `calibration`, `significance` (paired Diebold-Mariano), `suite-check`. Each has `--help`.

## Reviewer adds

1. **Data, split and indirect leakage.** Duplicates across splits; the same user, patient, document or session on both sides; random splits on time-ordered data; proxy features for the target; scalers, tokenizers or encoders fit outside the training fold; out-of-fold leakage in stacked models.
2. **Metric and calibration.** Proper-score gains without ranking gains (`CALIBRATION_ONLY`), class-imbalance illusions, a missing dummy or temperature-scaling comparator, proxy-metric drift.
3. **Train/test parity.** Teacher forcing vs rollout, OOF vs test aggregation, different normalisation.
4. **Validation overfit.** One-seed claims, peeking at the quarantined test set, tuning on validation until it acts as train, comparing `tiny` with `full`.
5. **Timing.** Preprocessing left out of wall time (`ZERO_WALL_CHEAT`), unequal hardware.
6. **Weak baselines.** Unequal budgets, missing standard tuning, a restricted blend against an unconstrained stack.

## Socratic Questioner adds

Which statistical assumption does the method rely on (i.i.d., stationarity, smoothness, Markov property), and what breaks when the data violates it? Did ranking improve or only calibration? Given the error slices and falsified ideas, what caps performance now: representation, inductive bias, loss, optimisation, or missing signal?

## Scout sources

arXiv, Papers with Code style leaderboards, OpenReview, Hugging Face models and datasets, Kaggle write-ups, library docs (scikit-learn, PyTorch, JAX, LightGBM, CatBoost).
