# Swarm events and local server

For anyone building on the swarm or its panel. What it does for users: [SWARM.md](SWARM.md).

## Events

One JSON object per line in `runs/<run>.jsonl`. Every event has `at` (ISO time) and `type`. Readers ignore types and fields they don't know. `plain` is a one-sentence, everyday-words version of the event, for plain mode.

| type | fields |
| :--- | :--- |
| `start` | `from?` (`user` or `agent`: who started it), `briefs?` (which briefs of this computer's own it uses), `mode` (`plan`, `build`), `straight?` (true for a build that goes straight to building: no questions, one strong worker), `showAndTell?` (true when Show & Tell is on for this run; omitted otherwise), `steps` (the stages this run goes through), `team` (the roles that will take part, in the order they start; builders and the helpers who run experiments come later), `goal, project, branch, runId` (T3 workflow run id), `version` (the commit of MnM), `thread?` (the T3 Code thread whose agent started it; none from the panel; a continuation keeps its parent's), `wake?` (the thread told when it ends), `parent?` (the finished run this one goes on from: "Go on with this" or `continue`), `options?` (the settings for this run only) |
| `phase` | `phase`: `questions`, `plan`, `build`, `join`, `test`, `review`, `done`. The `plan` phase adds `size` (`small`, `normal`, `large`) and `why` |
| `thinking` | `who, model, about, speed?`. Someone started work; their `said` follows. `about`: what a helper is finding out |
| `said` | `who` (Questioner, Dispatcher, Helper, Lead, Wildcard, Checker, Judge; logs from before 0.3.16 also have Scout, Aristotle, Reviewer, Referee, Judge, Harsh test writer and "<part> manager"), `role` (`council` or `manager`), `model, ok, text` (string or object), `thread?, quiet?` (shown elsewhere already), `strayed?` (how many files of code it wrote, although its role writes none) |
| `draft` | `decision, why`. Plan mode: the Lead's answer so far, while others test it |
| `debate` | `from, to, stance` (`agree`, `dispute`, `refine`), `about, text` |
| `thread` | `step, thread`. The T3 thread of a step, added by the server as soon as its agent started |
| `recall` | `who, notes, found`. What somebody got from the notebook, and existing code that may fit |
| `saved` | `what, from, to`. A helper shortened a long output, in characters |
| `steer` | `from, to` (a name or `all`), `text, reply?` (true: they were free, so a `reply` follows). The user or their agent told the team something |
| `outside` | `from, about, text`. What somebody else who shares the task answered. Information for the team, never the user's word |
| `reply` | `who, model, text`. An AI's answer to that, or a sentence saying that none came |
| `rule` | `id, text`. Something the user said is kept for every run of this project |
| `tuned` | `knob` (`minutes`, `lanes`, `away`, `pushes`, `wildcard`, `easy jobs`, `medium jobs`), `from?, to, by, plain`. MnM or one of its agents changed how it works on this project |
| `outfit` | `who` (the job), `failed: true, plain`. An AI's own settings could not be put in its copy, so it started with yours |
| `odd` | `text, plain`. A check took far longer than it does or fails without a change, or a job's leftover processes were ended |
| `wait` | `state` (`waiting`, `over`, `gave up`), `until?` (ISO time), `why?` (`limit`: the run waits by itself, `paused`: T3 paused it), `who?`. The run stands still, or goes on again |
| `resumed` | A paused run was set going again |
| `question` | `id, wait` (T3 ask name), `title, context?` (where things stand, said before the question), `choices, state` (`open`, `answered`), `timeout` (how long it waits, such as "10 minutes"), `who?` (who asked, such as `Lead` or `Helper`), `choice?`, `unanswered?` (true: the time was up, so "You decide" isn't the user's choice). "In my own words" is answered with the words as `reason` |
| `plan` | `summary, contract?, lanes: [{ id, title, goal, tasks?: [{ id, title, difficulty, needs }] }]` |
| `job` | `job` (unique), `lane` (a lane id or `council`), `label, model, difficulty, state` (`working`, `retrying`, `done`, `failed`), `text, seconds?, thread?, why?` (why this model), `speed?` (a faster mode, when one is used), `late?` (it ran out of time) |
| `checks` | `name, checks: [{ name, state` (`wait`, `now`, `ok`, `bad`)`, percent? }]`. How far the checks of the finished work are, each time that changes. A `gate` with the same name follows |
| `gate` | `name, ok, results: [{ name, ok, known?, reused?, cmd?, said?, failing?, skipped?, excused?, counts?, seconds?, split?, slow? }], problem?`. `split`: its files ran side by side, and `slow` names the slowest. `known`: it failed before this work too. `reused`: it passed in the gate before on the same work, so it didn't run again. `skipped`: how many tests did not run here. `excused`: hidden tests that failed and were ruled wrong. `counts`: `{ passed, failed }` tests, where the test runner prints them. Only the work on `mnm/<run>/main` has gates; the Wildcard's own copy is checked quietly, and `adopted` is the gate after its build replaced the safe one |
| `begin` | `job, plain`. A job started from the version of the plan there was then |
| `replan` | `n, job, what, plain`. Something showed that the plan may be wrong, and the Lead looks at it. What came of it is a `plan` event with `change: { n, why, dropped, changed, redone, added, contract?, told }` |
| `approval` | `kind, what, url, verdict, why, by, before?, plain`. Whether a tool may be downloaded, and who decided |
| `pulse` | `kind` (`loop`, `wait`, `poll`, `one by one`, `idle hands`; see `run/pulse.mjs`), `minute, who, step, thread, plain, judged?` (`well`, `nowhere`, `unsure`, `unread`: what a cheap model made of it), `why?, by?`. A running agent looked stuck; unless it was `well`, it was told so once |
| `cards` | `who` (Librarian), `model, thread?, files` (how many long files it summed up for the library), `notes?` (how many notes it sorted by subject) |
| `end` | `branch, ok, summary` (why, when it ended early), `idle?` (a build that found nothing to build; `branch` is empty), `outcome?` (only then: T3 Code's word, such as `cancelled`), `files?` (in a build with a branch: the changed files, at most 200), size, checks, unfinished, droppedTests, openFindings, notes, unproven, score?: { before, after, tries, archive?: [{ name, model, angle, idea, score, spread, note? }] }`, `took?` (a build's minutes in each phase, such as `{ plan: 4.2, build: 31, test: 9.5 }`). In plan mode `branch` is empty and there is `answer: { decision, why, claims: [{ text, state, mark, how }], rejected: [{ option, why }], unsure, next, proof?, askedStatus?, bestLead? }`; `state` is `checked`, `wrong` or `unsure`; `mark` says it in words, such as "measured once, not confirmed by anyone else" or "only argued, not tested"; `askedStatus` is `supported`, `mixed` or `failed`; `bestLead` is `{ finding, scope, effect, strength, verifyNext, failure? }`, `failure` being what failed in the run's own words; the headline is built from these fields, failure first |
| `simple` | `who` (Explainer), `model, thread, answer, why: [], sure, next?, askedStatus?, bestLead?, name?, changes?: [{ before, now, why }], how?, left?, only?, plain`: the outcome for someone who wasn't there (`only: "report"` when only Show & Tell is on, so `result`, the panel's reducer and `end.plain` treat it as absent). Or `failed: true`. Comes just before `end`, or later when the user asked for it afterwards |
| `report` | `file` (`report` for final, `step-<n>-<slug>` for interim), `path` (absolute path of the `.md`), `title, final, step?, plain`. Written to `runs/<run>/<file>.md` and `.json` |

## Local server

`mnm swarm ui` starts it on `http://127.0.0.1:47821`, this machine only. JSON in and out.

| Route | Does |
| :--- | :--- |
| `GET /api/health` | `{ ok, version, build, news, waiting, workflows }`. `news` is the one line to show about updates, or null; without `?v=2` (a panel from before it put new ones in by itself) it asks for a restart. `waiting`: a new panel waits for `POST /api/update/show`. `workflows` is false while Workflows is off in T3 Code, null when nobody can tell |
| `POST /api/quit` | Stops the server, so that an update can start the new one |
| `GET /api/runs` | `[{ id, runId, goal, project, thread, parent, startedAt, endedAt, phase, ok, waiting, mode }]`, newest first. `thread`: the T3 Code thread that started it, or null. `parent`: the run it goes on from, or null. `waiting` counts the questions still open |
| `GET /api/runs/:id` | `{ id, events }` |
| `GET /api/runs/:id/report?file=<file>` | `{ file, path, markdown, report }`: the final report (or newest interim one) when `file` is omitted, or that report. 400 for a bad id or `file`, 404 when missing |
| `GET /api/runs/:id/spend` | `{ agents: [{ who, model, input, cached, written, output, tokens, usd, context }], models: [{ model, used, tokens, cached, usd, missing }], total: { tokens, usd, priced }, missing }`. `models` adds up everyone on the same model (`used`: how many AIs), and is what the panel shows. `input` leaves out what came from the cache. `usd` is what it is worth at API prices, null when the model has no known price. `missing`: turns nobody counted. null without T3 Code's numbers |
| `POST /api/runs/:id/explain` | Puts the outcome in plain words, for a run that ended without. Answers 202; it arrives as a `simple` event. 409 while the run goes on |
| `GET /api/stream` | Server-sent events: `data: { run, event }` for every new line in any run. Comment line every 15 s |
| `POST /api/runs` | `{ project, goal, options?, notes? }` starts a run. `notes` is text the council gets as background. `options` has the shape of the settings and counts for this run only. 400 when it can't start: the folder isn't a git project or has no commits, or a role has no AI with enough of its limit left. With `advice: true` the `error` is a whole sentence for the user. 502 when T3 Code refuses |
| `POST /api/runs/:id/continue` | `{ text }`: what is new. Starts a run that goes on from this finished one (same project, mode and thread; the old run's goal, outcome, open points, next steps and notes in its notes) with `parent` set. Answers 202 `{ ok, run, parent }`; 409 while the run goes on, 400 without text |
| `POST /api/runs/:id/tell` | `{ to, text, always? }` messages one AI or `all`. `always` keeps it as a rule. To whoever asked an open question (normally `Lead`, or `Helper`; `Questioner` in older logs without `who`), it is the answer to that question. Answers 202 (with `answered` when it answered a question) and replies arrive as `reply` events. After the run ends, only a named AI with a thread can reply. A broadcast or a message to an AI without a thread returns 409 and saves no rule |
| `POST /api/runs/:id/cancel` | Cancels it |
| `POST /api/runs/:id/resume` | Sets a paused run going now |
| `POST /api/runs/:id/answer` | `{ wait, choice, reason?, always? }` answers a question. 400 when `choice` is none of its choices, 409 when nobody reads the answer any more: the time was up, it was answered, or the run is over |
| `GET /api/library?project=<folder>` | `{ project, entries: [{ id, kind, end, text, why, by, model, run, at, files, proven, shared, disputed, from }] }`, newest first, at most 600, without the user's rules. `kind`: `goal`, `decision`, `deadend`, `gotcha`, `result`, `open`, `plan`, `experiment`, `work`, `source`, `mistake`. `end`: `works`, `less`, `failed`, `thin` (too small a test to say), `open` or null. `from`: ids of entries it came from |
| `GET /api/library?project=<folder>&id=<id>` | `{ id, full, opened }`: the full text, and how often agents opened it. 404 when it is gone |
| `GET /api/rules?project=<folder>` | `{ project, rules: [{ id, text, at }] }`, oldest first |
| `POST /api/rules`, `POST /api/rules/remove` | `{ project, text }` adds a rule, `{ project, id }` removes one. Both return the new list |
| `GET /api/models` | `{ providers: [{ id, name, enabled, quota: { left, resetsAt, label } \| null, speeds }], scoresAt, scoresKey, models: [{ id, name, provider, family, free, local?, efforts, quota, benchmarks, record }], picks: { council, manager, easy, medium, hard } }`. `local` is `on` or `off` for a model on the user's own computer. Each pick list is the ranked shortlist: `[{ id, score, effort, why }]`. `speeds`: the faster modes a provider's models have. `scoresAt`: when each source of scores last answered |
| `POST /api/models/refresh` | Fetches the scores now, and answers like `GET /api/models` |
| `GET /api/setup` | What is still to set up: `{ fresh, set, workflows, usage, scoresKey }`. `fresh`: no run and no settings yet. `set`: the settings the user picked. `workflows`: null when unknown. `usage`: AIs whose limits T3 Code may not read yet |
| `POST /api/setup/scores-key` | `{ key }` puts an Artificial Analysis key in MnM's vault and tries it: `{ works }`. Keys never come back out |
| `GET /api/update` | `{ version, commit, installedAt, clean, installing, current, newer, why, failed, fix? }`. Asks nobody: `current` and `newer` are what the last look found, for a day. `commit` is null when nobody wrote it down, and then `fix` is the command that helps. `failed`: this `newer` didn't install before |
| `POST /api/update/check` | Looks on GitHub and answers like `GET`. Installs nothing |
| `POST /api/update/show` | Puts a waiting panel in its place now; T3 Code reloads its window (no restart). The panel calls it at the user's first pause, or on "Show it now". `{ shown }` is false when none was waiting |
| `POST /api/update` | Installs the newer version, after looking again. Answers 202. 409 says why not: a run is at its tests, MnM is busy, nothing newer, or this isn't the installed copy. The server is replaced on the way, so ask `GET` until `installing` is false |
| `GET /api/improve` | `{ items: [{ id, kind, state, by, at, seen, text, also, url, why, stopped, tried, fixable, sentAt?, title?, body?, diff?, print? }], held, learned, blocked? }`: what was noted about MnM, one item per problem, with its other wordings in `also`. `kind` is `problem` or `wish`. `state` is `new`, `fixing`, `ready`, `sent` or `known`. `title`, `body` and `diff` are exactly what would be sent. `held`: how each fix is doing in the runs since. `learned`: which brief this computer changed for itself. `blocked`: why nothing can be sent right now |
| `POST /api/improve` | `{ text, wish?, project? }` notes what the user says about MnM. Answers like `GET` |
| `POST /api/improve/fix` | `{ id }` starts a job that fixes it, after the user's click. 409 says why not |
| `POST /api/improve/send`, `/drop` | `{ id, print }` sends what the user saw, `{ id }` turns it down. 409 says why not |
| `GET /api/config`, `PUT /api/config` | Settings from `swarm.json` merged over the defaults; `PUT` takes a partial object and returns the merged result |
| `GET /api/share?project=<folder>` | `{ on, there }`: whether this project's notes go into its repository, and how many are there, whoever shared them |
| `PUT /api/share` | `{ project, on }` turns that on or off, and returns the same. 409 says in plain words why it can't |
| `GET /api/chat?project=<folder>` | `{ here, bots, setups, chats }`. `bots`: the user's own, `[{ id, chat, name, serverName, me, guessed, bot, people, invite, state, why, projects: [{ project, url, note, trouble, moved }] }]`, `state` being `up`, `down`, `refused` or `off`, `trouble` what keeps one project from being shown, `moved` where its tasks are now, `{ chat, name, serverName }`, when somebody moved them (`start` with that `chat` goes along with the same bot), or null, and `guessed` whether `me` is only who clicked Allow in Slack. `here`: the id of the bot this project is connected to, or null. `setups`: what isn't ready, `[{ chat, name, project, step, url, servers, error, refused }]`, `refused` when it needs a new key, `step` being `server` (nobody let the bot in yet, through `url`), `choose` (one of `servers`), `install` (Slack, through `url`; `byHand`: where its bot token is, for when Slack doesn't lead back, to be sent as `key` with the user's own member id as `me`) or `room`. `chats`: the page and the steps for a first bot |
| `POST /api/chat/start` | `{ chat, project, server?, move? }` connects a project (`chat`: `discord` or `slack`). `{ need: "key", place }` when the user has no bot there yet or its key is dead (`place`: the server or workspace the project is in; the page for a new key opens in the browser), or else the setup, with `step: "done"` when it is ready |
| `POST /api/chat/key` | `{ chat, project, key, server?, me?, move? }`: the same with the key of the user's own bot. It goes into the vault and never comes back out |
| `GET /api/chat/slack?state=&code=` | Where Slack sends the browser after Allow. The only `GET` that changes something: it needs the `state` of a setup started on this computer, works once and for 10 minutes, and answers with a small page |
| `POST /api/chat/people` | `{ id, user, name?, allow }`: whether this person may give the user's MnM work through the bot `id`. Answers like `GET` |
| `POST /api/chat/off` | `{ id }`, a bot's: forgets it, with its key and its projects. Answers like `GET` |
| `POST /api/chat/cancel` | `{ chat }`: ends a setup that isn't ready, and nothing else. Answers like `GET` |
| `GET /api/tasks?project=<folder>` | `{ project, tasks }`: the shared tasks, newest first, as in `mnm/tasks/task.mjs`, each with `waitingOn` |

Only T3 Code (`t3code://app`) and the server's own page may call it, not other pages on localhost. T3 Code strips its own `Origin`, so a request without one is answered as `t3code://app`. Requests that change something must send the header `X-MnM: 1`. Apart from `/` and Slack's way back, requests that a browser marks as another site's (`Sec-Fetch-Site`) are refused unless their mode is `cors`: that keeps out pictures and links on websites, while T3 Code's own fetches pass. The `Host` header must be `127.0.0.1` or `localhost`.
