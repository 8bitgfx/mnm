# MnM swarm

A council plans and reviews, managers split work, cheap workers write it, plain code checks it. It runs on T3 Code's workflow engine.

| Part | Where |
| :--- | :--- |
| Engine (council, managers, workers, gates) | `swarm/mnm-swarm.ts`, `swarm/mnm/` |
| Model picking (benchmarks, quota, cost, speed, own record) | `swarm/mnm/router.mjs`, `scores.mjs`, `providers.mjs` |
| Local server for the panel | `swarm/server.mjs` |
| The panel | `swarm/panel/` (source), `swarm/panel.html` (built, served by the server), `swarm/panel/t3/` (puts it inside T3 Code) |
| Logo, colours and rules for the look | `brand/BRAND.md` |

State lives in `~/.mnm` (`MNM_HOME` overrides it): `runs/<run>.jsonl` events, `swarm.json` settings, `projects/<project>/notes.jsonl` the project's notebook, `scoreboard.jsonl` jobs passed per model, `aa-models.json` and other benchmark caches.

## Use it

`npx -y github:8bitgfx/mnm swarm setup` does all of it, and agents can run it unattended. It installs the workflow, gets T3 Code at the version you have, builds the panel into it (in `~/.mnm/t3code`, or `--t3code <folder>`) and starts the local server. It ends with the clicks only a person can make: Labs > Workflows, and trusting the new frontend. Run it again after a T3 Code update; it skips what is done.

By hand:

1. `mnm swarm install`, then turn on Settings > Labs > Workflows in T3 Code.
2. `mnm swarm ui --background` starts the local server. The panel is also a page: http://127.0.0.1:47821.
3. To put the panel inside T3 Code, install the dependencies of a T3 Code checkout, run `npm install` in `swarm/panel`, then `node swarm/panel/t3/build.mjs <checkout>`. Choose View > Use Custom Frontend (tap Alt for the menu on Windows) and give it `<checkout>/apps/web/dist`.
4. Start a run from the panel, or with `mnm swarm start "<goal>" --project <folder>`.

After changing `swarm/panel/`, run `npm run build` there for the page and setup again for T3 Code.

Small jobs skip managers, the Scout and the debate. Finished work stays on its own branch, `mnm/<run>/main`; nothing is merged or pushed.

## Settings for one run

**Setup** beside the chat bar, or flags on the command line. What you leave alone follows your usual settings (`swarm.json`).

```
mnm swarm start "<goal>" --models claude-opus-5-5,*deepseek* --off questions,debate --size small
```

`--models` is the only list a run may use, for every role. `--without a,b` leaves models out. `--off` takes `questions`, `debate`, `tests` (hidden tests), `checks` (managers checking their part), `review` and `free` (free models).

To switch a model off for good, open Settings, tap its company and flip its switch (`off` in `swarm.json`).

## What "done" means

Plain code decides, not an agent's word.

- The project's checks must pass, and every check that was there before must still be there. A test that was already failing is excused; a test that only fails now is not.
- Hidden tests are written by another AI that never sees the code, and are put back as written before each check.
- Whoever found a problem decides whether it is gone, not whoever fixed it.
- If a planned check could not happen (a reviewer crashed, every hidden test was dropped, no test ran), the run says so in `unproven` and is not called checked.
- Code points reviewers at what it noticed: earlier tests that were edited, promises no hidden test covers, and lines that no test notices when they change.

Agents run with T3 Code's own permissions, so "read only" and "stay in your copy" are instructions, not a sandbox. Code refuses work from any folder but an agent's own copy, and tells you if your folder changed during a run.

## The Questioner

He works like Socrates: he asks, and never hands out a fix. He goes first, with a few questions for you that can change what gets built. Then he questions the Lead's plan, and the Lead has to answer each question or change the plan before anyone builds. You can read that exchange in the panel.

Don't feel like answering? Tap **Skip, use the best option**, or **Skip all**: the team goes with the answer it would have picked. Turn questions off for a whole job under Setup, or with `--off questions`. A download is never skipped into a yes.

## Tools the agents get

Setup downloads these into `~/.mnm/tools` at fixed versions, and tries each one. Nothing is installed globally.

| | For |
| :--- | :--- |
| ripgrep, ast-grep | Finding text, and finding or rewriting code by its shape |
| oxlint, ruff | Likely mistakes in projects that have no linter of their own |
| jscpd | Blocks this work copied, in any language |
| secretlint | Passwords and keys left in the code |

The rest is our own plain code in `swarm/mnm/`, for JavaScript, TypeScript, Python, Go, Rust and Lua/Luau. The ideas come from [dry-lint](https://github.com/gigaverse-app/dry-lint), [CI-esta](https://github.com/gigaverse-app/ci-esta), [pytest-selective](https://github.com/gigaverse-app/pytest-selective) and [context-mode](https://github.com/mksglu/context-mode).

- **No second version.** Each builder is told which existing functions fit its job. Afterwards, new functions that look like existing ones are shown to the reviewers.
- **No excuses.** If lint or types already failed before a run, only those old problems are excused. A new one still has to be fixed.
- **No check twice.** A check that passed on exactly the same files isn't run again. After a failure, the one that failed goes first.
- **No walls of text.** Agents see what failed and the end of the output. The full text is kept for a day.
- **The right tests first.** Finds the tests that reach a change, also through other files (JavaScript, TypeScript, Python). Every check still runs before work is accepted.

Try it: `node swarm/mnm/kit.mjs` in any project. `mnm swarm tools` downloads the tools again.

When the Scout finds a project that would really help, you get a question with its link. It is only downloaded if you say yes. That needs questions turned on, and small jobs have no Scout.

## Notebook

Each project has one. Code writes down your goal and answers, the Lead's rulings, failed attempts, dropped tests, false alarms and how each run ended. A builder may add one trap it hit, which stays marked as unchecked. Nobody gets the whole book: planners and builders get the few notes that fit their job. Those who judge the work only see what you said, so a builder can't talk them round.

`mnm swarm notes [<folder>]` prints it, `--forget <id>` removes a note.

## Events

One JSON object per line in `runs/<run>.jsonl`. Every event has `at` (ISO time) and `type`. Readers ignore types and fields they don't know. `plain` is a one-sentence, everyday-words version of the event, for plain mode.

| type | fields |
| :--- | :--- |
| `start` | `goal, project, branch, runId` (T3 workflow run id) |
| `phase` | `phase`: `questions`, `plan`, `build`, `join`, `test`, `review`, `done`. The `plan` phase adds `size` (`small`, `normal`, `large`) and `why` |
| `thinking` | `who, model`. Someone started work; their `said` follows |
| `said` | `who` (Questioner, Scout, Lead, Reviewer, Referee, Judge, Harsh test writer, "<part> manager"), `role` (`council` or `manager`), `model, ok, text` (string or object), `thread?` |
| `debate` | `from, to, stance` (`agree`, `dispute`, `refine`), `about, text` |
| `question` | `id, wait` (T3 ask name), `title, choices, state` (`open`, `answered`), `choice?` |
| `plan` | `summary, lanes: [{ id, title, goal, tasks?: [{ id, title, difficulty, needs }] }]` |
| `job` | `job` (unique), `lane` (a lane id or `council`), `label, model, difficulty, state` (`working`, `retrying`, `done`, `failed`), `text, seconds?, thread?, why?` (why this model) |
| `gate` | `name, ok, results: [{ name, ok }]` |
| `end` | `branch, ok, summary, size, checks, unfinished, droppedTests, openFindings, notes, unproven` |

## Local server

`mnm swarm ui` starts it on `http://127.0.0.1:47821`, this machine only. JSON in and out.

| Route | Does |
| :--- | :--- |
| `GET /api/health` | `{ ok, version, build }` |
| `POST /api/quit` | Stops the server, so that an update can start the new one |
| `GET /api/runs` | `[{ id, runId, goal, project, startedAt, endedAt, phase, ok }]`, newest first |
| `GET /api/runs/:id` | `{ id, events }` |
| `GET /api/stream` | Server-sent events: `data: { run, event }` for every new line in any run. Comment line every 15 s |
| `POST /api/runs` | `{ project, goal, options? }` starts a run. `options` has the shape of the settings and counts for this run only |
| `POST /api/runs/:id/cancel` | Cancels it |
| `POST /api/runs/:id/answer` | `{ wait, choice, reason? }` answers a question |
| `GET /api/models` | `{ providers: [{ id, name, enabled, quota: { left, resetsAt, label } \| null }], models: [{ id, name, provider, family, free, efforts, quota, benchmarks, record }], picks: { council, manager, easy, medium, hard } }`. Each pick list is the ranked shortlist: `[{ id, score, effort, why }]` |
| `GET /api/config`, `PUT /api/config` | Settings from `swarm.json` merged over the defaults; `PUT` takes a partial object and returns the merged result |

Only these origins may call it: `t3code://app`, `http://localhost:*`, `http://127.0.0.1:*`. Requests that change something must send the header `X-MnM: 1`. The `Host` header must be `127.0.0.1` or `localhost`.
