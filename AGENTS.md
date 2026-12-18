# MnM for agents

MnM ("Make No Mistake") is two tools. Pick by what the user wants.

| The user wants | Use |
| :--- | :--- |
| A decision or an answer, tested by another AI | The **swarm**, plan mode |
| Something big built, mostly from scratch | The **swarm**, build mode |
| Research done by you, step by step: proofs, benchmarks, reviews | The **research skill** (deprecated; only on request) |

## Install

1. Run `npx -y github:8bitgfx/mnm`. In a checkout: `node bin/mnm.mjs`. It takes about a minute, asks you nothing, sets up the swarm as far as it fits this computer, and is safe to repeat. The research skill is deprecated and only comes with `--research`; an install that is there is left as it is.
2. Under "Still missing" it gives one command or page for each program. Install one only when the user says yes, then run it again.
3. Pass on word for word what it says only the user can do. Those are T3 Code's own trust switches: don't edit its settings files to skip them. `npx -y github:8bitgfx/mnm swarm steps --wait` (in the background) ends when they are done.

Ready or not, and which commit: `npx -y github:8bitgfx/mnm swarm doctor`. Both tools: `npx -y github:8bitgfx/mnm doctor`.
The full panel is built in the background for about 10 minutes; the quick one works meanwhile. Only the swarm: `swarm setup`.

## Use the swarm

- Ask: `npx -y github:8bitgfx/mnm swarm ask "<question>" --project <folder>`. Build: `swarm build "<goal>"`. Add `--notes <file>` with what you know; the team can't see your chat. In a T3 Code thread add `--wake`: the outcome then comes to that thread. Questions for the user are asked in the MnM panel. It spends the user's AI quota, so start one only when they ask.
- While it runs: `swarm wait <run>` (in the background), `status`, `tell <run> [--to <name>] "<message>"`, `stop`. Setup installs the `mnm-swarm` skill, which explains this in full: [SKILL.md](swarm/SKILL.md).
- Limits for one run: `--models a,b`, `--without c`, `--off questions,debate,wildcard,tests,checks,score,review,free`, `--size small|normal|large`.
- What earlier runs learned about a project: `npx -y github:8bitgfx/mnm swarm notes <folder>`.
- The user's standing rules for a project: `npx -y github:8bitgfx/mnm swarm rules <folder>`. Only the user changes them.
- Questions for the user are asked in the MnM panel. If the user answers one in your chat instead, pass on their own words with `answer <run> "<what they said>"`. Never answer it yourself.
- A build lands on the branch `mnm/<run>/main`. Nothing is merged or pushed; that is the user's call.
- The panel starts MnM by itself when T3 Code opens. If it stays asleep: `npx -y github:8bitgfx/mnm swarm ui --background`, and `~/.mnm/server.log` says why it stopped.
- A helper tool is missing or broken: `npx -y github:8bitgfx/mnm swarm tools` downloads them again.
- Which models it would pick, and why: `npx -y github:8bitgfx/mnm swarm models`.
- How it works and every option: [docs/SWARM.md](docs/SWARM.md). Events and the server: [docs/SWARM-API.md](docs/SWARM-API.md).

## Use the research skill (deprecated)

Only when the user asks for it by name. Install: `npx -y github:8bitgfx/mnm --research`, or only the skill with `install`.

1. At first use, ask the user which models may review, best first. Never choose for them. Save the answer as [setup.md](skills/mnm/references/setup.md) shows.
2. Follow [skills/mnm/SKILL.md](skills/mnm/SKILL.md).


## Changing this repo

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) says where everything is. Look there first, and update it when you add or move a file.

| After changing | Run |
| :--- | :--- |
| anything | `npm run lint`: a few seconds. Then the tests of what you changed, or `npm test` in the root for both suites |
| only the skill | `npm run test:skill`, or one file: `python -m tests test_ledger` |
| only the swarm | `npm run test:swarm` (first time: `npm ci` in `swarm/`) |
| `swarm/panel/` | `npm run build:panel`, and commit `swarm/panel.html` (first time: `npm ci --ignore-scripts` in `swarm/panel/`) |

- Nothing to install at run time: `skills/mnm/scripts/` is **Python 3.9+ standard library only**, `bin/mnm.mjs` **Node 18+ built-ins only**, `swarm/` outside the panel **Node 22+ built-ins only**.
- "You're smarter than the system I've built. Don't preserve it out of politeness." If a rule, a step or a role makes the work worse, slower or dearer, change it and show with a test or numbers that it is better. Only the Questioner's method stays.
- One job per file, with a line on top saying what it is for. Look for an existing helper before writing one (`node swarm/mnm/kit.mjs find <words>`).
- A bug fix comes with a test that fails without it. A prompt change doesn't need a real AI run; tests use stand-ins.
- Prompts are short on purpose: `SKILL.md` under 5.5 KB, each `agents/*.md` under 3.6 KB (the Questioner 4 KB). Put detail in `protocols/` or `domains/`.
- The Questioner works like Socrates. Never trim or soften his method to save space.
- `node bin/mnm.mjs doctor` before committing.
- GitHub skips tests that passed in the last 24 hours with the same files. A test that starts to read a file from another folder needs that folder in `input-paths` in `.github/workflows/ci.yml`.
- MnM is a beta, so the version goes up slowly: `npm run bump` (0.3.5 -> 0.3.6) only with something new that people notice, never for a fix. `minor` and `major` are the owner's call. Settings also shows the commit, so every install can be told apart.
