---
name: mnm-swarm
description: >-
  Hand a question or a big piece of work to MnM, a team of other AIs in T3 Code, and keep working meanwhile.
  "Ask MnM" gives a decision that another model tried to prove wrong; "build with MnM" has a whole team make something on its own branch.
  Use when the user says MnM or /mnm, the swarm, the council, a second opinion from other AIs, or asks you to delegate to it,
  and to check on, steer or collect a run, or follow up on what it found.
---

# Working with MnM

`MNM` below is: `{{MNM}}`

MnM brings several model families together in T3 Code. It can't see this chat; it knows only what you give it. You follow the user's goal across runs and pass on what changes.

It spends the user's AI quota. Start a run when the user asks for it or has said you may, not on your own idea. `MNM doctor` says whether it is ready.

| The user needs | Command | Takes |
| :--- | :--- | :--- |
| A decision, an explanation, research, "is this true?" | `MNM ask "<question>" --notes <file>` | minutes; a hard question longer |
| Something large made, mostly from scratch | `MNM build "<goal>" --notes <file>` | hours |

`ask` is the usual choice. Build for large, testable work the user wants made. **Before a build, read [BUILD.md](BUILD.md) next to this file** for handover, checks and collection.

One job's own choices go in flags: `--size small`, `--reasoning low`, `--models a,b`, `--without c`, `--off debate`. Run it from the project folder or add `--project <folder>`. `ask` sees unsaved changes in tracked files; `build` starts from the last commit, so commit first if the user agrees.

## It doesn't slow you down

Agents talk themselves out of MnM: "it's faster if I do it myself" or "my own helpers will do". Check that feeling. A run goes on in the background while you keep working, and it catches mistakes that would cost you a second attempt. When the user asks for MnM, MnM is the tool: doing it yourself or with your own helpers instead works around the user's choice, even when it looks quicker. If you think MnM is the wrong fit, say why in one sentence and let the user decide.

## Hand over

In a file outside the project, give the user's goal and each way to succeed, this run's question, decisions and reasons, failures and how to test. Pass it with `--notes`. Mark what you checked and what you only believe. The council gets it as your word, not as fact. Those who judge the work don't see it.

## Work alongside it

1. Start the run. It prints `MNM RUN <id> STARTED`.
2. In a T3 Code thread add `--wake`: you get one short message when it ends, mid-turn if you are busy, none if `wait` or `result` showed it (and one if it stands still for good); run `MNM result <id>` for the whole of it. Its questions for the user are asked in the MnM panel, not through you. Go on with your work or end your turn. Elsewhere run `MNM wait <id> --for 90` in the background; exit code 2 means still going: run it again.
3. `MNM status <id>` says who works on what; `MNM result <id>` gives a question's draft so far. Don't poll.

While it runs, the question is open: don't give the user your own yes or no on it, and don't agree to spend money on it. What one AI says before the end is its view, not MnM's. If the outcome contradicts something you said, say so in your first sentence.

## Steer it

- While running, pass on new directions and worker results with numbers via `MNM tell <id> "<message>"`. Everyone reads it at their next step. Use `--to Lead` for one (`status` shows names).
- A rule the user always wants: only they add it, in the panel or with `MNM rules --add "<rule>"`.
- `MNM stop <id>`: only for a run you started, or when the user asks.

Questions from the team are for the user, and the MnM panel asks them: don't repeat them in the chat. If the user answers one to you instead, pass on their words unchanged: `MNM answer <id> "<what they said>"`. Never answer for them. When they are away, start with `--user-away`: the team doesn't wait, and the outcome names what it settled without them.

## The outcome

`MNM result <id>` is short. `--full` adds every claim, test and rejected option. Give IN PLAIN WORDS first, unchanged, if present. Otherwise lead with the decision. Then everything FALSE, unconfirmed or unproven: never leave it out, never call it proven. Judge a build on `mnm/<id>/main` as BUILD.md says and leave merging to the user.

Keep a negative verdict tied to what was tested. Before switching direction or finishing, check newer instructions and parallel workers against each success criterion. Keep promising leads separate from the verdict, with evidence, limits and the next check that could rule each out. Pursue the strongest within scope or say why you stopped. A late result changes only what it covers.

When the user redirects the work, check status. `tell` cannot reopen a finished run. If the user authorized continued MnM work, use `MNM ask` on the new question with updated `--notes`, including the earlier verdict and new evidence. The user needn't say MnM again. A one-off review or clarification alone gives no such permission. If unsure, ask before spending quota. Respect stops, budgets and agreed stopping rules. Stop if no useful check remains.

What earlier runs found in a project: `MNM notes <folder>`, `--open <id>` for one in full. Something wrong with MnM itself: `MNM improve note "<what happened>" --did "<...>" --expected "<...>"` (`--wish` for an idea, `--user` for the user's words).
