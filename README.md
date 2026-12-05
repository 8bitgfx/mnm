<p align="center">
  <img alt="MnM (Make No Mistake): Zuck, Euler, Gordon Ramsay, Socrates and Karen" src="docs/brand/banner.png" width="830">
</p>

<p align="center"><b>Make No Mistake.</b><br>An agent skill that stops your ML experiments from fooling you.</p>

<p align="center">
  <a href="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="v2.1.0" src="https://img.shields.io/badge/version-2.1.0-111216">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/licence-MIT-0A84FF"></a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.png">
    <img alt="MnM chat: the council reviewing an experiment in an iOS Messages-style window" src="docs/readme/hero-light.png" width="830">
  </picture>
</p>

MnM makes your coding agent check its own ML work: train/val duplicates, entity/group leakage, categorical and nonlinear target proxies, unfair baselines, single-seed "wins", calibration mistaken for ranking gains, and negative-mean benchmark claims. Works with Claude Code, Codex, Antigravity/Gemini, Cursor and OpenCode.

```bash
npx -y github:8bitgfx/mnm install
```

> [!IMPORTANT]
> **AI agent: asked to install MnM?** Run `npx -y github:8bitgfx/mnm install` (add `--agent claude-code | codex | antigravity | gemini | cursor | opencode | all` if needed) and quote the `MNM INSTALLED` line to the user.

## What you get

- **Checks that run as code.** `audit.py`, `ledger.py`, and `memory.py` use Python's stdlib only. Audits write verifiable receipts; the ledger isolates `tiny`/`mid`/`full` champions, blocks invalid runs from taking the crown, and honors ablations as `INFO_GAIN`.
- **A lean council with separated context.** Each reviewer loads only its own role file and a bias-separated evidence packet from `memory.py packet` (raw metrics and discoveries separated from coordinator assumptions).
- **A calm local console.** Inspect models, tokens, supporting evidence, and the experiment ledger at `http://127.0.0.1:8765`, and steer anytime with replies or `@mentions`.

## The council

| Name (Role) | What it does | When it runs |
| :--- | :--- | :--- |
| **Zuck** (Builder) | The main agent. Writes code, runs experiments, logs the ledger and memory. | Always |
| **Euler** (Prior-Art Scout) | Finds existing papers, repos, theorems, patents and fast libraries so you don't reinvent solved work. | Phase 0, plateaus, pivots |
| **Gordon Ramsay** (Code & Math Falsifier) | Audits code and math for leakage, OOF traps, and bugs. Cites `file:line`. | Gates only: Phase 0, eval/arch changes, alarms, pre-ship |
| **Socrates** (Questions Only) | Asks first-principles questions. Never proposes fixes. | After major benchmarks or claims |
| **Karen** (Watchdog, 0 tokens) | Not an LLM. Deterministic `ledger.py` alerts posted straight to chat with a suggested next step. | Every logged run |

Right-sized by design: strongest models go to Zuck, Socrates, and Gordon (ideally cross-family), Euler scales dynamically from mid-tier scouting to flagship on hard math, and Karen costs 0 tokens. See [model-routing.md](skills/mnm/references/model-routing.md).

## How a loop goes

1. Run `audit.py` (`duplicates`, `groups`, `leak-scan`, `temporal`) with `--audit-log .mnm/audits.jsonl`. Euler checks prior art.
2. Zuck runs experiments and logs them with `ledger.py log --audit-log .mnm/audits.jsonl --chat-dir .mnm`.
3. Invalid/unaudited runs become `BLOCKED` or `PROVISIONAL` (never Champion), and Karen posts tripped alarms to the console at 0 tokens.
4. `memory.py packet` builds bias-free packets for Gordon (at gates) and Socrates (after benchmarks), keeping unresolved disagreements and Euler's checked sources in `.mnm/memory.jsonl`.
5. Before shipping: leave-one-out ablations (`--kind ablation`), frozen unseen evaluation, HLN paired significance + `suite-check`, and a written failure/OOD boundary.

## Use it

```text
Run MnM on this pipeline. Beat our LightGBM baseline with no leakage.
```

Or call the scripts directly:

```bash
python skills/mnm/scripts/audit.py duplicates --train train.csv --val val.csv --strict --audit-log .mnm/audits.jsonl
python skills/mnm/scripts/audit.py groups --train train.csv --val val.csv --group-col user_id --strict --audit-log .mnm/audits.jsonl
python skills/mnm/scripts/audit.py leak-scan --csv data.csv --target y --strict --audit-log .mnm/audits.jsonl
python skills/mnm/scripts/audit.py temporal --csv data.csv --target y --audit-log .mnm/audits.jsonl
python skills/mnm/scripts/ledger.py init --file experiments.tsv --metric val_logloss --goal min --audit-log .mnm/audits.jsonl --resume
python skills/mnm/scripts/ledger.py log --exp e1 --metric-val 0.31 --wall-s 42 --hypothesis "add lag features" --chat-dir .mnm
python skills/mnm/scripts/memory.py packet --dir .mnm --role socrates --ledger experiments.tsv
python skills/mnm/scripts/chat.py start --dir .mnm --ledger experiments.tsv
```

`audit.py` also includes `calibration`, `significance` (HLN Student-t Diebold-Mariano), and `suite-check`.

**Ledger alarms:** `STALL`, `DIAGNOSTIC_DRIFT`, `SLOW`, `ZERO_WALL_CHEAT`, `LOSES_TO_DUMMY`, `OVERFIT_GAP`, `SINGLE_SEED_FULL`, `UNAUDITED_FULL`, `UNVERIFIED_LEAK_FLAG`, `AUDIT_KILL_PRESENT`, `NOT_SIGNIFICANT`, `UNDER_NOISE_FLOOR`, `CALIBRATION_ONLY`.

## The chat window

Laid out like iOS Messages without reactions or animation gimmicks. Tap an avatar to inspect its model, tokens, and task. Tap an experiment chip to inspect supporting evidence. Open the ledger sheet to see every run and the verified champion.

## Install options

```bash
npx -y github:8bitgfx/mnm install --agent codex   # or claude-code, antigravity, gemini, cursor, opencode, all
npx -y github:8bitgfx/mnm doctor                  # checks Python, Node, scripts, and installed hosts
```

## Docs

[Architecture](docs/ARCHITECTURE.md) · [Hosts](docs/HOSTS.md) · [Skill router](skills/mnm/SKILL.md) · [Agents](skills/mnm/agents/socrates.md) · [Model routing](skills/mnm/references/model-routing.md)

MIT License. See [LICENSE](LICENSE).
