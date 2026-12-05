---
name: mnm
description: >-
  Run MnM (Make No Mistake), a utility-first ML research council with a localhost chat
  console (Zuck, Euler, Gordon Ramsay, Socrates, and 0-token Karen watchdog). Enforces
  deterministic data/leakage/group/significance audits (audit.py), scale-scoped verified
  ledgers with auto-posted alarms (ledger.py), bias-separated collective memory and role
  packets (memory.py), Pure-Questions Socrates, and prior-art discovery (Euler). Use for
  rigorous ML research without leakage, bad baselines, or wasted runs.
---

# MnM — Make No Mistake

A utility-first, domain-general **ML research council** paired with a local research console (`http://127.0.0.1:8765`).

**Core Principle:** Maximize intelligence per token. Deterministic Python scripts ([audit.py](./scripts/audit.py), [ledger.py](./scripts/ledger.py), [memory.py](./scripts/memory.py)) catch measurable mistakes at 0 tokens; reviewer agents read only their own role file and a bias-separated evidence packet, writing in plain, direct technical prose (no comedy gimmicks).

## The Council (Progressive Disclosure)

| Name (Role) | Handle | Role File | Active When |
| :--- | :--- | :--- | :--- |
| **Zuck** (Builder) | `zuck` | Parent session (you) | Always — runs scripts, codes, logs ledger/memory, decides |
| **Euler** (Prior-Art Scout) | `euler` | [agents/euler.md](./agents/euler.md) | Phase 0, pivots, plateaus, mathematical bottlenecks |
| **Gordon Ramsay** (Code & Math Falsifier) | `gordon-ramsay` | [agents/gordon-ramsay.md](./agents/gordon-ramsay.md) | Gates only: Phase 0, eval/data/arch changes, `OVERFIT_GAP`/`BLOCKED`/`PROVISIONAL`, Pre-Ship |
| **Socrates** (Questions Only) | `socrates` | [agents/socrates.md](./agents/socrates.md) | After major benchmarks or claims (*elenchus* loop — **questions only**) |
| **Karen** (Watchdog, 0 tokens) | `karen` | *No LLM agent* (`ledger.py --chat-dir`) | Every logged run automatically at 0 tokens |

Model tiering & dynamic Euler escalation: [references/model-routing.md](./references/model-routing.md).

## Mandatory Startup

1. **Initialize or resume the ledger** (never overwrites existing runs without `--force`):
   ```bash
   python "<skill_dir>/scripts/ledger.py" init --file experiments.tsv \
     --metric <metric> --goal <min|max> --budget-s <sec> --min-delta <delta> \
     --dummy-val <val> --max-gap <gap> --split-type <split> \
     --secondary-metric <sec> --audit-log .mnm/audits.jsonl --resume
   ```
2. **Start the local console** and share the clickable `http://127.0.0.1:<port>` link:
   ```bash
   python "<skill_dir>/scripts/chat.py" start --dir .mnm --title "MnM: <goal>" --ledger experiments.tsv
   ```
   *(In sandboxed runners that reap child processes, launch `chat_server.py --dir .mnm --ledger experiments.tsv` as a daemon after writing `.mnm/meta.json`.)*
3. **Log runs with `--chat-dir .mnm`** so Karen auto-posts tripped alarms at 0 tokens, and post reviewer updates with provenance & evidence:
   ```bash
   python "<skill_dir>/scripts/chat.py" agent --dir .mnm --who <handle> --model "<model>" --status working --task "<task>"
   python "<skill_dir>/scripts/chat.py" post --dir .mnm --who <handle> \
     --exp <exp> --git-sha <sha> --source-model "<model>" --session-id <id> \
     --evidence "<proof>" --text "message 1 || message 2"
   ```
   Check unread user replies between runs: `python "<skill_dir>/scripts/chat.py" inbox --dir .mnm --unread --ack`

## Context & Debate Rules

1. **Bias-Separated Role Packets (Default):** Build each reviewer's input deterministically via:
   ```bash
   python "<skill_dir>/scripts/memory.py" packet --dir .mnm --role euler|gordon|socrates \
     --ledger experiments.tsv --audit-log .mnm/audits.jsonl [--since-exp <exp>] [--files a.py]
   ```
   Separates **Verified Facts** from **`[UNVERIFIED ASSUMPTIONS]`**, preserves verbatim agent insights in `.mnm/memory.jsonl`, and stamps every critique with `exp_id` + `git_sha`.
2. **Dual Output (Technical + Chat):** Reviewers return complete technical reasoning (logged verbatim via `memory.py`) plus a concise `CHAT:` summary (1–3 plain-prose bubbles separated by `||`) for `chat.py post`.
3. **2-Round Cap + Preserved Dissent:** Fire Round 1 in parallel; at most 1 cross-exam round on conflict, then **run code**. Record unresolved disagreements via `memory.py add --kind disagreement` so experiments settle them.

## Phase Protocols (Load On Demand)

- **Phase 0 (Audits, Groups, Leakage & Baselines):** [protocols/phase0-audit.md](./protocols/phase0-audit.md)
- **Phase N (3-Rung Ladder, `INFO_GAIN`, Memory & Refresh):** [protocols/iteration-loop.md](./protocols/iteration-loop.md)
- **Pre-Ship (Ablations, External Validity, HLN Significance & Boundaries):** [protocols/pre-ship.md](./protocols/pre-ship.md)
