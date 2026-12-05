# MnM Architecture

MnM (**Make No Mistake**) enforces scientific ML rigor through two layers: **deterministic Python scripts** that fail fast on measurable mistakes, and **five adversarial council personas** that debate every decision in a live localhost iOS Messages viewer.

## Directory Tree

```text
mnm/
├── bin/mnm.mjs                        # Zero-dep Node installer & doctor for all major coding agents
├── skills/mnm/
│   ├── SKILL.md                       # Main protocol: Phase 0, 3-rung compute ladder, Pre-Ship boundary gate
│   ├── references/
│   │   ├── council-briefs.md          # Personas, Pure-Questions Socrates, natural texting style
│   │   └── model-routing.md           # Cross-family & single-provider model tiering
│   ├── scripts/
│   │   ├── audit.py                   # Deterministic duplicate, leak, temporal, ECE, DM-test & suite auditor
│   │   ├── ledger.py                  # Experiment TSV ledger + 0ms Auto-Karen watchdog
│   │   ├── chat.py                    # CLI for posting multi-bubble bursts, typing indicators, Tapbacks & inbox
│   │   └── chat_server.py             # Zero-dependency localhost iOS Messages web server + ledger sparkline
│   └── assets/avatars/                # Optimized 256px council portraits
├── docs/                              # Architecture, host install matrix, brand & README visuals
└── tests/test_mnm.py                  # Automated unit & live HTTP integration tests
```

## Core Design Principles

1. **Tools enforce what prose cannot.** Instead of hoping an agent remembers to check duplicates, sequential autocorrelation, single-seed variance, or wall-clock cheats, `audit.py` and `ledger.py` emit explicit machine-readable flags (`WARN_SEQUENTIAL`, `OVERFIT_GAP`, `ZERO_WALL_CHEAT`, `UNAUDITED_FULL`, `STALL`, `QUALIFY_CLAIM`).
2. **Pure Socratic Method (*elenchus*).** Socrates is strictly forbidden from proposing fixes, architectures, or hyperparameters. By asking only uncomfortable questions about unfair baselines, calibration vs ranking, indirect cross-fold OOF leakage, and unseen external validity, Socrates prevents confirmation bias and forces Einstein and Zuck to discover real mechanisms.
3. **Right-sized cross-family routing.** Putting flagship high-thinking models on every subagent wastes tokens; under-powering critics misses subtle bugs. MnM allocates deep cross-family reasoning to **Socrates** and **Gordon Ramsay**, fast synthesis/scouting to **Einstein**, and 0-token Python + lightweight escalation to **Karen**.
4. **Honest regime boundaries.** Before any claim ships, MnM requires leave-one-out component ablations, frozen unseen real-world evaluations, paired significance checks (`audit.py significance` + `suite-check`), and an explicit written boundary stating where the method fails (e.g. in-distribution interpolation vs out-of-distribution extrapolation).
