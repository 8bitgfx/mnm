# MnM

**Make No Mistake.** A second opinion for your coding agent's ML experiments.

[![CI](https://github.com/8bitgfx/mnm/actions/workflows/ci.yml/badge.svg)](https://github.com/8bitgfx/mnm/actions/workflows/ci.yml) ![v2.2.0](https://img.shields.io/badge/version-2.2.0-111216) [![MIT](https://img.shields.io/badge/licence-MIT-1f6fe5)](LICENSE)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/readme/panel-dark.png">
  <img alt="The MnM chat panel. The team's messages on the left, the best result and every run on the right." src="docs/readme/panel-light.png" width="860">
</picture>

You ask your agent to improve the model. An hour later it tells you validation loss dropped 9%. Great, except the scaler was fitted before the split, so the validation rows leaked into training, and most of that 9% isn't real. You find out a week later.

MnM is a skill you install into your agent. It doesn't make the agent better at ML. It makes it much harder for the agent to fool you, or itself.

## What it adds

- **Checks that don't need a model.** `audit.py` looks for rows duplicated across splits, users on both sides of a split, features that are really the target, and random folds on time-ordered data. Every check leaves a receipt.
- **A ledger that won't take a result on trust.** Every run gets logged. A run with one seed, no audit, or a big train/val gap can't become "best".
- **Reviewers from another model family.** If your agent runs on Claude, the code review comes from GPT or Gemini, as long as you have one of them. Two models from different families are less likely to share the same blind spot.
- **A chat panel** where you can watch all of it and step in: `@reviewer is that fold logic right?`

Works with Claude Code, Codex, Gemini CLI, Cursor, Antigravity and OpenCode. Needs Python 3.9+ and Node 18+.

## Try it

```bash
npx -y github:8bitgfx/mnm install
npx -y github:8bitgfx/mnm setup
```

`setup` asks five things:

1. Which agents you use.
2. Where the chat panel should open.
3. Your best models, best first (say `claude-opus-5-5, Neon 4`).
4. Any cheaper models it may use for searching, or `none`.
5. Whether reviews should come from a different model family.

The answers are saved in `~/.mnm/config.json`. Run `setup` again any time to change them.

Then open your project and tell your agent:

> Use the mnm skill. Audit my data and plan the first experiment.

## What a session looks like

1. **Audit first.** Before anything trains, the data gets checked. If `user_id` shows up in both train and val, you hear about it now, not after ten runs.
2. **Look around.** The Scout checks whether a paper, a library or a known baseline already solves your problem.
3. **Build.** Your agent (the Builder) runs experiments and logs every one.
4. **Push back.** When a run looks like a win, the Reviewer reads the code and the math and cites `file:line`. The Questioner asks what the number actually proves, and never suggests fixes.
5. **Watch every run.** The Watchdog flags overfitting, calibration-only gains and missing audits. It's plain `ledger.py`: no model, no tokens.

A run only gets marked best if it gets through all five.

## Questions

**Is it expensive?** The checks and the ledger are plain Python and cost nothing. Reviews do use model calls, but only at checkpoints, not on every step, and you pick the models.

**Which models does it use?** The ones you listed in setup, best first. With no list, it uses the newest frontier model your agent has. It never quietly falls back to a smaller one. More in [model routing](skills/mnm/references/model-routing.md).

**Does my data go anywhere?** MnM sends nothing anywhere. The chat panel is a page served from your own machine; it only fetches fonts and the math renderer from a CDN. Your agent's model calls are the same as they would be without MnM.

**Can I use the scripts on their own?** Yes:

```bash
python skills/mnm/scripts/audit.py leak-scan --csv data.csv --target y
python skills/mnm/scripts/ledger.py init --file experiments.tsv --metric val_logloss --goal min
python skills/mnm/scripts/chat.py start --dir .mnm --ledger experiments.tsv
```

Each one has `--help`.

## For AI agents installing MnM

Run exactly these two commands. Put in the user's models if they named any; otherwise leave out `--frontier` and `--cheap`.

```bash
npx -y github:8bitgfx/mnm install
npx -y github:8bitgfx/mnm setup --yes --frontier "<models, best first>" --cheap none
```

Then quote the `MNM INSTALLED` and `MNM SETUP OK` lines back to the user.

## More

[The protocol the agent follows](skills/mnm/SKILL.md) · [How the repo is laid out](docs/ARCHITECTURE.md) · [Hosts, doctor and uninstall](docs/HOSTS.md)

Made by [8bitgfx](https://github.com/8bitgfx) and [aviadr1](https://github.com/aviadr1). MIT licence.
