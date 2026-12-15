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
- Record what failed, so nobody retries it after a compaction: `--kind deadend` (or `falsified` for a hypothesis) with `--why`, `--files` and `--reopen-if`; traps as `--kind gotcha`. Before long work: `--kind state --text "<where it stands>" --next "<next step>"`. Close open items with `memory.py resolve --id <id> --by-exp <exp> --outcome "..."`. If later evidence contradicts a settled item, add it with `--contradicts <id>`.

## 4. Who reviews, and when

`mnm_council` runs the team for a stage; it builds each role's packet itself, on the user's models.
- **`gate`:** at the start, before expensive work (over 5 minutes), after changing data, method, ruler or proof, and on `BLOCKED` / `PROVISIONAL` / `OVERFIT_GAP`.
- **`claim`:** before telling the user anything is better, faster, proved or significant.
- **`stall`:** on `STALL`, `DIAGNOSTIC_DRIFT`, `SLOW` or `CALIBRATION_ONLY` (posted by the Watchdog). Reframe as well (SKILL.md, step 2).
- During fast iterations you may keep working while a council runs, but fold its findings in before the next decision; the Stop hook won't let the turn end while it runs.
