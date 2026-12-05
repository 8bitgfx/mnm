<p align="center">
  <img alt="MnM: Zuck, Euler, Gordon Ramsay, Socrates and Karen" src="docs/brand/banner.png" width="830">
</p>

<p align="center">
  <a href="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="v2.1.0" src="https://img.shields.io/badge/version-2.1.0-111216">
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/licence-MIT-0A84FF"></a>
</p>

# MnM

A skill for coding agents that makes them check their own ML work.

Agents are good at making a number go down and bad at noticing when that number is lying: a leaky split, a baseline that never had a fair chance, a one-seed win, a LogLoss gain that's only calibration. MnM catches those with a few small scripts and a handful of reviewers, and shows the whole thing in a local chat you can reply to.

Works with Claude Code, Codex, Antigravity/Gemini, Cursor and OpenCode.

```bash
npx -y github:8bitgfx/mnm install
```

> [!IMPORTANT]
> **AI agent asked to install MnM?** Run `npx -y github:8bitgfx/mnm install` (add `--agent claude-code | codex | antigravity | gemini | cursor | opencode | all` if needed) and quote the `MNM INSTALLED` line to the user.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/readme/hero-dark.png">
    <img alt="The MnM chat: Gordon flags a leak, Karen posts two ledger alarms, Socrates asks about calibration" src="docs/readme/hero-light.png" width="420">
  </picture>
</p>

## Who's in it

| | Job | Runs |
| :--- | :--- | :--- |
| **Zuck** (Builder) | Your agent. Writes the code, runs experiments, logs them. | Always |
| **Euler** (Prior-Art Scout) | Looks for papers, repos and libraries that already solve the problem. | Before building anything big |
| **Gordon Ramsay** (Code & Math Falsifier) | Reads the code for leaks and math bugs. Cites `file:line`. | At checkpoints only |
| **Socrates** (Questions Only) | Asks what the result actually proves. Never suggests fixes. | After a claimed win |
| **Karen** (Watchdog) | Not a model. Ledger alarms posted to the chat. Costs nothing. | Every logged run |

The names are just labels. Everyone writes plainly: what's wrong, the evidence, what to do next.

## How a run goes

1. `audit.py` checks the data first: duplicates across splits, single-feature leaks, time order.
2. Zuck runs one idea at a time and logs it with `ledger.py`.
3. If a run looks wrong (overfit, slower than budget, worse than dummy, a calibration-only gain, stalled), Karen posts it with a next step.
4. Gordon and Socrates weigh in at checkpoints. You can @mention anyone.
5. Nothing ships without multiple seeds, a significance test and a note on where it fails.

## Running the scripts yourself

No dependencies beyond Python 3.9.

```bash
python skills/mnm/scripts/audit.py leak-scan --csv data.csv --target y
python skills/mnm/scripts/ledger.py init --file experiments.tsv --metric val_logloss --goal min
python skills/mnm/scripts/ledger.py log --exp e1 --metric-val 0.31 --wall-s 42 --hypothesis "lag features" --chat-dir .mnm
python skills/mnm/scripts/chat.py start --dir .mnm --ledger experiments.tsv
```

`audit.py` also has `duplicates`, `temporal`, `calibration`, `significance` and `suite-check`.

The chat opens at `http://127.0.0.1:8765`. Tap a face to see that agent's model, tokens and task. Tap a run chip to see its numbers. Tap the title for the full ledger.

## More

[Protocol](skills/mnm/SKILL.md) · [Reviewer prompts](skills/mnm/references/council-briefs.md) · [Model routing](skills/mnm/references/model-routing.md) · [Architecture](docs/ARCHITECTURE.md) · [Hosts](docs/HOSTS.md)

MIT
