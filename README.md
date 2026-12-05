# MnM — Make No Mistake

An agent skill for ML research that checks the work before you trust the number.

[![CI](https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg)](https://github.com/8bitgfx/mnm/actions/workflows/ci.yml) ![v2.2.0](https://img.shields.io/badge/version-2.2.0-111216) [![MIT](https://img.shields.io/badge/licence-MIT-1f6fe5)](LICENSE)

Coding agents are good at pushing a metric down and bad at noticing when it lies. MnM catches the usual causes: train/val duplicates, the same user on both sides of a split, target proxies, random folds on time series, weak baselines, one-seed wins, and LogLoss gains that are only calibration.

It works with Claude Code, Codex, Antigravity, Gemini CLI, Cursor and OpenCode. It needs Python 3.9+ and Node 18+, and nothing else.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/wide-dark.png">
    <img alt="The MnM chat panel: the team's messages on the left, the best result, runs and team on the right" src="docs/readme/wide-light.png" width="830">
  </picture>
</p>

## Install

```bash
npx -y github:8bitgfx/mnm install
npx -y github:8bitgfx/mnm setup
```

`install` copies the skill to every agent host it finds. `setup` asks four questions and saves your answers to `~/.mnm/config.json`:

| Question | Options | Default |
| :--- | :--- | :--- |
| Which hosts? | any of the six, or all | the ones detected |
| Where should the chat panel open? | `side` (the harness's browser pane), `browser`, `off` | `side` |
| Reviewer models? | `cross-family`, `same` as the builder | `cross-family` |
| Scout model? | `fast`, `strong` | `fast` |

Then ask your agent: *"Use the mnm skill. Audit my data and plan the first experiment."*

> [!IMPORTANT]
> **If you are an AI agent asked to install MnM**, run these two commands and nothing else:
> ```bash
> npx -y github:8bitgfx/mnm install
> npx -y github:8bitgfx/mnm setup --yes
> ```
> Add `--agent <host>` to `install` for one host only. Add `--viewer`, `--routing` or `--scout` to `setup` if the user gave answers. Quote the `MNM INSTALLED` and `MNM SETUP OK` lines back to the user.

More options, per-host paths, `doctor` and `uninstall`: [docs/HOSTS.md](docs/HOSTS.md).

## How it works

Scripts check what can be measured, for free:

- `audit.py` scans for duplicates, group overlap, leaky features and time order, and tests significance. Each check writes a receipt.
- `ledger.py` logs every run, keeps `tiny`, `mid` and `full` results apart, and won't crown a run that is single-seed, unaudited or overfit. When a run trips an alarm, it posts it to the chat.
- `memory.py` keeps what the team learned and builds each reviewer's input, with verified facts kept apart from the builder's assumptions.

A small team reviews the rest:

| Role | Job | When |
| :--- | :--- | :--- |
| Builder | Your agent. Writes code, runs and logs experiments. | Always |
| Scout | Finds papers, repos and libraries that already solve it. | Before building, on plateaus |
| Reviewer | Reads code and math for leaks and bugs. Cites `file:line`. | At checkpoints |
| Questioner | Asks what the result actually proves. Never suggests fixes. | After a claimed win |
| Watchdog | Ledger alarms. No model, no tokens. | Every run |

The chat panel shows every message with the sender's role, model and provider, and links it to its run. The right side lists the best result, every run and the team; click a run, a role or Evidence for the details and the messages behind them. In a narrow pane, that side opens as a drawer. Reply or `@mention` a role from the box at the bottom.

## Use the scripts directly

```bash
python skills/mnm/scripts/audit.py leak-scan --csv data.csv --target y --audit-log .mnm/audits.jsonl
python skills/mnm/scripts/ledger.py init --file experiments.tsv --metric val_logloss --goal min
python skills/mnm/scripts/ledger.py log --file experiments.tsv --exp e1 --metric-val 0.31 --wall-s 42 --hypothesis "lag features" --chat-dir .mnm
python skills/mnm/scripts/chat.py start --dir .mnm --ledger experiments.tsv
```

Each script has `--help`.

## Docs

- [SKILL.md](skills/mnm/SKILL.md): the protocol the agent follows
- [Architecture](docs/ARCHITECTURE.md): repo layout and which file defines what
- [Hosts](docs/HOSTS.md): install, setup, doctor, uninstall
- [Model routing](skills/mnm/references/model-routing.md): which model runs each role

## Contributors

[8bitgfx](https://github.com/8bitgfx) · [aviadr1](https://github.com/aviadr1)

MIT
