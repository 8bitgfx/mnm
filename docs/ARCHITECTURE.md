# How the repo is laid out

Two tools that share a name and a goal, and no code at run time. Each can be changed without reading the other.

| | Swarm | Research skill (deprecated, only on request) |
| :--- | :--- | :--- |
| Does | Plans, builds and checks a job with many AIs | Makes one agent's claims survive review |
| Runs in | T3 Code's workflow engine | Claude Code, Codex, Gemini CLI, Cursor, Antigravity, OpenCode |
| Written in | Node 22, TypeScript, React | Python 3.9+, standard library only |
| Lives in | `swarm/` | `skills/mnm/` |
| Tests | `swarm/test/`, `swarm/panel/panel.test.ts` | `tests/`, side by side with `python -m tests` |
| User guide | [SWARM.md](SWARM.md) | [SKILL.md](../skills/mnm/SKILL.md), [HOSTS.md](HOSTS.md) |

Shared: `bin/mnm.mjs` (the `mnm` command, hands `mnm swarm ...` to `swarm/cli.mjs`), `bin/setup.mjs` (`mnm` without arguments: the swarm as far as it fits this computer; the research skill only with `--research`), `bin/bump.mjs` (`npm run bump` raises the version everywhere), `bin/lint.mjs` (`npm run lint`), `.github/workflows/ci.yml` (the checks on GitHub; [CI-esta](https://github.com/gigaverse-app/ci-esta) leaves out what already passed with the same files), `brand/` (logo, colours), `docs/`, `hooks/` and `.claude-plugin/` (the skill as a Claude Code plugin).

## I want to change...

| | Go to |
| :--- | :--- |
| what a swarm agent is told | `swarm/mnm/briefs.mjs` |
| what the simple version of an outcome says | `explain` in `swarm/mnm/briefs.mjs`, its shape in `schemas.mjs`; `swarm/mnm/explain.mjs` runs it |
| what a run cost, and how that is counted | `swarm/mnm/spend.mjs` |
| the order of a run | `swarm/mnm-swarm.ts`, search for `=====` |
| how a model is picked | `swarm/mnm/router.mjs` (`WEIGHTS`: strength, speed and price by role; `SHARE`: quota left and spreading a run's work; `reason`: the one line `swarm models` prints); its data comes from `scores.mjs`, `benchmarks.mjs`, `providers.mjs` |
| whether a run can start, and what it says if not | `swarm/mnm/able.mjs` for the AIs, `startable` in `swarm/mnm/repo.mjs` for the folder |
| when a run waits, goes on or gives up | `swarm/mnm/persist.mjs` decides; `turnOf` and `pick` in `swarm/mnm-swarm.ts` act inside a run, `watch.mjs` from the server |
| what counts as a rule of the user's | `swarm/mnm/rules.mjs` |
| a swarm setting | `DEFAULTS` and `ALLOWED` in `swarm/mnm/config.mjs`, then `PARTS` in `swarm/panel/src/options.ts` |
| the checks work has to pass | `swarm/mnm/gates.mjs`; `DODGES` is refused, `EXCUSES` goes to the reviewers. Only a few checks run at once across all jobs on the computer: `slots.mjs` (normal priority: lower made them crawl 26 times slower on a busy PC) |
| what may be asked of the user | `mayAsk` in `swarm/mnm/userask.mjs`: only what the user alone can decide. `askUser` in `swarm/mnm-swarm.ts` asks it, with a `context` first |
| what may be sent to GitHub, and what a fix may touch | `check`, `checkDiff` and `HANDS_OFF` in `swarm/mnm/privacy.mjs` |
| a helper command for agents | `swarm/mnm/kit.mjs` |
| what the user's own agent is told about MnM | `swarm/SKILL.md`, and `swarm/BUILD.md` for builds; `teach` in `swarm/setup.mjs` installs both |
| the hook that points a chat at that skill once | `swarm/mnm/mention.mjs` decides, `swarm/mnm/hookup.mjs` puts it and `/mnm` into Claude Code and Codex |
| a downloaded tool or its version | `swarm/mnm/tools.mjs` |
| what the panel counts as progress | `swarm/panel/src/milestones.ts`; the proof behind a result is `record.ts` |
| the checks, failures and steps in Details | Checks grouped by kind with every round: `proofs.ts`, drawn by `Proof.tsx` with the SVG charts in `Charts.tsx`. What didn't work in plain words: `failures.ts`, drawn by `Trouble.tsx`. Test ids as words: `testnames.ts`. The line under a tapped step: `steps.ts`. Markdown from the AIs: `Md.tsx`. How many tests passed comes from `tally` in `swarm/mnm/gates.mjs`. To look at it: `SCENE=proof node swarm/panel/dev/mock-server.mjs` |
| the circle of AIs and how it moves | Who is there, who works for whom and who talks to whom: `swarm/panel/src/cast.ts`. Where they sit: `seats.ts`; everybody with a role sits evenly round one true circle, the Lead on top, each with their name under them and their team in one row under that (a "+n" when it doesn't fit). Who will come is the start's `team`, from `swarm/mnm/team.mjs`, seated dimmed until they work. The logos, names and the calm state marks (an arc that turns for working, a small red mark for failed, faded for waiting, nothing for done): `Stage.tsx`. The dial in the middle, one piece per step, with "4 of 12 steps done" and what goes on now: `Dial.tsx`. The list behind a "+7": `Crew.tsx`. To look at it with 40 AIs: `CROWD=40 node swarm/panel/dev/mock-server.mjs`. The movement: `mnm.css`, under "The swarm". Only real changes move, and the first drawing stands still |
| what goes on right now, under the stage | Who is at work on what, with how long they have been at it, and the last few things said or done: `swarm/panel/src/Happening.tsx`; the words and the short times ("12 s ago", "4 min") come from `feed.ts`. While it shows, the news card under it (`News` in `Cards.tsx`) leaves out the latest line |
| the panel's colours | One place, at the top of `swarm/panel/src/mnm.css`: one accent, and one colour each for working, done, failed and waiting, in light and dark. Each means the same everywhere |
| the team and the cost in Details | Who is in which group, and which count is whose: `swarm/panel/src/mates.ts`. The tiles: `Team.tsx`. The cost bar: `Spend.tsx` |
| the first-run screen | Three short screens on what MnM is, when to use it and how, then the setup. Steps and what is picked: `swarm/panel/src/tour.ts`. The screen: `FirstRun.tsx`, its pictures `Pictures.tsx`. What is still missing: `swarm/mnm/firstrun.mjs` |
| what the panel says | Settings: `swarm/panel/src/options.ts`. Why a run ended: `ended.ts`. Why one didn't start: `failed.ts`. The version: `uptodate.ts`. Reports on MnM: `reports.ts` |
| the swarm's panel | `swarm/panel/src/`. `PanelBody.tsx` is the whole screen. The top bar is the title and `More.tsx` (⋯), one menu for History, Details, Chat, Settings and Stop |
| what MnM is for, and what a change to it must not make worse | `docs/SWARM-PROBLEMS.md`: the problems swarms have, and the yardstick |
| which computer's MnM the panel shows | `swarm/panel/src/computer.ts`: the one of the job on screen; it learns the other computers from the chats the user opens, and T3 Code carries their port. With "This project" or "This chat" (`scope` in `store.ts`, the choices in `scope.ts`) it goes with the chat |
| what the panel does with an odd or older event | `swarm/panel/src/tidy.ts` mends it or leaves it out; `Guard.tsx` catches what can't be drawn |
| the library in the panel | `swarm/panel/src/Library.tsx`; groups, search, links and what each kind of entry is are `shelf.ts` |
| what agents are suggested to read, and when | `suggest` in `swarm/mnm/shelf.mjs`; where it shows: `hint` in `kit.mjs` |
| the job tabs and the history | Which jobs, from which computer, which are tabs, and the days: `swarm/panel/src/joblist.ts`. The tabs: `Jobs.tsx`. The history (in the ⋯ menu): `History.tsx`. A job's short name, and the status beside it: `name.ts`. Which jobs they show (everywhere, the chat's folder or the chat's own; a job knows its chat by `thread` in its start event): `scope.ts` |
| going on with a finished run ("wait, but...") | What the new run inherits and starts with: `swarm/mnm/carry.mjs`; `continue` in `swarm/cli.mjs`, `POST /api/runs/:id/continue` in `server.mjs`. The button: `swarm/panel/src/GoOn.tsx`. One tab and one place in the history for a chain: `firstOf`, `tabsOf` and `chains` in `joblist.ts` |
| how much of a hand-over or a message an agent reads | `NOTES_MOST`, `TOLD_MOST` and `cut` in `swarm/mnm/briefs.mjs`: whatever is cut says how many characters are missing |
| what happens when a job ends while the panel is open | Which endings count and what the notification says: `swarm/panel/src/finish.ts`. The chime, the notification and when to ask for it: `celebrate.ts`. The confetti: `Party.tsx`, its CSS under "The finish" in `mnm.css`. The switches are `finish` in the panel's own store, `store.ts` |
| how Settings is laid out | `swarm/panel/src/Settings.tsx` and `EveryRun.tsx`: most used open, the rest in folds. A new on/off setting is one `Toggle` line (`Choices.tsx`) |
| what a research reviewer checks | `skills/mnm/agents/<role>.md` |
| the rules for a field | `skills/mnm/domains/<field>/DOMAIN.md` |
| a research check | `skills/mnm/scripts/checks.py`, or `audit.py` for ML data |
| alarms during a long run | `skills/mnm/scripts/watchdog.py`, guide in `protocols/long-runs.md` |
| what blocks a claim | `skills/mnm/scripts/ledger.py`, `guard.py` |
| the research panel | `skills/mnm/scripts/panel/` (page), `chat_server.py` (server) |
| what the one setup command checks, asks and says | `bin/setup.mjs`; the steps left for the user are `stepsLeft` in `swarm/setup.mjs` |
| where the skill installs | `HOSTS` in `bin/mnm.mjs` |

## Swarm

```text
swarm/
├── cli.mjs           mnm swarm ...
├── setup.mjs         Everything an agent can install by itself, and the steps only the user can do
├── frontend.mjs      Finds T3 Code; makes the quick panel from the installed app; reads what the user switched on
├── doctor.mjs        Ready or not, which commit, and what to do about what is wrong
├── update.mjs        MnM updates itself: is there a newer commit, and how it gets in safely
├── improve.mjs       Agents improve MnM: proves a fix, and sends it or a suggestion to GitHub when the user allows that
├── server.mjs        Local server for the panel
├── mnm-swarm.ts      The workflow: eight stages, top to bottom
├── SKILL.md          What other agents are told about handing work to the swarm; setup installs it
├── BUILD.md          The same for a build, in full: hand over, follow, collect, judge. Installed next to SKILL.md
├── mnm/              Helpers, one job each
├── panel/src/        The panel (React)
├── panel/t3/         Puts the panel inside T3 Code
├── panel.html        Built from panel/src. Don't edit
└── test/             fake-t3.mjs plays T3, fake-swarm.mjs plays the AIs, fake-npm.mjs runs a project's scripts without npm's start-up. shard.mjs runs the tests in
                      pieces, side by side, below normal priority: a quarter of the cores at once, or MNM_TEST_JOBS (also for `python -m tests`). live.mjs joins
                      them to the real server, page and command line; browser.mjs clicks in the page. Test there what passes from one piece to another
```

| `swarm/mnm/` | |
| :--- | :--- |
| The run | `decide` (plan mode), `talk` (messages to the team), `follow` (looking at a run from outside), `carry` (going on with a finished run), `explain` (the outcome in plain words), `spend` (tokens, context and what they are worth, for each model), `briefs` (prompts), `roles` (each role's one job, and who did another's), `lean` (hands builders `ponytail.md`, the original), `contract` (the parts of it one job needs), `sketch` (a project in numbers, for the Dispatcher), `team` (who will take part, for the panel), `userask` (what may be put to the user), `schemas` (shape of answers), `plan` (job order, contract, the one job of a straight build), `repo` (branches, merges), `runs` (event log, and where a build's time went), `notes` (notebook), `entries` (what a run writes in it), `share` (notes in the project's own repo), `rules` (the user's standing rules, kept in the notebook), `persist` (why something stopped and what to do), `able` (is there an AI for every role), `launch` (starts a run in T3 Code), `wake` (tells the agent that started it that it ended), `watch` (sets paused runs going again), `versions` (several versions of the workflow side by side in T3 Code) |
| The library | `librarian` (a cheap model sums up long files and sorts notes, part of the workflow), `cards` (picks the files, checks and keeps the cards), `topics` (what is known, by subject), `research` (what the research skill found out, read only), `library` (finding, reading and suggesting, for agents and the panel), `shelf` (the word index and the ranking), `reading` (who was told or opened what), `thread` (what an agent wrote, opened and changed, from T3 Code's data) |
| Checking | `gates` (the project's checks), `hints` (what reviewers should look at), `mutate` (do the tests notice?), `measure` (beating a score) |
| Models | `router` (picks), `providers` (what is usable, quota), `local` (models on the user's own computer), `scores` and `benchmarks` (how good) |
| Improving MnM | `improve` (the list of problems and wishes), `evolve` (when MnM rethinks itself, and the numbers of its last runs), `privacy` (the gate before anything becomes public), `scrub` (keys and folders out of a text) |
| The user's agent | `mention` (the prompt hook: the first time a chat names MnM, load the skill), `hookup` (puts that hook and `/mnm` in, and takes them out) |
| For the agents | `kit` (the commands), `code` (search), `elsewhere` (the user's other projects, for the Scout), `cite` (papers), `docs` and `packages` (libraries), `web`, `squeeze` (short output), `tools` (downloads) |
| Basics | `config`, `firstrun` (what is still to set up), `files`, `words`, `scrub` (takes keys and folders out of text that leaves), `shell`, `t3` |

Good to know before you edit:

- **T3 replays the workflow from the top after every wait.** Anything that reads or changes the world goes in a `code(name, ...)` step with its own name. A step keeps its name within one installed version.
- **T3 starts a step again when it is cut off**, while the first one still runs. `once` in `runs.mjs` gives both the same result, so a check or a merge never happens twice.
- **A run keeps the version of the workflow it started with.** `versions.mjs` puts a new one next to the old, with the next number and a helper folder of its own, and takes the old away when no run needs it. Leave the number in `mnm-swarm.ts` alone; installing counts it up. Only `~/.mnm` is shared between versions, so what is written there must stay readable for both.
- **`swarm/mnm/` stays flat.** Install copies it file by file into a folder next to the workflow, and points the workflow at that.
- **Code decides, agents advise.** Merging, checking, scoring and "done" are never left to an AI.
- **The panel inside T3 Code comes twice.** The quick one is T3 Code's own frontend, copied on the user's computer, with `panel.html` added: seconds. The full one is built from T3 Code's source in the background: it also sees T3's threads and wakes the server. `~/.mnm/t3-panel.json` says which is there. Never put a ready-made frontend online: T3 Code's trademark policy doesn't allow copies with its name and logo.
- **T3 Code reloads its window when its frontend's `index.html` changes.** A reload, not a restart: its server, chats and drafts and MnM's jobs go on. So an update leaves the new panel in `~/.mnm/t3-next`, and the panel puts it in place at the user's first pause (`panel/src/autoshow.ts`, or the "Show it now" button), or when T3 Code closes or opens. `t3-shown.json` and T3's `renderer-history.ndjson` (a `dom-ready` after it) tell `doctor` whether the window really reloaded.
- **Three copies run on a computer:** the workflow in `~/.t3/workflows`, the server in `~/.mnm/app`, the panel inside T3 Code. `mnm swarm setup` updates all three, and nothing needs a restart of T3 Code: it reloads workflows when their folder changes, the server replaces itself, and the panel comes in as above. `update.mjs` runs that same setup by itself.

## Research skill

```text
skills/mnm/
├── SKILL.md          Where an agent starts: modes, team, how to work
├── agents/           One prompt per reviewer
├── protocols/        Loaded when a mode or stage starts
├── domains/          Per field: rulers, usual mistakes, checks, tools
├── references/       Config, model choice, documents that test a Referee
└── scripts/          Runs without AI
```

| `scripts/` | |
| :--- | :--- |
| Checks | `audit` (ML data), `checks` (proofs, speed, statistics, counterexamples) |
| A run that is going | `watchdog` (budget, crash, hang, spike, plateau; stages the user approves; side jobs) |
| Records | `ledger` (runs, champions, alarms), `memory` (what is known), `chain` (tamper-evident lines), `jsonl`, `sessions` |
| Reviews | `council` (runs the reviewers), `replies` (what a reply must contain), `packet` (what each role may see), `quoting` (text from others can't give orders) |
| Research | `research` (token budget, competing hypotheses, crucial experiments, what to do next) |
| Keeping to it | `guard` (host hooks), `mcp_server` (the one door for agents) |
| Panel | `chat_server`, `panelpage` and `panel/`, `chat` (command line), `asks` (questions) |
| Basics | `mnmconfig`, `vault` (API keys) |

In a project it writes `.mnm/`: memory, receipts and chat.

What holds it together:

1. **Free in how to think, strict in what is claimed.** The agent picks the method; gates only apply to claims.
2. **Use a field's own tools.** Lean, hyperfine and CrossHair do the work. MnM turns their output into a verdict.
3. **Reviewers don't inherit the Builder's story.** A packet separates checked facts from assumptions.
4. **Knowledge can be reopened.** Settled items say what would reopen them.
5. **A check is tested first.** It counts only after it catches a planted mistake and passes a clean case.

## One place for each fact

Link to it instead of writing it again.

| | |
| :--- | :--- |
| Version | `package.json`. Also in `.claude-plugin/plugin.json`, `mcp_server.py` and the README badge; a test compares them |
| Settings of the swarm | `swarm/mnm/config.mjs` |
| Config of the skill | `skills/mnm/references/setup.md` |
| Events and server routes | [SWARM-API.md](SWARM-API.md) |
| Colours, type, logo | `brand/BRAND.md` |
