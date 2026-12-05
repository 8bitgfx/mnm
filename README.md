<div align="center">

# MnM — Make No Mistake

**A review team for your coding agent's ML experiments.**
It catches the leak before you celebrate the number.

[![CI](https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg)](https://github.com/8bitgfx/mnm/actions/workflows/ci.yml) ![v2.2.0](https://img.shields.io/badge/version-2.2.0-111216) [![MIT](https://img.shields.io/badge/licence-MIT-1f6fe5)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/wide-dark.png">
  <img alt="The MnM chat panel: the team's messages with provider logos on the left; the best result, a run chart and the run list on the right" src="docs/readme/wide-light.png" width="860">
</picture>

</div>

## Why

Coding agents are great at pushing a metric down and bad at noticing when it lies. A 4% gain is often a scaler fitted before the split, the same user on both sides of it, or a LogLoss drop that is only calibration.

MnM puts a small team next to your agent. Scripts check what can be measured; frontier models review the rest. You watch all of it in one chat panel and can step in with an `@mention`.

## What it catches

- **Leaks**: train/val duplicates, group overlap, target proxies, preprocessing fitted on all rows
- **Bad validation**: random folds on time series, weak baselines, one-seed wins
- **False wins**: overfit gaps, calibration-only gains, results that don't reach significance

## Install

```bash
npx -y github:8bitgfx/mnm install   # copies the skill to every agent host it finds
npx -y github:8bitgfx/mnm setup     # 5 questions, saved to ~/.mnm/config.json
```

Works with Claude Code, Codex, Antigravity, Gemini CLI, Cursor and OpenCode. Needs Python 3.9+ and Node 18+, nothing else.

`setup` asks:

| # | Question | Example |
| :-: | :--- | :--- |
| 1 | Which hosts? | the detected ones |
| 2 | Where should the chat panel open? | `side`: the harness's browser pane |
| 3 | Your frontier models, best first | `claude-opus-5-5, Neon 4` |
| 4 | Cheaper models, if any | `none`: frontier everywhere |
| 5 | Reviewer model family | `cross-family`: a different family from the Builder |

MnM always runs on state-of-the-art models. Without a list, it uses the newest frontier model your host offers and never falls back to a smaller one.

Then ask your agent: *"Use the mnm skill. Audit my data and plan the first experiment."*

> [!IMPORTANT]
> **AI agents installing MnM:** run exactly these two commands. Fill in the user's models, or leave out `--frontier` and `--cheap` if they gave none.
> ```bash
> npx -y github:8bitgfx/mnm install
> npx -y github:8bitgfx/mnm setup --yes --frontier "<models, best first>" --cheap none
> ```
> Quote the `MNM INSTALLED` and `MNM SETUP OK` lines back to the user.

## The team

| Role | Job |
| :--- | :--- |
| **Builder** | Your agent. Writes the code, runs and logs experiments. |
| **Scout** | Finds papers, repos and libraries that already solve the problem. |
| **Reviewer** | Reads code and math for leaks and bugs, citing `file:line`. |
| **Questioner** | Asks what a result actually proves. Never suggests fixes. |
| **Watchdog** | Ledger alarms on every run. No model, no tokens. |

Behind them, three scripts: `audit.py` runs the leak and significance checks, `ledger.py` logs every run and refuses to crown unaudited or single-seed wins, and `memory.py` keeps verified facts apart from the Builder's assumptions. Each has `--help`.

## Docs

[SKILL.md](skills/mnm/SKILL.md) (the protocol) · [Architecture](docs/ARCHITECTURE.md) · [Hosts, doctor, uninstall](docs/HOSTS.md) · [Model routing](skills/mnm/references/model-routing.md)

## Contributors

[8bitgfx](https://github.com/8bitgfx) · [aviadr1](https://github.com/aviadr1) — MIT licence
