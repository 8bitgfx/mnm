# How the repo is laid out

MnM is the swarm: a team of AIs that plans, builds and checks a job in T3 Code's workflow engine. Node 22, TypeScript and React; it lives in `swarm/`, its tests in `swarm/test/` and `swarm/panel/panel.test.ts`, and the user guide is [SWARM.md](SWARM.md).

Around it: `bin/mnm.mjs` (the `mnm` command, hands `mnm swarm ...` to `swarm/cli.mjs`; `uninstall` and every setup take away what the old research skill left: its copies, hooks and MCP server), `bin/setup.mjs` (`mnm` without arguments: the swarm as far as it fits this computer), `bin/bump.mjs` (`npm run bump` raises the version everywhere), `bin/lint.mjs` (`npm run lint`), `.github/workflows/ci.yml` (the checks on GitHub; [CI-esta](https://github.com/gigaverse-app/ci-esta) leaves out what already passed with the same files), `brand/` (logo, colours), `docs/`.

## I want to change...

| | Go to |
| :--- | :--- |
| what a swarm agent is told | `swarm/mnm/briefs.mjs` |
| what the simple version of an outcome says | `explain` in `swarm/mnm/briefs.mjs`, its shape in `schemas.mjs`; `swarm/mnm/explain.mjs` runs it |
| what a run cost, and how that is counted | `swarm/mnm/spend.mjs` |
| the order of a run | `swarm/mnm-swarm.ts`, search for `=====` |
| how a model is picked | `swarm/mnm/router.mjs` (`WEIGHTS`: strength, speed and price by role; `weighOf` and `weightsFor`: what one job needs; `SHARE`: quota left and spreading a run's work; `reason`: the one line `swarm models` prints); its data comes from `scores.mjs`, `benchmarks.mjs`, `providers.mjs` |
| the five best models for one job, as an agent or the user asks for them | `swarm/mnm/shortlist.mjs` (`kit models`, `swarm models --for`); what a job can hang on is `FOCUS` in `benchmarks.mjs` |
| faster modes and their limits | `speedCap` in `swarm/mnm/config.mjs`; what T3 Code offers: `speedsOf` in `providers.mjs`; in the panel: `Faster.tsx` |
| how often scores are fetched | `loadBenchmarks` (fetches) and `benchmarks` (reads the copy, for a pick) in `swarm/mnm/scores.mjs`; the button: `Scores.tsx` |
| whether a run can start, and what it says if not | `swarm/mnm/able.mjs` for the AIs, `startable` in `swarm/mnm/repo.mjs` for the folder |
| when a run waits, goes on or gives up | `swarm/mnm/persist.mjs` decides; `turnOf` and `pick` in `swarm/mnm-swarm.ts` act inside a run, `watch.mjs` from the server |
| what counts as a rule of the user's | `swarm/mnm/rules.mjs` |
| a swarm setting | `DEFAULTS` and `ALLOWED` in `swarm/mnm/config.mjs`, then `PARTS` in `swarm/panel/src/options.ts` |
| the checks work has to pass | `swarm/mnm/gates.mjs`; `DODGES` is refused, `EXCUSES` goes to the Checker. Only a few checks, installs and `kit run` commands run at once across all jobs on the computer, with CPU and memory kept free and a pause between starts: `slots.mjs` (normal priority: lower made them crawl 26 times slower on a busy PC). How many workers a test runner may start: `cap.mjs` |
| what may be asked of the user | `mayAsk` in `swarm/mnm/userask.mjs`: only what the user alone can decide. `askUser` in `swarm/mnm-swarm.ts` asks it, with a `context` first |
| what may be sent to GitHub, and what a fix may touch | `check`, `checkDiff` and `HANDS_OFF` in `swarm/mnm/privacy.mjs` |
| a helper command for agents | `swarm/mnm/kit.mjs` |
| what counts as slower than it should be, and who hears it | `limit`, `fold` and `question` in `swarm/mnm/observe.mjs`; when a Helper looks: `costly` there and `slowness` in `swarm/mnm-swarm.ts` |
| what `kit state` shows, and which processes MnM may end | `swarm/mnm/state.mjs`: `owned` says whose a process is, `NEVER` what is never touched |
| what the user's own agent is told about MnM | `swarm/SKILL.md`, and `swarm/BUILD.md` for builds; `teach` in `swarm/setup.mjs` installs both |
| the hook that points a chat at that skill once | `swarm/mnm/mention.mjs` decides, `swarm/mnm/hookup.mjs` puts it and `/mnm` into Claude Code and Codex |
| a downloaded tool or its version | `swarm/mnm/tools.mjs` |
| what the panel counts as progress | `swarm/panel/src/milestones.ts`; the proof behind a result is `record.ts` |
| the checks, failures and steps in Details | Checks grouped by kind with every round: `proofs.ts`, drawn by `Proof.tsx` with the SVG charts in `Charts.tsx`. What didn't work in plain words: `failures.ts`, drawn by `Trouble.tsx`. Test ids as words: `testnames.ts`. The line under a tapped step: `steps.ts`. Markdown from the AIs: `Md.tsx`. How many tests passed comes from `tally` in `swarm/mnm/gates.mjs`. To look at it: `SCENE=proof node swarm/panel/dev/mock-server.mjs` |
| what a Show & Tell report says | `swarm/mnm/report.mjs`; as Markdown: `reportmd.mjs`; its files: `showtell.mjs`. The Explainer's words in it: `explain` in `briefs.mjs`. When a run writes one: `phase`, `assemble` and the `end` events in `swarm/mnm-swarm.ts`, and the end of `decide.mjs` |
| the Show & Tell report in the panel | What it draws and how boxes get their rows: `swarm/panel/src/report.ts`. The button and the sheet: `Report.tsx` (import it with its ending: Windows takes `./Report` for `report.ts`). To look at it: `SCENE=proof node swarm/panel/dev/mock-server.mjs`, with `REPORT=late` for a final one that comes while you read |
| the circle of AIs and how it moves | Who is there, who works for whom and who talks to whom: `swarm/panel/src/cast.ts`. Where they sit: `seats.ts`; everybody with a role sits evenly round one true circle, the Lead on top, each with their name under them and their team in one row under that (a "+n" when it doesn't fit). Who will come is the start's `team`, from `swarm/mnm/team.mjs`, seated dimmed until they work. The logos, names and the calm state marks (an arc that turns for working, a small red mark for failed, faded for waiting, nothing for done): `Stage.tsx`. The dial in the middle, one piece per step, with "4 of 12 steps done" and what goes on now: `Dial.tsx`. The list behind a "+7": `Crew.tsx`. To look at it with 40 AIs: `CROWD=40 node swarm/panel/dev/mock-server.mjs`. The movement: `mnm.css`, under "The swarm". Only real changes move, and the first drawing stands still |
| what goes on right now, under the stage | Who is at work on what, four at most, one line each: `swarm/panel/src/Working.tsx`. The one card (question, checks or result): `News` in `Cards.tsx`; a waiting question comes above the stage |
| the panel's colours | One place, at the top of `swarm/panel/src/mnm.css`: one accent, and one colour each for working, done, failed and waiting, in light and dark. Each means the same everywhere |
| the team and the cost in Details | Who is in which group, and which count is whose: `swarm/panel/src/mates.ts`. The tiles: `Team.tsx`. The cost bar: `Spend.tsx` |
| the first-run screen | Three short screens on what MnM is, when to use it and how, then the setup. Steps and what is picked: `swarm/panel/src/tour.ts`. The screen: `FirstRun.tsx`, its pictures `Pictures.tsx`. What is still missing: `swarm/mnm/firstrun.mjs` |
| what the panel says | Settings: `swarm/panel/src/options.ts`. Why a run ended: `ended.ts`. Why one didn't start: `failed.ts`. The version: `uptodate.ts`. Reports on MnM: `reports.ts` |
| the swarm's panel | `swarm/panel/src/`. `PanelBody.tsx` is the whole screen. The top bar is the job's name, Chat and `More.tsx` (⋯), one menu for History, Details, Settings and Stop |
| what MnM is for, and what a change to it must not make worse | `docs/SWARM-PROBLEMS.md`: the problems swarms have, and the yardstick |
| which computer's MnM the panel shows | `swarm/panel/src/computer.ts`: the one of the job on screen; it learns the other computers from the chats the user opens, and T3 Code carries their port. With "This project" or "This chat" (`scope` in `store.ts`, the choices in `scope.ts`) it goes with the chat |
| what the panel does with an odd or older event | `swarm/panel/src/tidy.ts` mends it or leaves it out, and has the panel's one `bag`, `bags`, `str` and `trimmed`; `Guard.tsx` catches what can't be drawn |
| the library in the panel | `swarm/panel/src/Library.tsx`; groups, search, links and what each kind of entry is are `shelf.ts` |
| what agents are suggested to read, and when | `suggest` in `swarm/mnm/shelf.mjs`; the line they get: `lesson` in `library.mjs`; where it shows: `hint` in `kit.mjs`, `welcome` in `mnm-swarm.ts` |
| what an agent hears of earlier tries | `doneBefore` (`kit before`) and, for a test that other jobs broke, `tripped` in `swarm/mnm/library.mjs`. What code writes down of a try: `attempt`, `rejected` and `experiment` in `entries.mjs` |
| which entry of the library comes first | `swarm/mnm/reputation.mjs`; when two are the same lesson: `sameLesson`, and when one is out of date: `stale`, both in `notes.mjs` |
| which folder's notes belong together | `swarm/mnm/book.mjs` |
| the job tabs and the history | Which jobs, from which computer, which are tabs, and the days: `swarm/panel/src/joblist.ts`. The tabs: `Jobs.tsx`. The history (in the ⋯ menu): `History.tsx`. A job's short name, and the status beside it: `name.ts`. Which jobs they show (everywhere, the chat's folder or the chat's own; a job knows its chat by `thread` in its start event): `scope.ts` |
| going on with a finished run ("wait, but...") | What the new run inherits and starts with: `swarm/mnm/carry.mjs`; `continue` in `swarm/cli.mjs`, `POST /api/runs/:id/continue` in `server.mjs`. The button: `swarm/panel/src/GoOn.tsx`. One tab and one place in the history for a chain: `firstOf`, `tabsOf` and `chains` in `joblist.ts` |
| how much of a hand-over or a message an agent reads | `NOTES_MOST`, `TOLD_MOST` and `cut` in `swarm/mnm/briefs.mjs`: whatever is cut says how many characters are missing |
| what happens when a job ends while the panel is open | Which endings count and what the notification says: `swarm/panel/src/finish.ts`. The chime, the notification and when to ask for it: `celebrate.ts`. The confetti: `Party.tsx`, its CSS under "The finish" in `mnm.css`. The switches are `finish` in the panel's own store, `store.ts` |
| how Settings is laid out | `swarm/panel/src/Settings.tsx` and `EveryRun.tsx`: most used open, the rest in folds. A new on/off setting is one `Toggle` line (`Choices.tsx`) |
| what the one setup command checks, asks and says | `bin/setup.mjs`; the steps left for the user are `stepsLeft` in `swarm/setup.mjs` |
| what is taken away of the old research skill | `HOSTS` and `ENFORCE` in `bin/mnm.mjs` |

## Swarm

```text
swarm/
├── cli.mjs           mnm swarm ...
├── setup.mjs         Everything an agent can install by itself, and the steps only the user can do
├── frontend.mjs      Finds T3 Code; makes the quick panel from the installed app; reads what the user switched on
├── doctor.mjs        Ready or not, which commit, and what to do about what is wrong
├── update.mjs        MnM updates itself: is there a newer commit, and how it gets in safely
├── improve.mjs       The list of what is wrong with MnM: "Fix this" and "Send it", each with the user's click. Nothing by itself
├── server.mjs        Local server for the panel
├── mnm-swarm.ts      The workflow: eight stages, top to bottom
├── SKILL.md          What other agents are told about handing work to the swarm; setup installs it
├── BUILD.md          The same for a build, in full: hand over, follow, collect, judge. Installed next to SKILL.md
├── mnm/              Helpers, one job each
├── panel/src/        The panel (React)
├── panel/t3/         Puts the panel inside T3 Code, with the files it shares with the swarm (`shared.mjs`)
├── panel.html        Built from panel/src. Don't edit
└── test/             fake-t3.mjs plays T3, fake-swarm.mjs plays the AIs, fake-npm.mjs runs a project's scripts without npm's start-up. shard.mjs runs the tests in
                      pieces, side by side: half of the cores for all copies of this repo together, or MNM_TEST_JOBS. --near runs the tests that
                      name what changed, --changed all that reach it (reach.mjs) and aren't proven with exactly these files.
                      fast-git.mjs answers git and fast-spawn.mjs saves other processes, because starting one is slow on Windows;
                      what they aren't sure of goes to the real program, and MNM_TEST_GIT=real (GitHub's Ubuntu) switches both off.
                      Each piece removes its temporary projects and worktrees when it ends (helpers.mjs). live.mjs joins
                      them to the real server, page and command line; browser.mjs clicks in the page. Test there what passes from one piece to another
```

| `swarm/mnm/` | |
| :--- | :--- |
| The run | `decide` (plan mode), `pushes` (the questions that push, asked by code; `pushes.d.mts` types it for the panel), `talk` (messages to the team), `follow` (looking at a run from outside), `carry` (going on with a finished run), `outcome` (the failure-first headline built from its fields: what failed, the lead, how strong, the next check; `outcome.d.mts` types it, and the panel's `lead.ts` bundles this one copy), `explain` (the outcome in plain words), `report` (what a Show & Tell report says, from a run's log), `reportmd` (that report as Markdown with Mermaid), `reporthtml` (self-contained visual HTML report with inline SVG charts and agent-by-agent timeline), `showtell` (writes and reads the files of a report), `spend` (tokens, context and what they are worth, for each model), `bench` (`swarm bench`: what the user's own run logs say worked, what was wasted and what to change), `evidence` (worktree/proof fingerprinting and revision-bound verdict recall), `schedule` (global worker concurrency cap and critical-path ordering across lanes), `unfinished` (out of time or a dead end, and which repairs can go side by side), `thrash` (early failure, oscillation, and worsening-streak detection for repair loops), `patterns` (cross-disciplinary Reasoning Pattern Analyzer catalog, diverse retriever, and evidence gate for the Questioner), `briefs` (prompts), `roles` (each role's one job, and who did another's), `lean` (hands builders `ponytail.md`, the original), `contract` (the parts of it one job needs), `wildcard` (`wildcard.mjs` and its prompt `wildcard.md`: a bold alternative to the safe plan, and the plain code that says which build won), `sketch` (a project in numbers, for the Dispatcher), `team` (who will take part, for the panel), `userask` (what may be put to the user), `schemas` (shape of answers), `plan` (job order, contract, the one job of a straight build), `repo` (branches, merges), `runs` (event log, and where a build's time went), `notes` (notebook: writing, one entry for the same lesson, who may see it, what fits a brief), `book` (where a repository's one book lies, whatever the checkout, and adding old ones to it), `entries` (what a run writes in it), `share` (notes in the project's own repo), `rules` (the user's standing rules, kept in the notebook), `persist` (why something stopped and what to do), `able` (is there an AI for every role), `launch` (starts a run in T3 Code), `wake` (tells the agent that started it that it ended, unless `wait` or `result` showed it already), `steer` (puts that message into the thread mid-turn, as T3 Code's own Send does), `watch` (sets paused runs going again), `service` (keeps the local panel server detached across terminals and installs user-level login autostart), `logged` (runs a background job with its output in a log that stays writable), `versions` (several versions of the workflow side by side in T3 Code) |
| The library | `librarian` (a cheap model sums up long files and sorts notes, part of the workflow), `cards` (picks the files, checks and keeps the cards), `topics` (what is known, by subject), `research` (what an older MnM wrote in a project's `.mnm/memory.jsonl`, read only), `library` (finding, reading, suggesting and "was this done before", for agents and the panel), `shelf` (the word index: what fits), `reputation` (which of those comes first, by its record), `reading` (who was told or opened what), `thread` (what an agent wrote, opened and changed, from T3 Code's data) |
| One claim | `check` (`mnm swarm check`: two cheap looks, a strong model when they don't settle it), `material` (the files it looks at, as text and as a copy, never a secret), `sandbox` (runs a script an AI wrote where it can't do harm), `direct` (asks a model through its own program, without T3 Code), `underway` (ends and tidies all that at Ctrl-C) |
| Checking | `gates` (the project's checks), `venv` (a project's own Python, also in a copy), `narrow` (runs only the test files that reach a change, or that just failed), `hidden` (does a command run every hidden test, and how the project's own run leaves them out), `logic` (does the conclusion follow: contradictions by code, and Aristotle's gaps), `sherlock` (what keeps repairs from working: code runs earlier states, a Helper follows the evidence), `specialists` (whose eyes a try needs, by its files, words and last failure), `around` (what a job needs to know about this computer and its tools), `fit` (what a run leaves out or starts stronger, by who started it and what earlier runs showed), `presence` (is somebody at the computer: how much of it checks may take), `hardware` (what this computer has, for the workers), `tune` (what MnM changes about itself for one project: minutes per worker, test files side by side), `observe` (what every command should take, learned from its runs, and the one question when it departs from that), `state` (`kit state`: what runs, whose it is, what is odd; ends what a finished job left running), `split` (runs the files of a pytest suite side by side), `slots` (whose turn it is, across all jobs, and how long the line is), `halt` (ends the commands of a run that was stopped), `cap` (how many workers a check's test runner may start), `hints` (what the Checker should look at), `promised` (does a hidden test quote a promise?), `mutate` (do the tests notice?), `climb` (beating a score, part of the workflow: who tries what, who wins, and whether another attempt is worth it), `measure` (one answer's score, in stages, and the held-out cases), `static` (does an attempt's code even parse), `earlystop` (when it is clear enough to stop measuring), `knobs` (tunes the numbers in `params.tune.json` without an AI), `frontier` (which version the next attempt starts from), `paradigm` (when new ideas are due, and what attempts brought lately) |
| Models | `router` (picks), `shortlist` (the best five for whoever asks), `providers` (what is usable, quota), `local` (models on the user's own computer), `scores` and `benchmarks` (how good) |
| Improving MnM | `improve` (the list of problems and wishes, and which of them are the same), `privacy` (the gate before anything becomes public), `scrub` (keys and folders out of a text) |
| The user's agent | `extras` (installs Workmaxxing and the fastsh MCP next to MnM), `workmaxxing` (its rules, for every agent of a run), `mention` (the prompt hook: the first time a chat names MnM, load the skill), `hookup` (puts that hook and `/mnm` in, and takes them out) |
| For the agents | `kit` (the commands), `code` (search), `elsewhere` (the user's other projects, for whoever looks things up), `cite` (papers), `docs` and `packages` (libraries), `web`, `squeeze` (short output), `tools` (downloads) |
| Basics | `config`, `context` (discovers MCPs/plugins/skills, tracks real swarm usage), `outfit` (what an AI starts with: its own system prompt and tools, nothing of the user's setup), `bare` (the same for Codex, Antigravity and OpenCode), `hire` (starts an AI in a copy that holds its outfit), `rest` (shuts its program down when it is done), `vault.py` (API keys, kept safe by the operating system; Python 3.9+ standard library, the only Python in MnM), `firstrun` (what is still to set up), `files`, `words`, `scrub` (takes keys and folders out of text that leaves), `shell`, `t3` |

Good to know before you edit:

- **T3 replays the workflow from the top after every wait.** Anything that reads or changes the world goes in a `code(name, ...)` step with its own name. A step keeps its name within one installed version.
- **T3 starts a step again when it is cut off**, while the first one still runs. `once` in `runs.mjs` gives both the same result, so a check or a merge never happens twice.
- **T3 can't cut off our own code when a run is stopped**, and waits for it before the run may say it ended. So `sh` and `inTurn` look in T3's data whether their run is over, and end (`halt.mjs`). Long work in a step goes through them.
- **A run keeps the version of the workflow it started with.** `versions.mjs` puts a new one next to the old, with the next number and a helper folder of its own, and takes the old away when no run needs it. Leave the number in `mnm-swarm.ts` alone; installing counts it up. Only `~/.mnm` is shared between versions, so what is written there must stay readable for both.
- **`swarm/mnm/` stays flat.** Install copies it file by file into a folder next to the workflow, and points the workflow at that.
- **Code decides, agents advise.** Merging, checking, scoring and "done" are never left to an AI.
- **The panel inside T3 Code comes twice.** The quick one is T3 Code's own frontend, copied on the user's computer, with `panel.html` added: seconds. The full one is built from T3 Code's source in the background: it also sees T3's threads and wakes the server. `~/.mnm/t3-panel.json` says which is there. Never put a ready-made frontend online: T3 Code's trademark policy doesn't allow copies with its name and logo.
- **T3 Code reloads its window when its frontend's `index.html` changes.** A reload, not a restart: its server, chats and drafts and MnM's jobs go on. So an update leaves the new panel in `~/.mnm/t3-next`, and the panel puts it in place at the user's first pause (`panel/src/autoshow.ts`, or the "Show it now" button), or when T3 Code closes or opens. `t3-shown.json` and T3's `renderer-history.ndjson` (a `dom-ready` after it) tell `doctor` whether the window really reloaded.
- **Three copies run on a computer:** the workflow in `~/.t3/workflows`, the server in `~/.mnm/app`, the panel inside T3 Code. `mnm swarm setup` updates all three, and nothing needs a restart of T3 Code: it reloads workflows when their folder changes, the server replaces itself, and the panel comes in as above. `update.mjs` runs that same setup by itself. While a run's own code is at work (`atWork`, such as its tests), an update puts in the app, server and panel at once and only writes down that the workflow is owed (`~/.mnm/workflow-next.json`); the server's `land` puts it in from `~/.mnm/app` once nothing is at work, looking every minute. Meanwhile new runs start on the old workflow with its own helpers, and keep it after (`versions.mjs`).

## One place for each fact

Link to it instead of writing it again.

| | |
| :--- | :--- |
| Version | `package.json`. Also the README badge; a test compares them |
| Settings of the swarm | `swarm/mnm/config.mjs` |
| Events and server routes | [SWARM-API.md](SWARM-API.md) |
| Colours, type, logo | `brand/BRAND.md` |
