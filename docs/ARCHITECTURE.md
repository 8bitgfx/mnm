# Architecture

Two layers. Python scripts catch measurable mistakes for free and wrap the community tools each field trusts. Three reviewer roles, each fed only a bias-separated packet, check the rest. A local chat panel shows both.

## Layout

```text
mnm/
├── AGENTS.md                  Rules for working on this repo
├── bin/mnm.mjs                Installer: install, setup, doctor, uninstall (Node built-ins only)
├── skills/mnm/                The skill. Installed as one folder.
│   ├── SKILL.md               Entry point: modes, domains, team, how to work, startup
│   ├── agents/                One domain-neutral prompt per reviewer
│   │   ├── scout.md
│   │   ├── reviewer.md
│   │   └── questioner.md
│   ├── protocols/             Loaded when a mode or stage starts
│   │   ├── consult.md         Plan before any work
│   │   ├── appraise.md        Explain an existing paper, repo or result
│   │   ├── iteration-loop.md  Investigate: scale ladder, failures, who to wake
│   │   └── pre-ship.md        Gates before any claim
│   ├── domains/               Packs: rulers, usual mistakes, checks, community tools
│   │   ├── ml/                DOMAIN.md, phase0-audit.md, metric-first.md
│   │   ├── math/              DOMAIN.md (Lean 4 tooling and the proof gate)
│   │   ├── perf/              DOMAIN.md (profiling, benchmarking, equivalence)
│   │   ├── science/           DOMAIN.md (pre-registration, power, causal design)
│   │   └── quant/             DOMAIN.md (trading and financial time series: DSR, effective n, matched risk)
│   ├── references/
│   │   ├── setup.md           Config keys and setup questions
│   │   ├── model-routing.md   Which model runs which role
│   │   └── anchors/           Known-answer documents for calibrating a Referee model
│   └── scripts/               Python 3.9+ standard library only
│       ├── audit.py           ML data checks: duplicates, groups, leak scan, temporal, near-dup, judge agreement, calibration, significance, suite check
│       ├── checks.py          lean-check, bench-compare, equivalence, power, multitest, neff, dsr, referee-anchor, custom (agent-made tools)
│       ├── ledger.py          Run ledger, per-scale champions, gate receipts, alarms, Watchdog posts
│       ├── memory.py          Shared memory (claimed, checked, settled, reopened), question chains, per-role packets
│       ├── chat.py            CLI: post, agent status, inbox, start, stop
│       └── chat_server.py     Chat panel and JSON API
├── docs/                      This file, HOSTS.md, README images
└── tests/test_mnm.py          Unit and live-server tests
```

Per project, MnM writes `.mnm/` (memory, receipts, chat) and agents may add `.mnm/tools/` for their own checks.

## Where each thing is defined

Each fact lives in one file; the rest link to it.

| Topic | File |
| :--- | :--- |
| Modes, roles and how to work | `skills/mnm/SKILL.md` |
| What a reviewer checks and returns | `skills/mnm/agents/<role>.md` |
| A field's rulers, mistakes, tools and gates | `skills/mnm/domains/<pack>/DOMAIN.md` |
| Config keys, setup questions, viewer modes | `skills/mnm/references/setup.md` |
| Model per role, cross-family routing | `skills/mnm/references/model-routing.md` |
| Which receipts gate the ledger | `skills/mnm/scripts/ledger.py` (`verify_audit_log`) |
| Alarm names and thresholds | `skills/mnm/scripts/ledger.py` |
| Install targets per host | `bin/mnm.mjs` (`HOSTS`), summarised in `docs/HOSTS.md` |

## Principles

1. **Freedom in how to think, rigour in what is claimed.** No fixed phases or round counts. The agent picks the method (derive, look up, simulate, run); gates apply only to claims.
2. **Wrap community tools, don't rebuild them.** Lean, hyperfine and the field's own libraries do the work; MnM turns their output into receipts and verdicts.
3. **Scripts enforce what prose cannot.** Receipts in `.mnm/audits.jsonl` gate the ledger: ML leak checks, `equivalence`, `lean_check` and validated `custom_*` tools. A `KILL` blocks a champion.
4. **Reviewers don't inherit the Builder's story.** `memory.py packet` splits verified facts from `[UNVERIFIED ASSUMPTIONS]`, and unchosen framings stay visible as hypotheses.
5. **Knowledge accumulates and can be reopened.** Proofs stay `claimed` until checked. Settled items carry what would reopen them, and contradicting evidence reopens them. Question chains carry over between sessions.
6. **Tools are tested like rulers.** An agent-made check gates only after it flags a planted error and passes a clean case.
