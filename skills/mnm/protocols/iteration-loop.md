# Investigate: the loop

## 1. Scale ladder

`ledger.py` keeps comparisons within a `--scale`, so a cheap proxy never beats or blocks the real thing:
- **`tiny`:** a fast slice, small case or microbenchmark to kill weak ideas cheaply.
- **`mid`:** repeated runs (2 or 3 seeds, folds or machines) to check survivors clear `max(min_delta, 1.5 * std)`.
- **`full`:** the real workload with repeats and passing gate receipts. Single-run, unaudited or non-significant `full` runs are logged as `PROVISIONAL`, never crowned.

Proofs follow the same idea: small cases, then an informal proof, then a kernel check.

## 2. Look at the failures before changing course

Before a pivot or after a plateau, look at where it fails (worst cases, slices, inputs, conditions) and record raw facts:
```bash
python "<skill_dir>/scripts/memory.py" add --dir .mnm --kind error_slice --who builder --exp-id <exp> --text "..."
```
Record interpretations separately as `assumption`, testable explanations as `hypothesis`. When a change wins on some cases and loses on others, record both as `regime` and ask what separates them before dropping or keeping it.

## 3. Information is progress

- **Optimisation runs** (`--kind optimize`, default) try to beat the same-scale champion.
- **Ablations, falsifications and diagnostics** (`--kind ablation|falsification|diagnostic`) are logged as `INFO_GAIN` and don't trip `STALL` (capped by `DIAGNOSTIC_DRIFT` after 4 in a row).
- Record eliminated ideas with `--kind falsified`. Close open items with `memory.py resolve --id <id> --by-exp <exp> --outcome "..."`. If later evidence contradicts a settled item, add it with `--contradicts <id>`.

## 4. Who to wake

- Give reviewers fresh packets ([SKILL.md reviewer rules](../SKILL.md#reviewer-rules)), with `--since-exp <prev_exp>` after the first round.
- **Wait for reviewers** at the start, before expensive work (over 5 minutes), on `BLOCKED` / `PROVISIONAL` / `OVERFIT_GAP`, at pivots, on a claimed proof, and before any claim.
- **Run async** during fast iterations when the next clean step is obvious, folding critiques tagged with their `exp_id` / `git_sha` into the next run.
- Routing:
  - Healthy `KEEP` or `INFO_GAIN`: the **Questioner** continues its open chains.
  - Ruler, data, method or proof change, or `OVERFIT_GAP` / `PROVISIONAL` / `BLOCKED`: **Reviewer** and **Questioner** in parallel.
  - `STALL`, `DIAGNOSTIC_DRIFT`, `SLOW` or `CALIBRATION_ONLY` (posted by the Watchdog): the **Scout**, and reframe (SKILL.md, step 2).
