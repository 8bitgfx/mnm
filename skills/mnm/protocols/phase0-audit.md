# Phase 0: data, leakage and baseline gate

Complete every check **before** tuning any model. Always pass `--audit-log .mnm/audits.jsonl` so `ledger.py` verifies real audit receipts instead of honor-system flags.

## 1. Hardware & Throughput Profile

- Inspect GPU/VRAM (`nvidia-smi` / MPS / CPU cores / RAM) and installed ML/compiled toolchains.
- Measure data-loading vs compute throughput (`samples/sec` or `tokens/sec`) and log key constraints via `memory.py add --kind discovery`.

## 2. Automated Leakage & Split Audits (`audit.py`)

Run all applicable checks with `--audit-log .mnm/audits.jsonl`:
- **Exact row duplicates** (counts affected val rows & column-order independent):
  `python "<skill_dir>/scripts/audit.py" duplicates --train train.csv --val val.csv --strict --audit-log .mnm/audits.jsonl`
- **Entity / group leakage** (whenever user, patient, session, document, or device IDs exist):
  `python "<skill_dir>/scripts/audit.py" groups --train train.csv --val val.csv --group-col <id_col> --strict --audit-log .mnm/audits.jsonl`
- **Single-feature leakage scan** (handles binary, multiclass, regression, non-numeric targets, categorical leaks, and nonlinear binned leaks):
  `python "<skill_dir>/scripts/audit.py" leak-scan --csv data.csv --target <y> --strict --audit-log .mnm/audits.jsonl`
- **Temporal / order scan** (lag-1 numeric/categorical stickiness + date/monotonic column detection):
  `python "<skill_dir>/scripts/audit.py" temporal --csv data.csv --target <y> --audit-log .mnm/audits.jsonl`
  - If `WARN_SEQUENTIAL` or `WARN_TIME_COLUMN`: random K-fold is **forbidden** — use chronological forward-chaining with an embargo gap or strict `GroupKFold`.
- **Text, code, images, audio or any non-tabular data:** check train against val/test with `near-dup`. JSONL takes a `--field`, a `.txt` file holds one item per line, and a directory holds one item per file. Export images, audio or 3D as text first (captions, perceptual hashes, source code). Run `groups` on source IDs such as author, repo or asset pack.
  `python "<skill_dir>/scripts/audit.py" near-dup --train train.jsonl --val val.jsonl --field prompt --strict --audit-log .mnm/audits.jsonl`
- **Model-judged metric:** run `judge-agreement` first, following [metric-first.md](./metric-first.md).
- **Label-permutation sanity check:** Train on shuffled `y_train`; performance must collapse to dummy level. If not, stop and find the leak.

## 3. Split Discipline & Honest Baselines

1. **Quarantined final test set:** Keep test evaluation in a separate one-shot script. Never print or inspect test metrics inside the dev iteration loop.
2. **In-fold preprocessing:** Fit every scaler, encoder, tokenizer, quantile transform, and feature selector strictly inside each training fold.
3. **Nested-OOF & Stage-2 parity:** For stacked/residual/multi-stage models, verify fold `k`'s labels never leak into fold `k`'s meta-features and test inference mirrors OOF exactly.
4. **Honest ruler & baselines:**
   - Track task-aligned proper primary metrics plus secondary ranking/calibration metrics (`--secondary-metric` + `--secondary-goal` in `ledger.py init`).
   - Bound the Bayes / human / irreducible ceiling and log it via `memory.py add --kind assumption`.
   - Log `exp00_dummy` and matched `exp01_baseline` with cumulative end-to-end `--wall-s`, `--audit-log .mnm/audits.jsonl`, and `--chat-dir .mnm`.

## 4. Phase-0 Parallel Council Gate

Generate tailored packets (`memory.py packet --role scout|reviewer|questioner`) and wake the **Scout**, **Reviewer**, and **Questioner** in parallel.
- Log the Scout's verified sources via `memory.py add --kind source`.
- Log any open disagreements via `memory.py add --kind disagreement`.
- **Resolve every Reviewer `KILL` / `FIX_FIRST` finding before starting Phase N.**
