# Phase N — Iteration Loop, 3-Rung Ladder & Collective Memory

## 1. 3-Rung Scaling Ladder (Scale-Scoped Champions)

`ledger.py` strictly isolates comparisons by `--scale` so a `tiny` proxy never beats or blocks a `full` model:
- **`tiny`:** Fast 5–15% slice or short horizon to falsify weak ideas cheaply.
- **`mid`:** Multi-seed / multi-fold (2–3 seeds) to verify survivors clear `max(min_delta, 1.5 * std)`.
- **`full`:** Full data/compute with `>=2–3` seeds and verified `--audit-log` receipts (single-seed, unaudited, overfit, or non-significant `full` runs are logged as `PROVISIONAL`, never crowned verified Champion).

Always pass `--chat-dir .mnm` on `ledger.py log` so **Karen** (0 tokens) automatically posts tripped alarms with next-step hints to the console.

## 2. Blind Error-Slice Autopsy (Before Pivots or Plateaus)

Never guess architectures blindly. Probe residuals / errors directly (time/regime drift, worst-loss clusters, subgroup slices, extreme-tail bias via `audit.py calibration`, feature-error interactions) and record raw facts:
```bash
python "<skill_dir>/scripts/memory.py" add --dir .mnm --kind error_slice --who zuck --exp-id <exp> --text "..."
```
Record interpretations separately with `--kind assumption` so reviewers never inherit your assumptions as settled facts.

## 3. Information Gain vs. Metric Gain

Not every valuable run improves the headline metric.
- **Optimization runs (`--kind optimize`, default):** Aim to beat the current same-scale Champion (`KEEP / NOISE_REVERT / REVERT / PROVISIONAL / BLOCKED`).
- **Ablations, falsifications & diagnostics (`--kind ablation|falsification|diagnostic`):** Logged as `INFO_GAIN` — records scientific progress without tripping `STALL` (capped at `<4` consecutive diagnostic runs by `DIAGNOSTIC_DRIFT`).
- Whenever a hypothesis is eliminated, record why via `memory.py add --kind falsified --exp-id <exp>`. Whenever an open disagreement is settled experimentally, close it via `memory.py resolve --id <mem_id> --by-exp <exp> --outcome "..."`.

## 4. Council Routing & Asynchronous Revision Safety

- Build fresh packets stamped with `exp_id` and `git_sha` (`memory.py packet --role euler|gordon|socrates [--since-exp <prev_exp>]`).
- **WAIT for reviewers** at Phase 0, before expensive runs (`>5 min`), on `BLOCKED`/`PROVISIONAL`/`OVERFIT_GAP`, at paradigm pivots/plateaus, and Pre-Ship.
- **RUN ASYNC** during fast local iterations when the next clean test is obvious, folding critiques tagged with their exact `exp_id`/`git_sha` into the next run.
- **Routing:**
  - Healthy `KEEP` or `INFO_GAIN`: wake **Socrates** for the next *elenchus* pass.
  - Eval/data/architecture change or `OVERFIT_GAP` / `PROVISIONAL` / `BLOCKED`: wake **Gordon Ramsay** + **Socrates** in parallel.
  - `STALL`, `DIAGNOSTIC_DRIFT`, `SLOW`, or `CALIBRATION_ONLY` (posted automatically by Karen at 0 tokens): wake **Euler** to pivot or verify scaling/shipping.
- **Debate rule:** Maximum 2 rounds before running code. Log unresolved disagreements in `memory.py` instead of forcing premature consensus.
- **Check unread Manager replies:** `chat.py inbox --dir .mnm --unread --ack`.

## 5. Signal-Driven Context Refresh

Do not rely only on a fixed iteration counter. Re-brief reviewers with a clean `memory.py packet` whenever:
1. A paradigm pivot or major architecture/data change occurs,
2. `STALL` or `DIAGNOSTIC_DRIFT` fires,
3. Reviewer arguments start repeating already-resolved points,
4. Context nears saturation or compaction.
