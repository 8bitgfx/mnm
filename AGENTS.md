# MnM for agents

MnM ("Make No Mistake") is two tools. Pick by what the user wants.

| The user wants | Use |
| :--- | :--- |
| Something built: features, fixes, refactors | The **swarm** in T3 Code |
| Something proved, measured, researched or reviewed | The **research skill** |

## Install the swarm

Needs T3 Code 0.1.16+, git and Node 22+.

1. Run `npx -y github:8bitgfx/mnm swarm setup`. Use the background or a 15-minute timeout. In a checkout: `node bin/mnm.mjs swarm setup`.
2. If it stops, fix what it names and run it again. It is safe to repeat and skips what is done.
3. It ends with `MNM SWARM READY` and the steps only the user can do. Pass those on word for word. They are T3 Code's own trust switches: don't edit its settings files to skip them.

Run it again after a T3 Code update.

## Use the swarm

- Start a job: `npx -y github:8bitgfx/mnm swarm start "<goal>" --project <folder>`. The user can also type it in the panel. It spends the user's AI quota, so start one only when they ask.
- Limits for one run: `--models a,b`, `--without c`, `--off questions,debate,tests,checks,score,review,free`, `--size small|normal|large`.
- What earlier runs learned about a project: `npx -y github:8bitgfx/mnm swarm notes <folder>`.
- Questions for the user show up in the panel. Don't answer them yourself.
- Work lands on the branch `mnm/<run>/main`. Nothing is merged or pushed; that is the user's call.
- The panel starts MnM by itself when T3 Code opens. If it stays asleep: `npx -y github:8bitgfx/mnm swarm ui --background`, and `~/.mnm/server.log` says why it stopped.
- A helper tool is missing or broken: `npx -y github:8bitgfx/mnm swarm tools` downloads them again.
- Which models it would pick, and why: `npx -y github:8bitgfx/mnm swarm models`.
- Events, settings and the server's API: [docs/SWARM.md](docs/SWARM.md).

## Install and use the research skill

1. `npx -y github:8bitgfx/mnm install`, then `npx -y github:8bitgfx/mnm doctor`.
2. Ask the user which models may review, best first. Never choose for them. Save the answer as [setup.md](skills/mnm/references/setup.md) shows.
3. Follow [skills/mnm/SKILL.md](skills/mnm/SKILL.md).

## Changing this repo

- Keep all runtime scripts under `skills/mnm/scripts/` strictly **Python 3.9+ stdlib only** (zero third-party pip packages) and `bin/mnm.mjs` **Node 18+ built-ins only**.
- Keep `skills/mnm/SKILL.md` lean (<5.5 KB) and each `skills/mnm/agents/*.md` focused (<3.6 KB; the Questioner may use 4 KB, never trim his method to save space); use progressive disclosure (`agents/`, `protocols/`, `domains/`, `memory.py packet`) instead of monolithic prompts.
- Every bug fix in `audit.py`, `ledger.py`, `memory.py`, `chat.py`, or `chat_server.py` MUST ship with a regression test in `tests/test_mnm.py`.
- Run `python -m unittest discover -s tests -v` and `node bin/mnm.mjs doctor` before committing.
