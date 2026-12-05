---
name: mnm
description: >-
  Run MnM (Make No Mistake), an ML research council that keeps experiments honest. Zero-dependency
  checks (audit.py for leakage, splits, calibration and significance; ledger.py for an experiment
  log with automatic alarms), a small set of reviewer agents with one job each — Zuck (Builder),
  Euler (Prior-Art Scout), Gordon Ramsay (Code & Math Falsifier), Socrates (Questions Only) — and
  Karen (Watchdog), which is ledger.py's deterministic alerts, not an LLM. A localhost chat viewer
  shows the council, the evidence and the ledger. Use when the user asks for MnM, Make No Mistake,
  an ML research council, or rigorous baseline-to-frontier ML work.
---

# MnM — Make No Mistake

Do ML work without fooling yourself. Scripts catch the mechanical mistakes for free; a few reviewer agents catch the rest, each only when its job applies. The user watches and replies in a local chat window.

**Rule of thumb:** deterministic checks first, agents second. Never spend tokens on what `audit.py` or `ledger.py` can decide.

## The council

| Handle | Name (Role) | Job | Runs |
| :--- | :--- | :--- | :--- |
| `zuck` | **Zuck** (Builder) | You, the parent agent. Writes code, runs experiments, logs every run, makes the call. | Always |
| `euler` | **Euler** (Prior-Art Scout) | Finds existing papers, repos, theorems, crates and fast libraries that already solve the sub-problem, matched to this hardware. Never invents. | Phase 0, before building anything non-trivial, on plateaus |
| `gordon-ramsay` | **Gordon Ramsay** (Code & Math Falsifier) | Reads the actual code and math. Finds leakage, fold/OOF mistakes, train/test mismatches, wrong signs, weak baselines. Every finding has `file:line` or a proof and one falsification test. Verdict: `KILL`, `FIX_FIRST` or `PASS`. | Gates only: Phase 0, eval/data/architecture changes, `OVERFIT_GAP`, before shipping |
| `socrates` | **Socrates** (Questions Only) | Asks the questions that expose unfair comparisons, missing ablations, untested claims and unstated failure regimes. Never proposes fixes. | After a major result or any claim of improvement |
| `karen` | **Karen** (Watchdog, 0 tokens) | Not an agent. `ledger.py log --chat-dir .mnm` posts tripped alarms to the chat with a next step. | Every logged run, automatically |

Personas are names only. All council output is plain, technical and short: findings, numbers, evidence, next step. No role-play, insults or catchphrases.

## Startup

1. **Ledger:**
   ```bash
   python "<skill_dir>/scripts/ledger.py" init --file experiments.tsv \
     --metric <metric> --goal <min|max> --budget-s <sec> \
     --min-delta <delta> --dummy-val <dummy_val> --max-gap <overfit_gap>
   ```
2. **Chat viewer** (opens `http://127.0.0.1:8765`; share the link):
   ```bash
   python "<skill_dir>/scripts/chat.py" start --dir .mnm --title "MnM: <goal>" --ledger experiments.tsv
   ```
   In shells that kill child processes, run `chat_server.py --dir .mnm --ledger experiments.tsv` as a daemon instead. Use `--bind 0.0.0.0` only when the user wants LAN/phone access.
3. **Posting to the chat:**
   - Agent status (shown when the user taps an avatar):
     `chat.py agent --dir .mnm --who <handle> --model "<model>" --provider "<provider>" --status working --task "<task>" --tokens <n>`
   - Typing indicator before waking a member: `chat.py typing --dir .mnm --who <handle>`
   - Message (`||` splits into separate bubbles; link evidence so claims are inspectable):
     `chat.py post --dir .mnm --who <handle> --text "finding || next step" [--reply-to <id>] [--exp exp03] [--evidence "..."] [--artifact path]`
   - Read the user's replies and @mentions between iterations: `chat.py inbox --dir .mnm`

## Model routing

Strongest reasoning on Zuck, Socrates and Gordon; Gordon and Socrates from a **different model family** than Zuck when the host allows it (shared blind spots are the main failure). A fast model for Euler. Zero tokens for Karen. Call `orchestrator_capabilities` once before the first `delegate_task`. Presets: [references/model-routing.md](./references/model-routing.md). Briefs: [references/council-briefs.md](./references/council-briefs.md).

**Context:** fork members from the coordinator when the host supports it; re-fork every ~5–6 iterations or after a pivot. Otherwise pass the Context Card from the briefs.

**Debate:** members answer independently and in parallel. If two disagree on a costly bet, one cross-examination round, then Zuck decides and runs the experiment. Never more than two rounds before running something.

**Block or not:** wait for the council at Phase 0, before runs over ~5 minutes, at pivots/plateaus and before shipping. Otherwise keep iterating and fold their input into the next run.

## Phase 0 — audit before tuning (blocking)

1. **Hardware and throughput:** GPU/VRAM, CPU/RAM, installed libs, whether data loading or compute is the bottleneck.
2. **`audit.py`:**
   - `duplicates` — exact overlap across train/val/test.
   - `temporal` — lag-1 autocorrelation. If the data is sequential or grouped, random K-fold is not allowed: use forward-chaining with an embargo gap or `GroupKFold`.
   - `leak-scan` — any single feature that predicts the target suspiciously well.
   - Label-permutation check: training on shuffled labels must fall to dummy performance.
3. **Splits:** train / early-stop / val plus a quarantined test set evaluated once, in a separate script. Fit scalers, encoders and feature selection inside each fold.
4. **Baselines and metrics:** proper scoring rules; track both a calibration metric and a ranking metric. Log `exp00_dummy` and a matched `exp01_baseline` (same folds, bagging, native categoricals, wall-clock accounting). Estimate the ceiling if possible.
5. **Stacked / multi-stage models:** no fold-k labels reaching fold-k meta-features through OOF predictions; test-time inference matches what was validated.
6. **Council:** wake `euler`, `gordon-ramsay` and `socrates` in parallel. Resolve every `KILL` / `FIX_FIRST` before tuning.

## Iteration loop

Scale ladder (`--scale` in `ledger.py`): `tiny` (5–15% data, kill weak ideas cheaply) → `mid` (2–3 seeds/folds, gain must clear `max(min_delta, 1.5·std)`) → `full` (confirm it transfers).

Each iteration:
1. **Look at the errors before changing the model.** Residuals over time, calibration and tail ECE (`audit.py calibration`), worst-loss clusters, subgroup slices. Share the snapshot with Euler and Socrates on plateaus.
2. **One hypothesis per run.** Log it:
   ```bash
   python "<skill_dir>/scripts/ledger.py" log --file experiments.tsv --exp exp05 --metric-val <v> \
     --wall-s <cumulative seconds> --scale mid --std <s> --n-seeds 3 --train-val <v> \
     --secondary "roc=<v>" --p-value <p> --leak-checked --hypothesis "<one line>" --chat-dir .mnm
   ```
   Commit on `KEEP`; revert on `REVERT` / `NOISE_REVERT`.
3. **Route by result:**
   - Clean `KEEP` → `socrates`.
   - Eval/data/architecture change or `OVERFIT_GAP` → `gordon-ramsay` + `socrates`.
   - `STALL` or plateau → `euler` for prior art; Zuck decides pivot vs ship.
   - Any other alarm → follow Karen's next step before the next run.

Comparisons Socrates should keep pressing until they hold: identical folds and preprocessing across models; strongest simple comparators (dummy, base + Platt/temperature scaling, unconstrained OOF linear stack); leave-one-out ablations showing which component causes the gain.

## Before claiming a result

1. **Ablation:** each component earns its place against the strongest matched baseline.
2. **External validity:** freeze all choices, then test on unseen real datasets plus null/noise checks. Synthetic-only wins are not general claims.
3. **Significance:** `audit.py significance` (paired Diebold-Mariano, HAC lag for sequential data) across ≥3 seeds at `full` scale; `audit.py suite-check` to catch one dataset carrying the average.
4. **Written claim:** baselines beaten and not beaten; ranking vs calibration-only; win rate on unseen data including losses; where it is expected to fail (OOD, regime limits); one-shot test result; Gordon's `PASS`; `ledger.py report`.
5. Leave the viewer running for the user, or `chat.py stop --dir .mnm`.
