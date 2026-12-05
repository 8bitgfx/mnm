# MnM Architecture

MnM has three parts: Python checks that fail fast, a small council of reviewer agents, and a local chat viewer.

## Layout

```text
mnm/
├── bin/mnm.mjs                 # Installer and doctor (Node, no dependencies)
├── skills/mnm/
│   ├── SKILL.md                # Main protocol
│   ├── references/
│   │   ├── council-briefs.md   # Council roles and rules
│   │   └── model-routing.md    # Which model for which role
│   ├── scripts/
│   │   ├── audit.py            # Duplicates, leaks, temporal, calibration, significance, suite-check
│   │   ├── ledger.py           # experiments.tsv log + automatic alarms (Karen)
│   │   ├── chat.py             # CLI: start, post, agent, typing, inbox, stop
│   │   └── chat_server.py      # Local iOS Messages-style web viewer
│   └── assets/avatars/         # Council portraits
├── docs/                       # This file, hosts, brand and README images
└── tests/test_mnm.py           # Unit and live HTTP tests
```

## Principles

1. **Tools enforce what prose can't.** `audit.py` and `ledger.py` return explicit flags (`WARN_SEQUENTIAL`, `OVERFIT_GAP`, `ZERO_WALL_CHEAT`, `UNAUDITED_FULL`, `STALL`, ...), so the agent can't forget a check.
2. **Karen is code, not a model.** She is the `ledger.py` alerts. `ledger.py log ... --chat-dir .mnm` posts a tripped alarm to the chat with a suggested next step. Cost: 0 tokens.
3. **Socrates only asks.** He never proposes fixes, so he can't anchor the builder on his own idea.
4. **Gordon runs at gates only.** Eval changes, overfit alarms, before shipping. He cites file:line.
5. **Euler goes first.** Prior art, theorems and fast libraries before anything gets built.
6. **Route models by role.** Strongest models for Zuck, Socrates and Gordon (Gordon ideally from another family), a fast model for Euler. See [model-routing.md](../skills/mnm/references/model-routing.md).
7. **Ship with a boundary.** Ablations, a paired significance test (`audit.py significance`, `suite-check`), and a written note on where the method fails.
