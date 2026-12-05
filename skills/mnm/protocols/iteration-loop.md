# Phase N: iteration loop

## 1. 3-Rung Scaling Ladder (Scale-Scoped Champions)

`ledger.py` strictly isolates comparisons by `--scale` so a `tiny` proxy never beats or blocks a `full` model:
- **`tiny`:** Fast 5–15% slice or short horizon to falsify weak ideas cheaply.
- **`mid`:** Multi-seed / multi-fold (2–3 seeds) to verify survivors clear `max(min_delta, 1.5 * std)`.
- **`full`:** Full data/compute with `>=2–3` seeds and verified `--audit-log` receipts (single-seed, unaudited, overfit, or non-significant `full` runs are logged as `PROVISIONAL`, never crowned verified Champion).

## 2. Blind Error-Slice Autopsy (Before Pivots or Plateaus)

Never guess architectures blindly. Probe residuals / errors directly (time/regime drift, worst-loss clusters, subgroup slices, extreme-tail bias via `audit.py calibration`, feature-error interactions) and record raw facts:
```bash
python "<skill_dir>/scripts/memory.py" add --dir .mnm --kind error_slice --who builder --exp-id <exp> --text "..."
```
Record interpretations separately with `--kind assumption` so reviewers never inherit your assumptions as settled facts. Record a testable explanation as `--kind hypothesis` and resolve it with the run that tests it.

When a change wins on some slices and loses on others, record both sides with `--kind regime` ("helps when …, fails when …"). Treat the boundary as evidence about the mechanism: before dropping or keeping the change, ask what property separates the two sides and whether a formulation could keep the win without the loss.

## 3. Information Gain vs. Metric Gain

Not every valuable run improves the headline metric.
- **Optimization runs (`--kind optimize`, default):** Aim to beat the current same-scale Champion (`KEEP / NOISE_REVERT / REVERT / PROVISIONAL / BLOCKED`).
- **Ablations, falsifications & diagnostics (`--kind ablation|falsification|diagnostic`):** Logged as `INFO_GAIN` — records scientific progress without tripping `STALL` (capped at `<4` consecutive diagnostic runs by `DIAGNOSTIC_DRIFT`).
- Whenever a hypothesis is eliminated, record why via `memory.py add --kind falsified --exp-id <exp>`. Whenever an open disagreement is settled experimentally, close it via `memory.py resolve --id <mem_id> --by-exp <exp> --outcome "..."`.

## 4. Council Routing & Asynchronous Revision Safety

- Give reviewers fresh packets ([SKILL.md reviewer rules](../SKILL.md#reviewer-rules)), with `--since-exp <prev_exp>` after the first round.
- **WAIT for reviewers** at Phase 0, before expensive runs (`>5 min`), on `BLOCKED`/`PROVISIONAL`/`OVERFIT_GAP`, at paradigm pivots/plateaus, and Pre-Ship.
- **RUN ASYNC** during fast local iterations when the next clean test is obvious, folding critiques tagged with their exact `exp_id`/`git_sha` into the next run.
- **Routing:**
  - Healthy `KEEP` or `INFO_GAIN`: wake the **Questioner** for the next question pass.
  - Eval/data/architecture change or `OVERFIT_GAP` / `PROVISIONAL` / `BLOCKED`: wake the **Reviewer** + **Questioner** in parallel.
  - `STALL`, `DIAGNOSTIC_DRIFT`, `SLOW`, or `CALIBRATION_ONLY` (posted automatically by the Watchdog at 0 tokens): wake the **Scout** to pivot or verify scaling/shipping.
