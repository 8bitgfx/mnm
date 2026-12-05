# MnM Architecture

MnM (**Make No Mistake**) keeps ML research honest with two layers: **zero-dependency Python scripts** that catch measurable mistakes at 0 tokens, and **three focused reviewer roles** fed bias-separated context packets and displayed in a calm localhost console.

## Directory Tree

```text
mnm/
├── AGENTS.md                           # Short contributor rules for developing MnM
├── bin/mnm.mjs                         # Zero-dep Node installer & doctor (with script smoke checks)
├── skills/mnm/
│   ├── SKILL.md                        # Lean progressive-disclosure router (<5 KB)
│   ├── agents/                         # Individual role prompts (loaded separately per reviewer)
│   │   ├── euler.md                    # Prior-Art & Cross-Disciplinary Scout
│   │   ├── gordon-ramsay.md            # Code & Math Falsifier (gates only)
│   │   └── socrates.md                 # Pure Socratic Method (questions only)
│   ├── protocols/                      # On-demand phase guides (loaded only when entering phase)
│   │   ├── phase0-audit.md             # Data, leakage, group/temporal & baseline gate
│   │   ├── iteration-loop.md           # 3-rung ladder, INFO_GAIN, dissent & signal refresh
│   │   └── pre-ship.md                 # Ablations, frozen external validity & regime boundary
│   ├── references/
│   │   ├── model-routing.md            # Cross-family routing & dynamic Euler math escalation
│   │   └── council-briefs.md           # Pointer to agents/ & memory.py packet
│   ├── scripts/
│   │   ├── audit.py                    # Affected-row duplicates, group overlap, numeric+categorical/MI leak-scan, temporal, calibration bounds, HLN DM test, suite-check + receipts
│   │   ├── ledger.py                   # Scale-scoped verified ledger, BLOCKED/PROVISIONAL/INFO_GAIN, CALIBRATION_ONLY, receipt verification, safe init, 0-token Karen auto-post
│   │   ├── memory.py                   # Append-only collective memory (.mnm/memory.jsonl) & bias-separated role context packets
│   │   ├── chat.py                     # Code-block-safe CLI, agent telemetry, evidence chips, provenance & unread inbox cursor
│   │   └── chat_server.py              # Calm zero-dep localhost research console, unified champion selection & token-protected shutdown
│   └── assets/avatars/                 # Static council avatars (zuck, euler, gordon-ramsay, socrates, karen)
├── docs/                               # Architecture, host install matrix, brand & README visuals
└── tests/test_mnm.py                   # Regression, unit & live HTTP integration tests
```

## Core Design Principles

1. **Tools enforce what prose cannot.** `audit.py` writes verifiable JSONL receipts (`audits.jsonl`) for affected-row duplicates, entity/group overlap, numeric + categorical/nonlinear leaks, temporal stickiness & date columns, calibration bounds, HLN small-sample significance, and catastrophic-loss-guarded suite checks. `ledger.py` isolates `tiny`/`mid`/`full` champions, blocks invalid runs from crowning Champion (`BLOCKED`/`PROVISIONAL`), honors ablations via `INFO_GAIN`, flags `CALIBRATION_ONLY`, and auto-posts Karen alerts at 0 tokens.
2. **Zero inherited coordinator bias.** Instead of forking Zuck's assumptions into every reviewer, `memory.py packet --role euler|gordon|socrates` separates raw metrics & verified discoveries from `[UNVERIFIED ASSUMPTIONS]` and stamps every critique with exact `exp_id` and `git_sha`.
3. **Accumulate knowledge across runs.** `.mnm/memory.jsonl` stores verbatim discoveries, open unresolved disagreements, falsified hypotheses, and Euler's prior-art source cache so every iteration builds on what was learned.
4. **Utility-first, zero theater.** Plain technical prose, no reactions or motion gimmicks, 0-token Karen watchdog, and progressive disclosure so reviewers load only their own role file.
