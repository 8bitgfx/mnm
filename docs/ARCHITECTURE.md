# Architecture

Two layers. Python scripts catch measurable mistakes for free. Three reviewer roles, each fed only a bias-separated packet, check the rest. A local chat panel shows both.

## Layout

```text
mnm/
├── AGENTS.md                  Rules for working on this repo
├── bin/mnm.mjs                Installer: install, setup, doctor, uninstall (Node built-ins only)
├── skills/mnm/                The skill. Installed as one folder.
│   ├── SKILL.md               Entry point: team, startup, reviewer rules, phase index
│   ├── agents/                One prompt per reviewer, each a standalone subagent file
│   │   ├── scout.md
│   │   ├── reviewer.md
│   │   └── questioner.md
│   ├── protocols/             Loaded when a phase starts
│   │   ├── phase0-audit.md
│   │   ├── iteration-loop.md
│   │   └── pre-ship.md
│   ├── references/
│   │   ├── setup.md           Config keys and setup questions
│   │   └── model-routing.md   Which model runs which role
│   └── scripts/               Python 3.9+ standard library only
│       ├── audit.py           Duplicates, group overlap, leak scan, temporal, calibration, significance, suite check
│       ├── ledger.py          Run ledger, per-scale champions, alarms, Watchdog posts
│       ├── memory.py          Shared memory and per-role packets
│       ├── chat.py            CLI: post, agent status, inbox, start, stop
│       └── chat_server.py     Chat panel and JSON API
├── docs/                      This file, HOSTS.md, README images
└── tests/test_mnm.py          Unit and live-server tests
```

## Where each thing is defined

Each fact lives in one file; the rest link to it.

| Topic | File |
| :--- | :--- |
| Roles and when they run | `skills/mnm/SKILL.md` |
| What a reviewer checks and returns | `skills/mnm/agents/<role>.md` |
| Config keys, setup questions, viewer modes | `skills/mnm/references/setup.md` |
| Model per role, cross-family routing | `skills/mnm/references/model-routing.md` |
| Alarm names and thresholds | `skills/mnm/scripts/ledger.py` |
| Install targets per host | `bin/mnm.mjs` (`HOSTS`), summarised in `docs/HOSTS.md` |

## Principles

1. **Scripts enforce what prose cannot.** `audit.py` writes JSONL receipts. `ledger.py` checks them, keeps `tiny` / `mid` / `full` champions apart, refuses to crown `BLOCKED` or `PROVISIONAL` runs, and posts alarms as the Watchdog.
2. **Reviewers don't inherit the Builder's story.** `memory.py packet` splits verified facts from `[UNVERIFIED ASSUMPTIONS]` and stamps `exp_id` and `git_sha`.
3. **Knowledge accumulates.** `.mnm/memory.jsonl` keeps what each claim rests on (measured, derived, or untested), where a method helps and fails, falsified ideas, open disagreements and checked sources across runs. Settled items appear in every packet so nobody investigates them twice.
4. **Plain output.** Reviewers write technical prose; the panel shows who said it, on which model, about which run.
