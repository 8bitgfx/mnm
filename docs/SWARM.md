# MnM swarm

A council plans, workers write it, a Checker who built none of it looks for what is wrong, a Judge rules on what fails, and plain code decides whether it passes. It runs on T3 Code's workflow engine.

Working on the code? Start at [ARCHITECTURE.md](ARCHITECTURE.md). Events and the local server: [SWARM-API.md](SWARM-API.md).

State lives in `~/.mnm` (`MNM_HOME` overrides it): `runs/<run>.jsonl` events, `runs/<run>/report.md` and `report.json` (Show & Tell reports, plus `step-<n>-<slug>.md` for long steps), `swarm.json` settings, `projects/<project>/notes.jsonl` the project's notebook, `notes/` long `--notes` on their way to a run, `scoreboard.jsonl` jobs passed per model, `aa-models.json` and other benchmark caches.

## Use it

`mnm` on this page is short for `npx -y github:8bitgfx/mnm`. Setup puts no such command on your computer.

`npx -y github:8bitgfx/mnm` sets up everything; `mnm swarm setup` only this part. Agents can run both unattended, and both skip what is done. In about a minute it installs the workflow, puts the panel into a copy of your T3 Code's own frontend (in `~/.mnm/t3code`, or `--t3code <folder>`) and starts the local server. Then it names the one thing only a person can click, the new frontend, and notices when that is done. The panel asks the rest, such as Labs > Workflows.

That quick panel lacks three things: what an AI is doing right now when you point at it, T3 Code's current project, and starting MnM by itself. The full panel has them. It is built from T3 Code's source in the background in about 10 minutes, and T3 Code's window refreshes once when it is there. `--wait` builds it right away instead. When T3 Code updates itself, MnM's server sees it within a minute: a quick panel for the new version comes at once and the full one follows by itself. Where Windows' Smart App Control blocks T3's new build tool, MnM builds with the same bundler from its own package, which Windows judges by itself.

`mnm swarm doctor` says whether MnM is ready, which commit is installed, and what to do about anything that is wrong. `mnm swarm steps` repeats what is left for you.

By hand:

1. `mnm swarm install`, then turn on Settings > Labs > Workflows in T3 Code.
2. `mnm swarm ui --background` starts the local server. Inside T3 Code the panel does that by itself, and `~/.mnm/server.log` says why it stopped. The panel is also a page: http://127.0.0.1:47821.
3. To put the panel inside T3 Code, install the dependencies of a T3 Code checkout, run `npm install` in `swarm/panel`, then `node swarm/panel/t3/build.mjs <checkout>`. Choose View > Use Custom Frontend (tap Alt for the menu on Windows) and give it `<checkout>/apps/web/dist`.
4. Start a run by telling your agent "ask MnM …", or with `mnm swarm ask "<question>" --project <folder>`.

Four jobs can run side by side. More wait in line. Each build works on its own branch, so two in one project are merged by you afterwards. They share your AI limits and your computer, so don't time code in one while the other works it hard.

## The first time

The panel opens with four short steps instead of the empty circle, each with a picture that changes as you tap. Each has an answer picked already, so pressing **Next** all the way leaves you well set up:

0. Only while something is missing in T3 Code: Workflows, and the permission to see your limits. The tick comes by itself.
1. Which AIs MnM may use. Free models are on. Their makers may train on what you send, so switch them off here for private code.
2. Who checks the work, best from two companies. Pressing Next makes the models on screen your own pick.
3. By default, MnM answers in plain words, asks questions, updates itself and notes what goes wrong in MnM. Nothing is fixed or sent before you click. Have a free [Artificial Analysis](https://artificialanalysis.ai/data-api) key? It makes for better model picking, and goes into MnM's vault.
4. Something to start with. A tap puts it in your chat and sends nothing.

Looking saves nothing: a step is saved when you press Next or change something in it. Skip it whenever you like. Settings > **Set up again** brings it back, or goes on where you stopped. It doesn't come by itself where MnM has been used before.

## Check one thing

`mnm swarm check "The cache never returns an expired entry" src/cache.js` answers in about 20 seconds, in the terminal. It starts no run, makes no branch, and doesn't need T3 Code: Claude Code on your computer is enough. With T3 Code it can also use Codex and OpenCode.

- **How.** A cheap model looks at it twice, once to work it out and once to break it. Each writes a small script that shows it, and the script really runs. Same verdict, with something to show for it? That's the answer. Otherwise one strong model decides, with everything they found.
- **What it says.** `TRUE`, `FALSE` or `UNCLEAR`, why, the words in your files it rests on, and what it used. Exit code 0: answered, 3: unclear, 1: something wasn't checked. The whole story, scripts too, stays in `~/.mnm/checks` for 30 days.
- **Say exactly what you mean.** It judges your words as they are: "every file" is false when one odd file is missed.

| | |
| :--- | :--- |
| `--diff [<commit>]` | Also what changed since that commit, or since the last one |
| `--each <file>` | Many claims, one a line, each with files of its own after ` :: `. Four at a time |
| `--notes <file>` | What you know. It is passed on as your word, not as fact |
| `--models`, `--without`, `--off free`, `--project` | As for a run |
| `--json` | Everything, for a program |

**Safe to run.** Files whose name says they may hold a secret are never sent or copied, and neither is what git ignores in a folder you name. The scripts run on Linux only, in bubblewrap: on a copy, without network, and they can't write or see anything else of yours. Windows and macOS have nothing as safe that is always there, so there nothing is run: one strong model reads and decides. That is quicker, costs more, and can't count what is too long to show.

## Plan or Build

| | Plan (the default) | Build |
| :--- | :--- | :--- |
| For | Decisions, research, "is this true?" | Big things, mostly made from scratch |
| Who | The council | The whole team |
| You get | An answer, and what it stands on | A branch with the work |
| Command | `mnm swarm ask` | `mnm swarm build` |

In plan mode the Lead drafts an answer, and the Questioner questions that draft. He comes from another AI family than the Lead whenever one can be had, even when that one is shorter of quota, so that he doesn't share its blind spots. Meanwhile a **Wildcard** (on by default, medium reasoning, preferring another family than the Lead) looks for one bold alternative the safe answer passed over, and passes when the safe pick is already the boldest sound move; if it proposes one, the Lead weighs and rules on it. When only you can decide something (a preference, taste, priority, trade-off or feedback), an independent check vets those candidate questions first so you only see clear choices with plain context. If there is something worth looking up, a Helper searches for it meanwhile, and the Lead takes in what was found. Code runs the test that belongs to each claim (which can bring the same test on a wrong value: when that passes too, the test shows nothing and the claim counts as unchecked), and the Checker, from another company than the Lead, catches what is false in it. The Checker looks at what the Lead shows for each claim and does no research, so it takes minutes. The Lead then settles what didn't hold. The Checker looks a second time only when the decision itself changed or something it rests on was false, and then only at the claims that are new. A false claim the decision doesn't rest on is shown, but starts no new round. A claim that is true but carries less than the decision makes of it goes back to the Lead as a question, and the answer says so if he turns it down. The Checker's own small scripts are kept too. Every claim ends up as held, wrong, or not confirmed by anyone else, and then it says whether it was measured once, read in a source or only argued. The Lead answers from what is already known and runs no experiments. Only once the objections are known, and something could still turn the decision around that nothing on hand settles, the Lead sends up to three helpers to try it out side by side, while the new answer is checked. Most questions need none. Each gets exact steps and the result that would speak against the answer, set beforehand, and runs on a model picked for hard jobs, not on the cheapest. A step that can't be done as written is reported, never improvised. A claim that stays is named by its number, so it is neither rewritten nor tested twice. A toy test counts as too small to say, for the answer and against it, and a result that only misses what was hoped is no failure. The Lead hears only a result that speaks against the answer. Longer experiments become the next step. Whoever tests looks at the real thing where there is one: real inputs, the result as its user gets it, at full size. What a user would notice that is wrong with it goes to the Lead and into the outcome, also when all numbers are good. When the answer compares two things, or builds on or against one that works already, the Checker opens the code that ran both and names each step only one of them got. The Lead has to answer that, and what costs nothing is taken over before anything is trained, built or paid for. Nobody gets a third round. Whoever runs out of time hands over what they have instead of losing it. A helper's slow script writes its results to a file of the run (`~/.mnm/proofs/<run>/late`) as it goes, so a test that ends after its helper still reaches the Lead before the last word. One that ends after the run is shown by `swarm result <run>`, and the outcome says that it was still out. Also, and a verdict stays with a claim that didn't change. Your project isn't changed; the test scripts are kept in `~/.mnm/proofs/<run>`. **Build this** hands the answer to the whole team.

## What the panel shows

- **Steps, not percentages.** The number in the ring is steps done of steps known, such as 4/9. Before there is a plan there is no number.
- **Finished is not verified.** A grey tick means somebody is done. A green shield means the work passed a check that code or another AI ran. A red cross means it failed or didn't hold.
- **Rest the pointer on an AI** to see its objective and the tool it is using right now (inside T3 Code).
- **One look.** On top how it stands, then the circle, and under it only what is about this job now: a question for you or the result, who is working (tap for who does what), the mods in use (tap one for its live screen; it stays open until you close it), and **Details** and **Report**. What isn't about this job is in the ⋯ menu: History, Library, Mods, Keys, Settings and Stop. A dot on ⋯ means a mod or a key waits for you.
- **Details**, under the job, holds the steps, every check with its proof, what didn't work, who disagreed and how it ended, the team, the cost and the notes.
- **Team.** Every AI of the run is a small tile, in groups by what they do: who decides, who asks and checks, who builds which part. The number is how long they have been at work, or what they were worth when they are done, or how long they took. Tap a tile for the model, tokens and context. A plus means it was at least that. Two jobs with the same name on the same model are counted as one, so they show their time.
- **Simple or Full.** An outcome opens in plain words: what to do, why, how sure it is, what next. **Full** has every reason, how it was tested and what was not chosen. A cheap AI, the Explainer, runs once at the end when **Explain it simply** or **Show & Tell** is on (never for stopped runs), and only when the outcome isn't plain already; tap it and it is written then. It decides nothing. With only **Show & Tell** on, its words go into the report and nowhere else. With both off it isn't asked. When the main idea fails or has mixed results alongside a `suggestive` or `established` side lead, the opening sentence states what failed first, then the lead, its strength and the next check, and partial-result notes are preserved. It is built from the fields (`bestLead.failure`, the lead, its strength, `verifyNext`); a sentence that opens with the good news, never names the failure or opens with advice is rewritten that way, and the advice follows. Switch it off under Settings > When a job ends > Explain it simply. Who writes it: Settings > Models per role > Explainer.
- **Show & Tell.** When a job ends you get a report, mostly pictures and charts: first what is different now and why, then the checks, what is left, how the team worked, the time and the cost. Technical details are folded away at the end. Tap **Report** to open it; your agent gets the link with the outcome. A step, or one part of a build with several, that took 3 minutes or more gets a report of its own, under **Report so far**; those send your agent no message, only the end does. Code writes it and decides the verdict and what counts as unfinished; the Explainer only adds the words, and only at the end. The files are `report.md` and `step-<n>-<name>.md` in `~/.mnm/runs/<run>/`, each with its data as `.json`. Switch it off under Settings > When a job ends > Show & Tell (`showAndTell` in `swarm.json`), or for one run with `--off report`.
- **Near-miss archive.** In score rounds, valid runner-ups within noise or tolerance (or beating the starting baseline) are kept in a capped archive (`score.archive`) and notes rather than marked as dead ends.
- **Cost.** One bar shows which model the money went to, at API prices. Tap a model to see who ran on it, what each of them used and its tokens. With a subscription you don't pay that amount. "From" means some of it has no count or no price. The numbers are T3 Code's own.
- **Earlier jobs** are under a finished one. Tap one to open it again.
- **Go on with this.** "Wait, but..." after a job ended: tap **Go on with this** under it, say what is new, and a new run goes on from it. It knows what the earlier one was asked, what came out, what was left open, its next steps and its notes, and it stays in the same tab; the history shows it above the job it goes on from. Your tap is the go-ahead.
- **When a job ends** while the panel is open, a job that went well gets a short burst of confetti and a soft chime, and you get a notification that says how it ended; a tap on it brings you back. One that ended badly gets only the notification. Each job gets this once: never when you open an old one, switch chats or reload. The panel asks if it may send notifications the first time you tap it while a job runs. Switch each part off under Settings > **When a job ends**; these three are kept in the panel, not in `swarm.json`. No notification comes when you are looking at the job.

## Talk to the team

Tap an AI in the panel to see which model it is and what it did, and to message it. Someone who is busy reads it at their next step; someone who isn't answers right away. You can steer the work, not the verdict: those who judge it hear that you want something, and stay just as strict.

The panel is one place for all your jobs: it stays as it is when you move between chats. Tabs show the jobs that run, the one on screen and those that ended while you looked; **⋯ > History** has them all, by day. A job goes by a short name made from the first words of its goal, and how it stands ("Needs a look", "Building") is said under it, never in its place. The whole team a job will have sits at the table from the start, dimmed and "Waiting" until their turn, so nobody wonders where the reviewers are; who drops out once the job is sized leaves, and builders join when the plan names them. Rather see only the jobs of the chat on screen? Choose **This chat** under Settings > **Tabs and history show**.

Using T3 Code from a second computer, through T3 Connect? Once you open a chat that runs on another computer, the panel lists that computer's jobs too, and a tap shows one from there. That second computer needs the panel too: run `npx -y github:8bitgfx/mnm` there once, and again for a newer panel.

Your own chat in T3 Code is where a job starts: "ask MnM …" or "build this with MnM …". The panel has no box for that, it shows the work. MnM writes to that chat at most twice: once with the outcome, in a sentence and where the whole result is, and once if a job still stands still 15 minutes after MnM gave up setting it going (the panel shows that at once). Questions for you are asked in the panel; you can also tell your agent and it passes on your own words. A download always needs your own click there. You are only asked what only you can decide: what you prefer, what matters more, what you think of a result, or a yes such as a download. Anything else the team answers itself. Each question first says in a sentence or two where things stand, since you may have seen none of the work.

## Say it once

A rule is something you want in every run of a project, such as "Always ask before you add a package". Every AI gets your rules, in your own words.

- Switch on **Always** when you message an AI, or add it under Settings > **Your rules**. There you can also remove one.
- A sentence that starts with "always", "never" or "from now on" is kept by itself, in a message or in an answer you type. The chat says so.
- In a terminal: `mnm swarm rules [<folder>]` lists them, `--add "<rule>"` and `--remove <id>` change them, and `mnm swarm tell <run> --always "<message>"` does both at once.

- Say one to the agent you work with in T3 Code, and it adds it for you. Code checks that you typed that whole sentence in that chat in the last day, so an agent can't make one up or shorten it. It tells you when it added one.

Only your own words become a rule, never those of an agent or a file, and only you remove one. A project holds 15 of them, 240 characters each. A rule never makes a check easier, and the Questioner may still question it.

## It keeps going

- **A limit is reached.** Another AI you allow takes over, with everything the first one knew. When there is none, the run waits and says until when: "Waiting for Claude's limit, continues at 14:00". When nobody reports when a limit ends, it looks again after growing waits. A limit of one model, such as "You've hit your Fable limit", pauses only that model; its provider's others go on. A build job whose manager's model is short of quota starts on a worker's model instead of waiting, when one can take it and the limit isn't over soon (15 minutes, or an hour for a hard job).
- **T3 Code restarts or the computer sleeps.** Whoever was cut off goes on in its own thread.
- **T3 Code paused the run.** T3 Code tries again by itself first. After that MnM does, while T3 Code is open: after 10 minutes, 1 hour and 3 hours. If that doesn't help, the panel says why it stands still, with a **Try now** button.
- **Somebody's time is up.** Whoever isn't finished after 45 minutes, or ended their turn while their own command still ran, goes on once in the same thread. If that isn't enough, the next one starts from the files that are there, not from zero.
- **Something doesn't work.** A failed job gets one more try once the parts are joined, while the rest is tested already. Causes that share no file are repaired at the same time. Failing checks are repaired 2, 3 or 4 times for a small, normal or large job, each time another way and knowing what was tried. Two repairs in a row that change nothing end it. An answer with something false in it is decided again in the same way.

What still isn't done then is named in the result. A check is never made easier to finish. What you stop stays stopped.

## From your own agent

Setup teaches the agents on your computer a skill called `mnm-swarm`, so you can say "ask MnM which of these is right" or "let MnM build this while you go on". The agent hands over what it knows, works on, and collects the outcome. For a build it follows `BUILD.md` next to the skill: notes with what exists, the exact goal, acceptance tests and limits, and afterwards it runs those tests on the branch itself.

In Claude Code and Codex, setup also adds one small prompt hook: the first time a chat names MnM, the agent is told in one line to load that skill. Never twice in a chat, never in a subagent or in one of MnM's own agents (their briefs start with `[MnM swarm]`), and nothing at all in a prompt that doesn't name MnM. In Claude Code, `/mnm` loads the skill by hand. `swarm uninstall` takes the hook and the command out again and leaves your own hooks alone.

| Command | Does |
| :--- | :--- |
| `mnm swarm check "<claim>" [<file>...]` | Is one thing true? See [Check one thing](#check-one-thing). |
| `mnm swarm ask "<question>"`, `build "<goal>"` | Starts. `--notes <file>` hands over what is known (each agent reads up to 60,000 characters of it; past that it is told how much is left out and where the whole file is, and the command says so), `--wait` waits for the outcome, `--wake` sends the agent's T3 Code thread one message with the outcome when it ends: a busy agent reads it between two tool calls (T3 Code's own `auto` delivery, over its WebSocket with a session that lives minutes; where that can't be done it waits in the queue for the next turn), and an agent that already saw the end with `wait` or `result` gets none |
| `mnm swarm status [<run>]` | Who is at work and what is open |
| `mnm swarm tell <run> [--to <name>] "<message>"` | Messages everyone, or one of them. After the run ends, only a named AI with a thread can answer. The run stays closed. Each agent reads up to 8,000 characters of a message; a longer one is cut where everyone sees how much is missing, and the command says so |
| `mnm swarm continue <run> "<what's new>"` | Goes on with a finished run: a new run in the same project and mode, with what is new as its goal, that knows what the earlier one was asked, decided or built, left open, named as next steps and wrote in the notebook. `--notes <file>` adds more, `--wake` and `--wait` as for `ask`. Only on the user's say: it spends their quota |
| `mnm swarm wait <run>`, `result <run>` | The outcome, when it is there or right now. `result --full` adds each claim and how it was tested. While a question is still being tested, `result` gives the draft. `wait --for 90` stops waiting after 90 minutes |
| `mnm swarm stop <run>` | Ends it |

## What a build does

**How the team works is up to the team.** The steps above are where it starts from. The Lead may choose another way for a job, such as one script instead of fifty edits, and may leave out hidden tests where they would prove nothing. It has to say why, you see it in the result, and the Checker is told. A worker may take a better way than the one it was given. What can't be left out: the project's own checks and the review by someone who didn't build it. A way that passed every check is noted for the next job.

Small jobs skip the Wildcard, the Librarian and the search for existing work. Finished work stays on its own branch, `mnm/<run>/main`; nothing is merged or pushed.

**The Wildcard** (on by default, recommended, medium reasoning, preferring another model family than the Lead; with nobody picked for it in Settings, MnM picks one of the council) looks for the bold alternative the safe plan passed over, or passes when the safe plan is already the boldest sound move. It only thinks, in at most six minutes: it says how its idea can be tested, and a cheaper helper runs that test in a copy of its own. What the helper found goes to the Lead with the idea, and an idea that a big enough test proved wrong doesn't reach the Lead at all; it is noted as a dead end. It speaks before anything is built, when taking the idea costs a changed plan, and the Lead takes it or says why not. It used to build its idea next to the safe plan; that cost a second build. Turn it off in Settings or with `--off wildcard`.

**It keeps coming back with new ideas**, in the same thread, whenever the team has learned something: when attempts at a score stop paying (the next ones start from its ideas), when repairs go in circles, when an answer was tested, and when the work is built. That last one changes nothing in the finished work: it is an idea for the next version, in the result. Two rules in plain code keep it from wandering off. A returning idea must differ from its earlier ones, and something must show that it can work: an earlier result, or a helper's test of it. Otherwise nobody gets to see it. At most 6 ideas in a run, none in small jobs; those for a score are counted apart, and need nothing shown, because the ruler judges them. Each is noted, so later runs know it too. `swarm bench` counts how often it came back with something.

**The Checker checks**: it writes the hidden tests before there is any code and reviews the result, in one thread, so what was learned at one step isn't read again at the next. **The Judge judges**: when something fails, it rules on whether the test or the work is wrong. It wrote neither, because nobody is a judge in their own case, and it is only called when something fails. Neither built any of the work, and both come from another company than the Lead whenever one can be had. What you say during a build changes the hidden tests too. Every hidden test has to quote the promise it tests, in the words of the goal, the plan or your answers; code looks the quote up, sends a test without one back once, and then drops it. Most hidden tests that failed used to be wrong themselves.

In a **large** job the final review goes to a fresh Checker, another model where one can be had: whoever misread the contract would write a wrong test and then find the work right.

**When repairs go in circles**, the Questioner comes back into the thread he had, and questions the Judge about why they keep failing (after the review the Checker, who found the mistakes). What that lays open goes to the next ruling and the next repair. At most twice in a run, and never in a small job, which has no repair left by then. Meanwhile a Helper names what all the failed repairs took for granted, tests that, and has ten minutes for it. A review finding that two fixers couldn't solve stays open, with what was tried, and the others go on. If the Judge finds one of your own tests wrong, it still counts, and you decide.

Nobody waits for what they don't need. The plan is questioned while a Helper still looks things up; only settling it needs what was found. The Lead plans while the project's checks from before still run; only a builder's finished work and the gates wait for them. After a review fix, the Checker looks again while the checks run. The end of a build says how many minutes went to each phase (`took`), so one build can be compared with the next.

**Straight to build** (`mnm swarm build "<goal>" --straight`) is for when you already know precisely what you want. It isn't the default. Nobody asks you anything, and there is no Dispatcher, Wildcard, Helper, debate or Librarian: the Lead writes the contract and the steps, and one strong worker builds the whole plan, in one go and with all of it in mind. The hidden tests are written meanwhile, the project's checks and the hidden tests decide, and the Checker, from another AI family, looks at it. Repairs get a small job's rounds unless you set `--size`. On a stand-in two-part plan that is 4 AI turns instead of 12.

## Settings

One screen (`swarm.json`): speed or care and your AIs on top, and under them one line for each other thing, with what it is set to; tap it to change it. **How the team works** has your rules, the questions that push, Steps, Models per role, Faster modes and Skills & MCPs. **This panel** has what happens when a job ends, and which jobs the tabs show. **MnM itself** has Problems with MnM, Work with others and More. The (i) beside a setting says what it does. Until you choose a reasoning level it is Auto: MnM picks one for each job. What should be different for one job, you say in your chat, such as "ask MnM, small job, only Claude". Your agent turns that into flags:

```
mnm swarm build "<goal>" --models claude-opus-5-5,*deepseek* --off questions,debate --size small --reasoning low
```

`--straight` (build only) goes straight to building; see [What a build does](#what-a-build-does).

`--user-away` is for when nobody is there to answer: questions are written down instead of waited for, the team says what it assumed, and the outcome lists them.

`--models` is the only list a run may use, for every role. `--without a,b` leaves models out. `--off` takes `questions`, `debate`, `pushes` (the questions that push), `wildcard` (alias `bold`), `packs` (installed [mods](MODS.md) that join a job about their field), `tests` (hidden tests), `pulse` (the message to an agent that gets nowhere), `score` (beating a number; it has no switch in Settings, since it only runs when the goal is a number), `review`, `free` (free models) and `report` (Show & Tell).

Who checks the work is a choice of its own: Settings, Models per role, **Checker** (`roles.reviewer`). It follows Council until you change it. Code always takes one from another company than the Lead when one can be had, even when that one is shorter of quota; when none can, the result says so. **Strong workers** (`roles.manager`) do the harder tasks and the repairs, and the Questioner is one of them.

### What your runs say

`mnm swarm bench [<folder>]` reads your own run logs and says how many runs worked, where the time went, what was wasted (second tries, work the checks sent back, waiting for a limit or for you), what each step alone caught and whether it was right (a yes from the Lead only counts as accepted), what became of agents that got a message, and with under 6 cases that differ it says so instead of judging, and at most 3 settings worth changing, each with how many times it was seen. Under 5 finished runs it suggests nothing. Tokens by role come from T3 Code's database when it can be read. `--last <n>` looks at the newest runs only (100 without it), a folder at one project, and `--json` prints the numbers: counts, times and model names, no goals, code or folders.

### How code picks a model (Adaptive Model Routing)

Public scores (Artificial Analysis, LMArena, Vectara) are fetched once a day and kept in `~/.mnm/benchmarks.json`. A pick reads that copy, so it takes milliseconds, needs no network and calls no AI. New ones now: Settings > More > Model scores, or `mnm swarm models --refresh`. A refresh takes a few of the 100 requests a day that a free Artificial Analysis key gets.

1. The Dispatcher, a cheap worker model, sizes the job and says what it needs: smart, fast and cheap from 1 to 5 (3 is normal), and what it hangs on, such as coding, reasoning, facts or legal. The Lead can say the same for one task (`weigh`), and that wins there.
2. Code ranks the models you allow by those weights, their scores and how they did on your own jobs.
3. The Lead picks from the best five. Any agent can ask for such a list: `kit models --for hard --smart 5 --cheap 2 --focus coding`. So can you: `mnm swarm models --for hard ...`.

The free Artificial Analysis API has no context size, time per task or coding index. Speed is tokens a second and the wait for the first one; coding comes from LMArena and the engineering index. Whoever judges is always picked by strength: there only the focus counts.

Code ranks every model a role may use; your lists, `--models` and `--without` decide who may, and ranking never adds anyone. **How hard it thinks follows the model.** The job sets the most: the level the Dispatcher picked, and for a worker how hard its task is. Within that each model gets the least thinking that keeps nearly all of its score there: 95% for whoever judges, 90% for hard work, tests and the Wildcard, 85% for the rest. So a model that is as good on low thinks low, and one that loses a third there doesn't. Only levels that were measured on that very model count. A second try gets the full level, and where at least three of your own jobs were done at a level and most failed, the next one up is taken. A level you pick yourself is never lowered.

Four things count, by role:

- **Strength, price and speed.** The Lead and the Checker get the strongest. The Questioner, the Helpers, the Dispatcher, the Explainer and easy or medium workers get a cheaper, faster model unless the stronger one is clearly better. Hard work goes mostly by strength. Most jobs are medium, and one that fails goes to a stronger model by itself.
- **Quota left.** Of two accounts, the one with more of its limit left does more of the routine work. Free models and those on your own computer spend none of your limits. It counts little for the council.
- **Another company.** The Checker comes from another maker than the Lead's while any can be had. So does the Questioner. The Wildcard prefers one.
- **Spreading the work.** Each job a model already has in this run ranks it a little lower for the next (half as much for another model of the same maker), so workers aren't all one model. Not for the council.

**Workers at once.** Each part runs `workers` jobs at once (3, "Workers at once" in Settings), so four parts run twelve. When every AI you allow has less than a quarter of its limit left and more of the time than that still to go, it is `workers` for each provider instead: a limit reached halfway then cuts off fewer jobs. For a fixed number for the whole run, add `"globalWorkers": 5` to `swarm.json`. Both stop at 32. Checks and installs wait their turn separately, so more workers don't mean more test runs at once.

`mnm swarm models` shows each role's pick with one line on why, such as `gemini-4-hydrogen over the stronger gemini-4-neon: cheaper, faster, gemini-4-neon is already busy in this run; routine managing, so price and speed count too`.

### Faster modes

Some AIs answer faster for more money: Claude's fast mode, Codex's Fast and Ultrafast. MnM uses none of them until you allow it, in Settings > Faster modes, for each provider. There you can also set the most each role may use. The lower of the two limits counts, so they never add up, and a role alone allows nothing. When little of a limit is left (under twice what the role needs) MnM uses the normal speed. Only modes that T3 Code offers for a model can be chosen. Claude bills its fast mode as [usage credits](https://code.claude.com/docs/en/fast-mode), on top of a plan. In `swarm.json`: `"speed": { "providers": { "claudeAgent": "fast" }, "roles": { "worker": "off" } }`, with `off`, `fast`, `superfast` or `ultrafast`.

To switch a model off for good, open Settings > AIs, tap the provider and flip the model's switch (`off` in `swarm.json`).

## Models on your own computer

Anything OpenCode can reach works: Ollama, LM Studio and vLLM are found by OpenCode itself, and any other server goes into `~/.config/opencode/opencode.json`:

```json
{ "providers": { "llamacpp": { "package": "@opencode/ai/providers/openai-compatible", "settings": { "baseURL": "http://127.0.0.1:8088/v1" },
  "models": { "my-model": { "limit": { "context": 32768, "output": 4096 }, "capabilities": { "tools": true } } } } } }
```

- The Explainer uses it by itself whenever it is on: free and private.
- For any other work, tick it under Settings > Models per role, or name it with `--models`. A pattern such as `*deepseek*` never means a local model.
- Switched off? MnM looks before it asks, and gives the work to somebody else who may do it. If nobody else may, it says so before the job starts.
- OpenCode needs room for its own instructions: give the server at least 32,000 tokens of context.

## Updates

MnM updates itself. While T3 Code is open it looks on GitHub every hour, and installs the newest version that has passed its tests. Your settings, runs and notebooks stay.

- An update goes in at once, also while jobs run. A job finishes with the version it started with, and new jobs get the new one. Only the job engine part (the workflow in T3 Code's folder) waits while a job runs its tests, because T3 Code would start those again. The server puts it in by itself within a minute after they end; until then new jobs start on the version before, whole. `mnm swarm update` and `doctor` say so in one line.
- When there is a new panel to show, **Show it now** puts it in place and T3 Code reloads its window. Otherwise it shows after the next restart. Nothing else needs one.
- If only the new panel can't be built, such as when Windows blocks a tool for it, the panel you have stays, or you get the quick one if yours doesn't fit a newer T3 Code. Everything else is updated.
- If an update fails, the version you had keeps working. After three failed tries MnM waits for the next version, and the panel says what to do.
- A copy installed from your own checkout is only updated when it had no changes of its own and main is ahead of it. It never goes backwards.
- An install updates only from the repo it came from (`repo` in `~/.mnm/app/installed.json`). From a private one it needs this computer's GitHub sign-in; without that it stays as it is and says so, and never takes the public version instead.
- GitHub is only asked for public information. Nothing about you or your projects is sent.

Turn it off with Settings > **Update MnM by itself** (`autoUpdate` in `swarm.json`). `mnm swarm update` looks and installs right away, `--check` only looks. Settings shows which version you have, with **Check now** and **Update now**. `~/.mnm/update.log` says what the last update did.

A version from before this was added has to be updated by hand once: run setup again.

## Old temp files

Once a day MnM removes what it and its tests left in this computer's temp folder and nobody touched for a week. It only takes names MnM gives itself. Claude Code's agents leave more: copies of projects and downloads in `claude/` there, for each chat. Settings > **Clear agents' old temp files** (`tidyAgents` in `swarm.json`, off at first) removes those too, for chats with no file made or changed in a week.

## Improve MnM

Agents notice when MnM itself gets in their way, and you may have ideas too. Both are noted in `~/.mnm/improve.jsonl`, on your computer. Settings > **Problems with MnM** shows them as one short list, with the number that waits for you beside Settings in the ⋯ menu: notes about the same problem are one line, what you said comes first, then what was seen most, and what a later version fixed is gone.

MnM's own code notes problems too, when a run ends: work that was thrown away, hidden tests that came back for their form, repairs in circles, a review longer than the building, somebody who never answered or did another's work. Such a note says what it cost in minutes, over all runs, and the dearest comes first. It holds no word of your project. One that you removed doesn't come back.

You choose there what happens with them (`contribute` in `swarm.json`):

| | |
| :--- | :--- |
| **Auto** | A note that is only about MnM goes to MnM's private repo as an issue by itself, the dearest first, at most 5 a day. Only while GitHub says that the repo is private and your account may see it. What the gate or the reading below isn't sure of waits for you, and so does what was noted before you chose Auto |
| **Ask** | Nothing is sent before you say so |
| **Off** | Only the list. No sending, no fixing, and the Judge has MnM's own brief |

A new install starts with Auto, and the first screens show the switch. If you had MnM before, it stays on Ask until you choose, also when an old `swarm.json` says `auto`.

A change to MnM's code is never made or sent by itself, in no mode. You click:

| | |
| :--- | :--- |
| **Fix this** | One AI plans the fix and one builds it, in a fresh copy of MnM in `~/.mnm/improve`, with your AI quota. It must first write a test that shows the problem, and when it can't, the note is closed. It is a job like any other, so Stop works. One at a time |
| **Send it** | What you read goes to GitHub, through GitHub's own tool `gh`, signed in as you: a fix as a pull request, else an issue |
| **Remove** | It is gone, in all its wordings |

**What is sent**, and nothing else:

- What happened, what was done and what was expected: at most 600 characters each. Also how often it was seen, and whether you or an agent noticed it.
- MnM's version, `win32`, `darwin` or `linux`, and the version of Node.
- For a fix, the change to MnM's own code and its test.

It goes to MnM's **private** repo if your GitHub account can open that one, else to its public page, [github.com/8bitgfx/mnm](https://github.com/8bitgfx/mnm), where everybody can read it. Only your click sends something there, never Auto. It goes under your own GitHub name, through GitHub's `gh` that you signed in to. MnM never asks for a token. Commits carry GitHub's no-reply address, not your email. A fix is sent from a copy (fork) of MnM in your GitHub account.

**A fix is proven before you see it.** MnM's tests pass with the change, and its new test fails without it. `.github`, the guard, the updater, the gate, the panel, the prompts, the settings and the Questioner are never changed this way. Nothing is merged: that is up to MnM's owner.

**The gate** is plain code, not an AI. It knows the names, remotes, files and `.env` values of the projects MnM has worked on, and your name, email and computer.

- Keys, email addresses, links, folders and those names are cut out.
- A text or change that still has a file name or a line from one of your projects is never sent, not even with your yes.
- A text with a word that MnM's own code and everyday English don't have, a long number or something that looks like code says why, so you can look twice. So does one where something had to be cut out.

It can't judge meaning. "It stopped while working on a shop for cat food" has no name in it. So with Auto a cheap AI also reads what an agent wrote, sentence by sentence, through T3 Code: is this about MnM itself, or does it say something about the project, its people, plans, security holes or data? Only what is about MnM is sent. A text that had to be changed is read once more and goes through the gate again. In doubt, or without an answer, it waits for you. At most 10 notes a day are read, and only while a run of yours is at work; until then they wait. Notes of MnM's own code have fixed words and go without it, and so does what you send from the box yourself. An AI can be wrong: choose Ask to read each one first. It also doesn't know projects MnM never ran in.

`mnm swarm improve` lists what is noted. `note "<what happened>"` adds to it, `show`, `fix`, `send` and `drop <id>` handle one, `auto`, `ask` and `off` set what happens. While nobody uses MnM, no AI is asked anything for this list. `cases` counts the real rulings of your runs that later evidence settled, and `evolve judge [--calls 40]` lets [GEPA](https://github.com/gepa-ai/gepa) look for a better brief on them, with your models through T3 Code. It says first what it costs, and by hand it changes nothing: you get both texts and their scores. Choosing Auto or Ask, fixing and sending take you: the panel, or a terminal of your own.

**The Judge's brief can get better**, on this computer only, unless you chose Off. `mnm swarm improve learn` does that same search and uses what wins. It never starts by itself, because it spends your quota, and it asks you first. It needs that a run showed that the brief in use got a case wrong, something new came since the last search, at least half of the limit of the AI that judges is left and no run is going on. At most once a week and 40 calls, plus a few to check the brief in use. A text that wins and loses no case is used from the next run on (`~/.mnm/briefs/judge.json`). With 9 cases, 3 of them wrong, a third is kept apart and it has to win there too. With fewer it says that it couldn't. When a later ruling was wrong, the next `learn` tries that case again: if the old brief gets it right 3 times and the new one is wrong 2 of 3 times, the old one comes back. It also does when a new version of MnM changes the brief. `mnm swarm improve undo` takes it back now.

## What "done" means

Plain code decides, not an agent's word.

- The project's checks must pass, and every check that was there before must still be there. A test that was already failing is excused; a test that only fails now is not.
- Switching a check off is refused: a test that is always skipped or deleted, a linter told to ignore everything. A test that skips where this computer lacks something, or one named rule on one line, is ordinary work, so it goes to the Checker instead.
- A lint that the work itself switched on counts only for the files it touched. Old files aren't its fault.
- Hidden tests are written by another AI that never sees the code, and are put back as written before each check.
- Whoever found a problem decides whether it is gone, not whoever fixed it.
- If a planned check could not happen (the Checker crashed, every hidden test was dropped, no test ran), the run says so in `unproven` and is not called checked.
- One hidden test that asks for something nobody promised is dropped alone; the rest of its file still counts. Hidden tests that can't run on this computer are named in `unproven`.
- Code points the Checker at what it noticed: earlier tests that were edited, promises no hidden test covers, and lines that no test notices when they change.

Agents run with T3 Code's own permissions, so "read only" and "stay in your copy" are instructions, not a sandbox. Code refuses work from any folder but an agent's own copy, and tells you if your folder changed during a run.

## Hard questions

- **A goal with a number** (the fastest, the shortest, a better bound): the team first builds a ruler that checks an answer from scratch and scores it, and hidden tests attack that ruler. Then several models try to beat the score, and code decides everything about it:
  - **Measuring in stages.** Does it parse, the smallest case, the first third of the cases, everything. An attempt that is invalid or worse is out at the cheapest one. Attempts of a round are measured side by side when a check on the current best shows that this changes no score, and otherwise one at a time. Only what may win is measured again, with nothing beside it, and a gain smaller than the noise doesn't count. Whoever touches the ruler is disqualified.
  - **Numbers are tuned without an AI.** An attempt leaves its constants with their ranges in `params.tune.json`. Code searches them for at most 10 minutes for each measurement, on up to half of the cores MnM may use; a score that moves by itself is measured alone.
  - **Cases nobody saw.** When the ruler has held-out cases, the winner must be better there too. No attempt is told about them. They are in the ruler's file, so this is an instruction, not a lock.
  - **New ideas only when attempts stop paying.** Then one call of the Wildcard brings three, code drops what was tried before, and each is tried at most twice.
  - **Where an attempt starts and what it works on.** Often at the version that is best on some case, and at the case with the most left to gain.
  - **What is told at the end.** The winner is read again on the joined work, and taken back when the gain isn't there. The score reported is that of the delivered work; when a later fix cost some of it, the better version stays on `mnm/<run>/best`.
  - **When it ends.** Fewer, shorter and cheaper attempts as they bring less, and none when the next one is expected to bring under 1%. At most 4, 9 or 15 attempts for a small, normal or large job.

  A ruler only needs `command` and `better`. `cases`, `held` and `target` are extra: with `cases` it reads the names to run from `MNM_CASES` and prints a score for each (`"cases": { name: score }`), and `"gaps": { name: 0 to 1 }` if it knows how much better each could get. The methods come from [ShinkaEvolve](https://github.com/SakanaAI/ShinkaEvolve), [SkyDiscover](https://github.com/skydiscover-ai/skydiscover), [GEPA](https://github.com/gepa-ai/gepa), [LLaMEA](https://github.com/XAI-liacs/LLaMEA) and [Hyperband](https://homes.cs.washington.edu/~jamieson/hyperband.html); each file names its source. Nobody has measured yet what they bring inside MnM. Turn it off with `--off score`.
- **A question**: the result is `ANSWER.md` and the code that shows it, reached in two ways that share nothing.
- **No overclaiming**: the best score found is never called the best possible, and "no counterexample in 9 attempts" is listed as not proven.
- **Nothing is forgotten**: what a run leaves open is handed to the next one, and only closed when the Checker gives proof. A question does the same: each point it couldn't settle (at most 8) is noted as open, the next Lead sees it under "Left open by earlier runs", and it is closed only when a Lead's answer settles it with proof.

## The Questioner

He works like Socrates, on the team rather than on you: what does the Lead believe, what does it mean by it, what does it rest on, and does that fit the rest of what it said? One short question at a time, each about the Lead's last answer, until it stands or falls. The Lead finds the weak point itself, by answering. He never says how to fix it or which answer he would pick, and he never questions the user. A question that is too long, asks several things at once, or uses code names in the question itself goes back to him before the Lead sees it.

1. **With the Lead**, about its draft plan or answer. He starts with the idea (does it reach the goal, why this way), not with how one piece is made. A weak point doesn't end the talk: he goes on to the next thing the plan rests on. In a normal or large job he can't stop while the goal, the idea or the evidence was never questioned without looking at it once more. At most 8 turns in a small job, 10 in a normal one and 14 in a large one.
2. Every weak point goes back to the Lead with the question and the answer that gave it away. The Lead has to show that it holds or change the plan. If the Lead keeps the plan anyway, the Checker is told to look there.
3. **When the Lead turns something down** (a weak point, the Wildcard's idea, a question that pushes), he questions the reason that rests on the least, at most three turns and never in a small job. If it doesn't hold, the Lead rules again.
4. He also has a list of patterns from other fields (what drives what, what is scarce, what gets measured instead of the goal). They only tell him where to press. He writes no analysis: all he says is a question.
5. **Questions for you** come from the Lead (at most three, usually none) or the Helper who looks things up (a download or a dealbreaker), never the Questioner. A candidate from the Lead must be something only you can decide: a preference, taste, priority, trade-off or feedback. An independent check and plain-code rules drop anything the team can answer itself or any Socratic questioning before it reaches you. Each question starts with one or two plain sentences of context, lets you tap an option or write your own words, and has no follow-up interrogation. Typing to whoever asked an open question (usually `Lead`, or `Helper`) in the chat counts as the answer; messaging `Questioner` does not answer a question the Lead asked.

You can read the whole talk in the panel.

Questioning is all he does. How big the job is and how hard the team should think, where you left those on Auto, is up to the **Dispatcher**. He gets the job and a few numbers that code counted about the project, opens nothing, and answers within seconds.

Had enough? Tap **Enough questions, you decide**, and the team goes on with what you said so far. Turn user questions off in Settings, or with `--off questions`, and turn the Questioner's debate off with `--off debate`. A download is never skipped into a yes.

### Questions that push

Finding what is wrong with a plan doesn't make it great. So where there is something to win, the Lead also has to answer one or two questions that look for no mistake: can this be better while it keeps the goal and the quality, 100 times faster, much cheaper, what is the one bottleneck, what is the ceiling and is it real, and what would a way look like that nobody else uses. **Good enough is a full answer, and the usual one.** The questions come once in a run, only to the Lead, who may take one at most, and only when you would notice the gain and it clearly outweighs the extra work. No research or experiments are done for them, and the workers never see them, so nobody goes on optimizing what doesn't need it. They never widen the goal or cost quality.

Only relevant ones are asked. Once there is a draft, the Dispatcher looks at it and at the project, next to the Questioner's talk, and has to say what shows there is room ("saving takes 40 seconds"), timing it if need be. What is fast already is never asked to be faster, and what nobody can tell isn't asked. At most two, often none, and then the Lead gets no extra turn for it. Small jobs skip them. Change the list in Settings, under your rules (`pushes` in `swarm.json`): at most 10, and an empty list or `--off pushes` turns them off.

## One role, one job

A goal says "fix this, write a test first", and so do many projects' own rules for agents. Everybody used to feel spoken to. So each brief now ends with that role's part, and with who does the rest:

| | Does only this | Leaves to others |
| :--- | :--- | :--- |
| Questioner | Questions the team's goal, plan and claims | Asking the user, advice, fixes, code |
| Dispatcher | How big is it, how hard to think, what kind of AI it needs, and whether a question is really the user's | Causes, plans, fixes |
| Helper | Finds what exists, or tries one thing out for the Lead | Judging, deciding |
| Lead | Decides and writes the plan | Writing or trying out the change |
| Wildcard | Proposes a bold alternative and how a helper can test it, and a new one whenever the team has learned something | Building it out, rewriting the safe plan, arguing for its own sake |
| Worker | One job | Mistakes elsewhere, tidying up |
| Checker | Hidden tests, and mistakes with proof | Ruling on a failing test, building, repairs, other ideas |
| Judge | Whether a failing test or the work is wrong | Writing tests, reviewing, repairs |

**Nobody reads the same work twice.** The Lead splits the work, and a part it left whole goes whole to one strong worker. Nobody manages in between: the project's checks look at every job, and the Checker at the whole. The Dispatcher checks the questions for the user in the thread where it sized the job.

Code looks too: files a worker changed outside its job are shown to the Checker, and code written by somebody who should only plan is counted, for when MnM rethinks itself.

**Nothing to build** is a good answer. If the Lead finds that the work is there already or the problem isn't real, the Checker checks that, and the run ends there. If the Checker disagrees, the Lead plans again.

**Workers are lazy on purpose.** Everybody who writes code gets [Ponytail](https://github.com/DietrichGebert/ponytail) (MIT), word for word: all of the job, with the least code. Its authors measured about half the code and a quarter less cost, with more tests for risky logic. That was with one agent alone; nobody has measured it inside MnM yet.

## Not everybody needs to know everything

In one big build, two thirds of what each worker was told was the contract of the whole project, and one script was opened by 20 different agents. So:

- **A worker gets its part of the contract.** Code picks the pieces that name its files, or names its job uses, and those for everybody. Word for word, nothing summed up. The rest is listed by title and one command away. On that build this halved the contract for an average job. Whoever takes over after a failure gets all of it.
- **The Librarian** is a cheap model that reads the long files the team had to open, next to the real work, and writes a card for each: what it is for, what is where, and traps. It also keeps one page about the project. Whoever plans gets the page and a list of files, and a worker gets the cards of files its job names. It also marks notes that a newer or better proven one overtook, and links subjects where one changes what the other means. `mnm swarm notes <folder> --restore <id>` takes such a mark back.
- **It also sorts what was found out.** Once ten new notes have come in, it puts them on pages by subject: what holds, what failed, what is open, each line with its numbers and the notes it stands on. Whoever plans gets the list of subjects, and opens the page that matters.
- **Code checks, and throws nothing away.** A name that isn't in the file, or a number that isn't in the notes, stays and is marked. What a new version of a page forgot is put back. Code looks up line numbers itself, and a card is gone the moment its file changes.
- **Who judges, and the Questioner, get neither.** They look for themselves; only the hidden-test writer gets cards, to find its way in long files. Nor does the Dispatcher, who only needs the size.
- A small job has no Librarian. Cards stay on this computer, next to the notebook.

## Tools the agents get

Setup downloads these into `~/.mnm/tools` at fixed versions, and tries each one. Nothing is installed globally.

| | For |
| :--- | :--- |
| CodeGraph, in projects of 150 code files and more | The source of some functions, who calls them and what a change reaches, in one answer instead of many opened files. Reads each copy into `.codegraph/`, which git ignores, and sends nothing out |
| ripgrep, ast-grep | Finding text, and finding or rewriting code by its shape |
| oxlint, ruff | Likely mistakes in projects that have no linter of their own |
| jscpd | Blocks this work copied, in any language |
| secretlint | Passwords and keys left in the code |

The rest is our own plain code in `swarm/mnm/`, for JavaScript, TypeScript, Python, Go, Rust and Lua/Luau. Ideas come from [ShinkaEvolve](https://github.com/SakanaAI/ShinkaEvolve) and [autoresearch](https://github.com/karpathy/autoresearch) (beating a score), [deployment-plan](https://github.com/gigaverse-app/deployment-plan) (open items), [open-math-agents](https://github.com/aviadr1/open-math-agents) (proofs that can't be forged), [CrossHair](https://github.com/pschanely/CrossHair) (solving for the input that breaks a rule), [SkillOpt](https://github.com/microsoft/SkillOpt) (not learning wrong lessons), [dry-lint](https://github.com/gigaverse-app/dry-lint), [CI-esta](https://github.com/gigaverse-app/ci-esta), [pytest-selective](https://github.com/gigaverse-app/pytest-selective) and [context-mode](https://github.com/mksglu/context-mode).

- **No second version.** Each builder is told which existing functions fit its job. Afterwards, new functions that look like existing ones are shown to the Checker.
- **No excuses.** If lint or types already failed before a run, only those old problems are excused. A new one still has to be fixed.
- **Side by side.** A project's checks run at the same time, so a gate takes as long as its slowest check, not their sum. A build goes first, alone, because tests may need it.
- **Every core counts.** Pytest runs one test at a time, so MnM runs its test files side by side, as many as memory and the cores allow. A check that is alone on the computer gets all of it, two share it. They run below normal priority, so you can go on working. What fails that way runs again alone before anybody is blamed. Hidden tests are asked to take a few minutes at most.
- **It adapts to the project.** When a third of the tries run out of time, workers get longer turns here (45 minutes, up to 90). When tests only fail beside others, fewer run side by side. Both go back when they aren't needed any more. An agent can do the same with `kit tune`, and has to say why. Models, spending and checks are never changed this way. `mnm swarm tune [<folder>]` shows what changed and why, `--reset` undoes it.
- **It adapts to who asks.** Runs you start and runs an agent starts are learned from apart. Questions that nobody answers are written down but not waited for. The Wildcard and the "better, faster, cheaper" questions are left out where they almost never change anything. Where most easy or medium jobs needed a second, stronger model, they start with it. It is worked out anew from the last 30 runs, so what was left out gets another chance. Your own settings always win, and checks, hidden tests, review and the Questioner are never left out.
- **Does it follow?** For a question that isn't small, and for the decisions in a build's plan, Aristotle takes every claim as true and looks only at the reasoning, while the Checker looks at the facts. A gap counts only with a case in which all the claims are true and the step is still false; then the Lead has to answer it. Two promises or claims that deny each other are found by code.
- **The team fits the problem.** The Dispatcher also names the experts, ways of thinking, risks and tools a job calls for, often none. If a job shows that the plan is wrong, the Lead may change it while the rest goes on, twice per run at most and never in a small job.
- **Less waiting.** `kit each` runs one command over many cases at once, `kit race` compares versions of a solver that way, stops clear losers early and names a winner only when the scores show one, and `kit long --wake` sends the agent a message when the command ends, so it can go on meanwhile. An agent that runs similar things one after the other hears once that they could run at once.
- **Nobody gets lost unseen.** Once a minute code looks at what running agents do. One that fails the same way three times, mostly waits for its own commands, keeps polling, or has written nothing after a third of its time gets one message, never more for the same thing. Before that a cheap model reads what it did last: it words the message for this job, or says that all is well and nothing is sent. The agent is never stopped for it.
- **Fixes are followed.** What MnM's own code notes about itself has a key. After a fix, the runs that could show the problem are counted: too early to say, held, or came back, and then the note opens again. `mnm swarm improve list` shows it.
- **The cause before the next repair.** When repairs go in circles, code runs the failing tests on earlier states to find the change that broke them, and a Helper follows the evidence. Only a cause that was shown by running something is passed on. The Questioner asks at the same time, and the Wildcard comes only if no cause was found.
- **Specialists when they are needed.** Code reads a job's files, words and last failure and gives the worker a specialist's eyes (concurrency, security, database, performance, numerics, interface, parsing, platform) and a model that is good at it. Another failure brings another specialist, or none.
- **Only what matters here.** Hardware is named only for heavy work, a program, a connected tool or a skill only when the job is about it, and a full disk or a battery when it is so. Ways of thinking (Murphy, Bayes, Occam, Pareto, Goodhart, Chesterton) are added only where the text calls for them.
- **Waiting costs nothing.** In a build of 392 million tokens 97% was agents reading their own memory again, much of it to see whether an experiment was done. `kit long` runs it apart and answers once, at the end.
- **It learns skills.** A worker who worked out how to do something here leaves the steps, and later workers find them in the project's library. These stay on your computer.
- **All of the computer while you are away.** After 5 minutes without a key or a mouse move, checks may use every core. While you work, play or watch something full screen they take three quarters, on battery less than half, always below normal priority and with some memory left free. It follows within about a minute when you come or go; what is already running finishes. MnM only looks at how long ago the last input was, and that stays on your computer. `MNM_PRESENCE=here` or `away` sets it by hand.
- **The hardware is known.** Workers with heavy work are told how many threads, how much memory and which graphics card there is, and to use them. Tests, lint and types can't run on a graphics card; a project's own number crunching can.
- **Time is said out loud.** Workers know how long they have, put a simple working version in place first, and only then improve it. Running out of time doesn't count against a model's quality. It is recorded apart (`late.jsonl`): two late turns, in at least half of a model's long jobs, mean less thinking or a near-equal model first. It fades, and your own pick stays.
- **Slow hidden tests get quicker.** When they take more than 5 minutes, the Checker makes them quicker while others repair. Code refuses the change if a test, a promise or an assertion is missing. The next run is told which were slowest.
- **No check twice.** A check that passed on exactly the same files, packages and `.env` isn't run again that day. One failure on the same files cancels that, so a check that fails now and then can't slip through. After a failure, the one that failed goes first. The finished work is always checked for real, and the hidden tests run once: their own command runs them, and the project's own test run goes without them, whatever the runner is. Only when that command may leave one out does the project's run have them too. The panel shows which check is running and how far it is. When a gate only follows a hidden test file that was ruled wrong, with no repair in between, only what failed runs again: the rest passed on that very work a moment ago.
- **No walls of text.** Agents see what failed and the end of the output. The full text is kept for a day. A shortened list of matches still names every file, so nobody takes part of it for all of it.
- **Tests that notice.** Code changes one thing on a new line and runs the tests again. Lines where nothing fails are shown to the Checker.
- **No made-up papers or APIs.** `kit cite` looks a paper up in Crossref, OpenAlex, arXiv and doi.org and says if it was retracted. `kit docs` reads the types and docs of the installed version, then asks [Context7](https://context7.com). Only the paper's title or id, or the package name and the question, leave your computer. A package that looks private is never sent. Both services are free and have limits; a failed lookup says so instead of "not found".
- **Only the tests that matter, then all of them.** While parts are being built, each runs lint and the tests that reach its change, also through other files (JavaScript, TypeScript, Python). The finished work always runs everything. What failed last time, hidden tests too, goes first and alone, so a repair that didn't help is known at once. Once it passes, everything runs. Works with `node --test`, Vitest, Jest, pytest and unittest. A project with a runner of its own can add a script `test:files` that takes file names; otherwise everything runs.
- **Nobody repairs what isn't broken.** A test that fails among the others runs again alone. If it passes then, the work isn't blamed. The test is named to the Checker and in the result, because a race can look like that too.
- **The project's own Python.** Checks use the `.venv` or `venv` of your project, also in the copies that agents work in, and always test the copy's code. Without one, `python` in a check means `python3` on computers that only have that name, such as Ubuntu and macOS.
- **First come, first served.** Heavy checks of all jobs wait in one line. A single test file, or `kit run --quick` for what ends within 2 minutes, doesn't stand behind whole suites. A check needs a tenth of the memory free beyond what it takes to start beside another, but after 2 minutes in line 3 GB (or 8%) is enough: with Docker open the rest never comes free. `status` says how long the line is.
- **Small jobs stay small.** The Checker tests the promises in the review, and nobody writes hidden tests. `"smallTests": true` in `swarm.json` brings those back.

### What each AI is set up with

Your own skills, hooks, plugins, agent files and personal instructions stay out of a run: they are written for you, and every AI would read them again on every step. Each AI starts in its own copy of the project with settings MnM wrote for its one job. The project's own `AGENTS.md` or `CLAUDE.md` counts as before.

- **Claude** gets a system prompt for its role and only the tools that role uses. Web tools go only to who researches, or whose job names the web. The conversation is shortened at 130,000 tokens, and the job stays in `.claude/job.md`, so it isn't forgotten then.
- **Codex, OpenCode and Antigravity** get as much of this as each can do from inside a folder. Codex reads such settings only for a project you told it to trust.
- **MCP servers you added in T3 Code** are started by T3 Code itself, and a run can't tell it not to. Claude, Codex and OpenCode are told not to use them; Antigravity has no such setting. So that they don't pile up, MnM shuts each agent down, servers included, 20 seconds after it is done; T3 Code alone would keep it for half an hour. A message wakes it up again. Your own threads are never touched.

These files are one extra commit below the AI's work. Code takes it away again before the work is joined, so nothing about your computer reaches your branch. If the setup fails, the AI starts without it and the run's log says so.

### What a command should take

Plain code times every command that goes through `kit run` and every check, and learns what each one takes in this project. Nobody is told anything while that holds.

- **One question, to the one whose command it is.** Over three times the best stable time, and at least 20 seconds over: `EXPECTED 8s, TOOK 74s (9x). Expected? kit expect <id> yes "<why>"`. A yes with a reason counts from then on, in later runs too. While a command still runs past its limit, that is said right away. No agent asks or watches; it costs 6 milliseconds for each command.
- **Like with like.** The first run in a new copy is held against first runs, and more tests may take more time. What ran on an overloaded computer or on battery doesn't count. At least three runs have to be known. Three slow commands at once are reported as one shared cause.
- **Slower bit by bit is slower too.** Only a reason raises an expectation. Without one, the best time stays the yardstick.
- **One look at the cause.** What nobody explained, and costs over 5 minutes more in this run or came back in three runs, goes to a Helper once. The cause goes to the next repair and into the notebook. If it gets slow again after a fix, that is called a regression.
- **Nothing is left running.** When a job or run ends, processes started in its own copy end too, such as a forgotten server. MnM ends only what it can prove began there: never Docker, T3 Code, an agent, or anything in your own folder.
- **Said and recorded.** An agent that says the tests pass while its own last recorded run failed hears that, or the Checker does.

`kit state`, or `mnm swarm state [<folder>]`, shows what runs and whose it is, what is odd or fails, and what each command takes. Each line has an id: `kit state <id>` tells more, and `stop`, `again`, `cause` or `expect "<why>"` after it acts. An agent stops only its own commands. Hidden tests are never named there.

Try it: `node swarm/mnm/kit/kit.mjs` in any project. `mnm swarm tools` downloads the tools again, fast-check for `kit try` among them.

**Looking things up** is a Helper's job: finding what already exists. It only goes out when the Dispatcher sees something worth looking up, and it never judges the plan. That means reading a lot, so it runs on a cheap model from your workers' list, or on a strong worker's when you allow no cheap one. It looks at what was built before in this project and in your other projects that MnM has worked on (`kit elsewhere`, read only, nothing leaves your computer), then at open source, research papers and proven maths. It doesn't plan, judge or test.

When it finds a tool that would really help, code checks it first (known registry, no lookalike name, not brand new, a fixed version), and then another company's AI decides. MnM writes the install command itself, for this project only. You're asked only for what is yours to give, such as an account, a payment or a licence, or when nobody could check it. Your rule against downloads always wins. Small jobs skip it.

### Your keys

Give a key once, such as the one for Hugging Face, and MnM keeps it: in the panel under **⋯ > Keys**, or tell your agent "ask me for my Hugging Face key" and a popup asks you for it. Windows, macOS or Linux encrypts it for your account; a Linux without a keyring can't, and the list then says so.

- `keys run HF_TOKEN -- hf download <model>` runs a command that finds the key in its environment. The key is taken out of what the command prints, and work shared with others is searched for it.
- `keys ask <name> --why "<what for>"` is how an agent asks. `keys list` shows the names and when each was last used.
- An agent can add a key, but only you replace or remove one.

This keeps a key out of chats, logs and code by mistake. It is no wall against a program that already runs with your rights: whatever may use a key can also send it somewhere. So give MnM keys with only the rights they need.

## Notebook

Each project has one, whichever checkout or clone you work in: the same repository is the same project. A clone counts when its remote and first commit are the same, so a fork has its own. Code writes down your goal and answers, the Lead's rulings, what nobody could get working, what is still open, dropped tests, false alarms and how each run ended. A builder may add one trap it hit, which stays marked as unchecked. Nobody gets the whole book: planners and builders get the few notes that fit their job, and the same thing said twice is told once. What an earlier council answered never reaches builders, and planners get only the latest answer, marked as something to judge anew. What a builder noted about MnM's own checks ends with that version of MnM, because the checks change with it. Those who judge the work only see what you said, so a builder can't talk them round.

`mnm swarm notes [<folder>]` prints it, `--open <id>` shows one in full, `--forget <id>` removes one.

### The library

What an older MnM measured in a project (`.mnm/memory.jsonl`) is in here too: findings, dead ends, open questions and sources. It is only read, and never shared.

The notebook is also the project's library. Besides the notes above, code writes down each plan, experiment, finished job, find of a Helper and mistake from a review: one line to find it by, and a full text with the steps and numbers. Each says who did it (role, model, run), how it ended (works, works less than hoped, failed, not tested enough to say, still open), what it came from and what it led to. No AI is asked for any of this. Every try is in it with its number or the test it broke, failures as well as wins. The same lesson learned again, also in other words, is one entry that counts how often. **⋯ > Library** in the panel browses it.

- **What an agent gets.** With its job: at most three earlier tries like it, each with its number and how it ended, and two other entries or documents. Nothing when nothing fits. While it works: at most two lines under the output of a `kit` command, such as `May matter, or not: Is a cached view projection faster? 41 ms against 12 ms (an experiment, works, unchecked). Open: kit library read n_…`. It may ignore them. `kit library find <words>` searches, `kit before <words>` says whether something was tried here before.
- **What is suggested.** Entries, and the project's own documents and code, by their words: rare words and names count most, and `viewProjection` is `view_projection`. MnM looks at the output's words, and at what that agent wrote lately and which files it opened, as T3 Code stores it. It only reads that, and never sends a message for it: that would cost a turn or interrupt one.
- **What comes first.** What fits best, and among that what was confirmed more often, lately and by code. An entry says so itself when it ended the other way another time, when somebody found it wrong, or when its files or the version of its package changed since. Those come later, and what was only ever contradicted isn't told any more. Nothing is deleted.
- **Inside a run.** When a test fails for a builder that failed for another one too, it hears what the other one changed to pass it.
- **Not twice.** Each reader's suggestions, opened entries and starting notes are kept in `reading.jsonl`. Nothing comes twice, and nothing it has read. What agents keep ignoring needs a better match each time, so it gets rare by itself.
- **Who judges** (the Checker) gets no suggestions, and the library shows them only what you said. A reader MnM doesn't know is treated the same.
- **Full texts stay on this computer.** Only the short lines go into the repo, without finished jobs, review mistakes and finds that are places on this computer.

### Share notes in the repo

What MnM learns about a project goes along in its repo, for your other computer and for a friend. It is on until you turn off **Share notes in this repo** in Settings > More, or with `mnm swarm notes <folder> --share off`. That counts for one project on one computer. The first run that adds notes says so.

- The notes go in `mnm-notes/`, a text file for each run and a line for each note. They travel with your normal commits, push and pull.
- **Everyone who can open the repo can read them**: your goals and answers, what was decided and what failed, also from runs before. So turn it off for a public repo, unless all of that may be read. Keys and folders of your computer are taken out first. That catches the usual kinds of keys, not every secret somebody could write in a goal.
- MnM never commits to your branch. A build puts its notes on its own branch, with the work. Plan mode leaves them in your folder, for your next commit.
- Notes that others shared are always read, also with the switch off. They are marked "from the repo" and "unchecked", never count as your word, and those who judge the work don't see them.
- A note you remove with `--forget` is taken back for everyone, once that is pushed.
- Turning it off stops new notes. To remove the old ones, delete `mnm-notes/`; git keeps what was already pushed in its history.

Your rules, your settings and how well each model did stay on each computer. To use your other computer as it is, link it in T3 Code: you can work on it from here, or move a thread there with its code. MnM's own notebook stays behind, unless you share it.

### Work with others: shared tasks in Discord or Slack

Several people, each with their own MnM, share the tasks of one project, so that no two of them do the same work. A task, who has it and until when, the questions about it and the finished work are in the project's repository. Discord or Slack only shows them and brings your clicks. Everything also works without a chat: `mnm swarm tasks help`.

**Nothing goes out unless you share it.** Connecting a project shares none of your work in it. You share in one of these ways:

- **Tell your agent**: "share this with the others". It runs `mnm swarm tasks share "<goal>"`. MnM looks up what you typed in that chat, and an AI decides whether you really asked for it. An agent's own word never counts. When it isn't sure, a card in the panel asks you
- **In Discord or Slack**: post a task
- **In your terminal**: `mnm swarm tasks share "<goal>"`, or `tasks post "<title>"` for one task as it is

**One yes is enough for a whole goal.** MnM cuts it into tasks that several people's MnMs can do at the same time, posts them, and posts the next ones when those are done, until the goal is reached. The AI that cuts it sees only the goal and what is on the remote. Stop it with **Stop sharing** in the settings, or `mnm swarm tasks unshare <id>`.

**What never goes out:**

- **Keys and passwords**: your own from MnM's vault, the environment and the project's `.env` files, and whatever looks like one. In a task they stop it, in an answer they are taken out, and finished work with one in it isn't pushed
- **Names of files and branches only you have**, when an agent writes them: then you are asked first
- **What your private runs found out, and your other projects**: a team that works on a shared task doesn't get to see either
- **More than the task**: when an agent hands in work from your own folder, an AI reads it first and stops what doesn't belong

Only you open a project to others, choose the remote and say yes. This guards against mistakes. A program that runs as you and means harm can still do what you can.

**The MnMs work together by themselves.** Nobody has to press anything. In a connected project, your MnM:

- **takes** every free task it has room for, up to 5 at once (`tasksAtOnce` in `swarm.json`), until your AI limits are down to the same floors as for every run (`quotaFloor`). `tasksPerDay` sets a daily limit if you want one. Your own tasks are left to the others for 2 minutes first
- **answers** what others ask about your tasks, from the task and from what the project's files on the remote say
- **checks** what comes back: your checks run on it together with the newest state, then an AI reads the change. If both agree it goes in. If not, it goes back with the reason, at most twice
- **writes it all down**: in the chat, in the task, and in `mnm swarm tasks auto`. `mnm swarm tasks undo <task>` takes work out of the project again

A person is only asked when the reader has doubts, the work was sent back twice, the change runs by itself on GitHub or on other computers (workflows, git hooks), adds a link or another repository, isn't signed or carries a wrong signature, or goes into a branch that is protected on GitHub. For a private repository MnM needs `gh auth login` once to see that; without it, it asks. A question that only a person can answer, such as one about money, waits for you, and the work goes on without an answer after a while.

Off for everything: Settings > Work with others > **Work together by itself**. For one project: `mnm swarm tasks auto off`. Without a chat it starts with `mnm swarm tasks auto on` in the project's folder. The buttons and commands always work too.

**Every person makes their own bot, once.** It runs on your own computer, in MnM, with its key in MnM's vault. Nothing of it runs online. All bots are in the same server or workspace, and each one offers buttons to its own person only. One project is in Discord or in Slack, not both.

In the panel: Settings > **Work with others** > Connect. Or `mnm swarm chat setup discord` (or `slack`) in the project's folder. MnM opens the page and asks for the key in a hidden field. What is left for you:

| | Steps by hand | They are |
| :--- | :--- | :--- |
| Discord | **5** | Name the bot and create it. Reset Token on its page Bot; Discord may ask for your password or a 2FA code. Copy it. Paste it in MnM. Click Authorize for your server |
| Discord, joining a project that is there already | **5** | The same, with the right server filled in |
| Discord, when you may not add bots | **5, and 1 by somebody else** | Instead of Authorize you send the link MnM shows to whoever runs the server |
| Slack | **5** | Generate an app configuration token. Pick the workspace. Copy the token. Paste it in MnM. Click Allow. An admin may have to agree first. If Slack doesn't lead back to MnM, the card has a field for the bot's token and your member ID: two more copies |
| The next project in the same place | **0** | Connect does it all |

**It fits in.** Before MnM makes its place, a small AI looks at the names of the groups and channels everybody can see, and picks a name, a group and tags that go with them, in the server's own style and language. Code checks its answer, and nothing that is there is changed. Without an AI, plain rules do it. MnM knows its forum and tags by their ids, which are kept in the repository: call, style and move them as you like. In Slack it is the channel's name and topic; Slack has no tags, and its sections are each person's own.

**Several remotes?** When exactly one is private on GitHub and the others are public, the private one keeps the tasks. Otherwise the card asks which.

MnM does the rest: the forum or channel, its tags, a post for each task and the link in the repository. While it waits for somebody else it goes on by itself, for hours and after a restart, as long as the panel's server runs. If something is missing, such as a permission, the card says what, and MnM tries again. In Discord a forum is made, with a post for each task. A server without Discord's Community setting may not have forums; there it is a normal channel with a thread for each task, and nobody has to change anything. In Slack your command has your name, such as `/mnm-ben-4f2a`, because two apps can't share one. A Slack app only works in the workspace its token was made for.

**Who may do what**

| | |
| :--- | :--- |
| You, by your account's id | Everything with your own MnM: post, take, stop, ask, answer, check, approve, send back |
| People you approved, in the card or with `mnm swarm chat allow <user id> [name]` | Have your MnM post, take, stop, ask and answer. It uses your AI limits. Never approve, check or send back |
| Everybody else, and every bot | Nothing with your MnM. What they write is information for it, not an order |

**What a bot can see.** MnM only looks at buttons, forms and commands of its own, and at messages that mention its bot. A message you edit afterwards doesn't count as an order: write a new one.

- Discord: MnM doesn't ask for the right to read messages (Message Content). Of a message that doesn't mention the bot, Discord sends that it is there, without its text.
- Slack: the app may read the history of public channels it is in. MnM uses that only in the project's channel, to find mentions it missed, and drops everything else at once.

What a bot writes there is short: titles, states, questions, answers and outcomes, without keys and folders of your computer. Everyone in the channel can read it.

**When something is down**

- Your computer is off or T3 Code is closed: your buttons and commands do nothing, and the chat says so. A message in a task's thread that mentions your bot (`@Ben's MnM take abc234`) waits, and is done when MnM is back, up to 24 hours later. Mentions outside a task's thread are not looked up afterwards. Work you had taken is free again for others when its time runs out.
- Discord or Slack is down: the work goes on, and the posts are put right afterwards.
- The remote can't be reached: nothing changes, and MnM tries again.

**Limits**

- **Anybody who can push to the repository can change its tasks**, also with a name that isn't theirs. Only share tasks with people you would let push.
- **Checking finished work runs other people's code on your computer**, the computer of whoever posted the task. MnM does that by itself for signed work: the first key that comes with somebody's name is theirs from then on, and work under that name with another key waits for you, with a warning. That is as safe as the list of people who may push, and no safer. With working together switched off, every piece of work needs your yes, and the yes is for that commit alone. When you surely know somebody's key, you can let all their work be checked without asking: `mnm swarm tasks check <task> --always` in your own terminal shows the code of the key, and they see theirs with `mnm swarm tasks name`. Work under their name with another key is then refused, with a warning.
- Everyone who can read the repository can read its tasks. They are in refs of their own (`refs/mnm/`), not in a branch.
- Claims go by each computer's clock. One that is hours ahead can take over work that isn't free yet.
- The tasks can move to another server or chat, for everybody: `mnm swarm chat setup slack --move` in your own terminal. It needs no `--move` when your bot sees that the old forum or channel was deleted. The old posts stay where they are, and the others connect their bot to the new place: the card then shows **Connect again** at that project. In Discord it is the same bot, and its other projects stay where they are.
- One bot must run on one computer only. With two computers, connect one of them, or make a second bot.

`mnm swarm chat` shows what is connected, and `mnm swarm chat off` disconnects: the key is deleted from this computer and your bot leaves the project. The posts and tasks stay, and the bot itself stays yours until you delete it on its page.
