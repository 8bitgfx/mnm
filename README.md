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

MnM makes your coding agent check its own ML work: leakage, unfair baselines, single-seed "wins", calibration mistaken for real improvement, and time wasted on tiny tweaks. Works with Claude Code, Codex, Antigravity/Gemini, Cursor and OpenCode.

```bash
npx -y github:8bitgfx/mnm install
```

> [!IMPORTANT]
> **AI agent: asked to install MnM?** Run `npx -y github:8bitgfx/mnm install` (add `--agent claude-code | codex | antigravity | gemini | cursor | opencode | all` if needed) and quote the `MNM INSTALLED` line to the user.

## What you get

- **Checks that run as code.** `audit.py` and `ledger.py` need no dependencies. They catch what prose rules miss.
- **A small council of reviewer agents.** Each has one job and runs only when needed.
- **A local chat window.** Watch the council and reply to it at `http://127.0.0.1:8765`.

## The council

| Name (Role) | What it does | When it runs |
| :--- | :--- | :--- |
| **Zuck** (Builder) | The main agent. Writes code, runs experiments, logs them. | Always |
| **Euler** (Prior-Art Scout) | Finds existing papers, repos, theorems and fast libraries. | Before you build something |
| **Gordon Ramsay** (Code & Math Falsifier) | Checks code and math for leakage and bugs. Cites file:line. | Only at gates: eval changes, overfit alarms, before shipping |
| **Socrates** (Questions Only) | Asks hard questions. Never proposes fixes. | When a claim needs pressure |
| **Karen** (Watchdog, 0 tokens) | Not an LLM. It is the `ledger.py` alerts, posted to the chat with a suggested next step. | Every logged run |

Cheap by design: your strongest models go to Zuck, Socrates and Gordon (ideally Gordon from a different model family than Zuck), a fast model to Euler, nothing to Karen. See [model-routing.md](skills/mnm/references/model-routing.md).

## How a loop goes

1. Euler checks for prior art. Zuck audits the data (`audit.py`).
2. Zuck builds and logs each run to `experiments.tsv` with `ledger.py log`.
3. If a run trips an alarm, Karen posts it in the chat with a next step.
4. At a gate, Gordon checks the code and Socrates questions the claim.
5. Before shipping: multiple seeds, a significance test, and a written note on where it fails.

You can read the evidence in the chat window, or reply and @mention anyone.

## Use it

```text
Run MnM on this pipeline. Beat our LightGBM baseline with no leakage.
```

Or call the scripts yourself:

```bash
python skills/mnm/scripts/audit.py temporal --csv data.csv --target y
python skills/mnm/scripts/audit.py leak-scan --csv data.csv --target y --strict
python skills/mnm/scripts/ledger.py init --file experiments.tsv --metric val_logloss --goal min
python skills/mnm/scripts/ledger.py log --exp e1 --metric-val 0.31 --wall-s 42 --hypothesis "add lag features" --chat-dir .mnm
python skills/mnm/scripts/chat.py start --dir .mnm --ledger experiments.tsv
```

`audit.py` also has `duplicates`, `calibration`, `significance` and `suite-check`.

**Ledger alarms:** `STALL`, `SLOW`, `ZERO_WALL_CHEAT`, `LOSES_TO_DUMMY`, `OVERFIT_GAP`, `SINGLE_SEED_FULL`, `UNAUDITED_FULL`, `NOT_SIGNIFICANT`, `UNDER_NOISE_FLOOR`, `CALIBRATION_ONLY`.

## The chat window

Laid out like iOS Messages. Tap an avatar to see its model, tokens and task. Tap an experiment chip to see the evidence. Open the ledger sheet to see every run. Start it with `chat.py start`.

## Install options

```bash
npx -y github:8bitgfx/mnm install --agent codex   # or claude-code, antigravity, gemini, cursor, opencode, all
npx -y github:8bitgfx/mnm doctor                  # check your setup
```

## Docs

[Architecture](docs/ARCHITECTURE.md) · [Hosts](docs/HOSTS.md) · [Skill protocol](skills/mnm/SKILL.md) · [Council briefs](skills/mnm/references/council-briefs.md) · [Model routing](skills/mnm/references/model-routing.md)

MIT License. See [LICENSE](LICENSE).
