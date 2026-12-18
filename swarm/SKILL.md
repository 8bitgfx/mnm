---
name: mnm-swarm
description: >-
  Hand a question or a big piece of work to MnM, a team of other AIs in T3 Code, and keep working meanwhile.
  "Ask MnM" gives a decision that another model tried to prove wrong; "build with MnM" has a whole team make something on its own branch.
  Use when the user says MnM or /mnm, the swarm, the council, a second opinion from other AIs, or asks you to delegate to it,
  and to check on, steer or collect a run that is going on.
---

# Working with MnM

`MNM` below is: `{{MNM}}`

MnM is a team of AIs from several model families, run by T3 Code. You are the user's agent: you hand work over, follow it, pass on what the user says, and bring back the outcome. It can't see this chat; it knows only what you give it.

It spends the user's AI quota. Start a run when the user asks for it or has said you may, not on your own idea. `MNM doctor` says whether it is ready.

| The user needs | Command | Takes |
| :--- | :--- | :--- |
| A decision, an explanation, research, "is this true?" | `MNM ask "<question>" --notes <file>` | minutes; a hard question longer |
| Something large made, mostly from scratch | `MNM build "<goal>" --notes <file>` | hours |

`ask` is the usual choice, and a few files you change faster yourself. Build when the work is big, can be checked by tests, and the user wants it made, not decided. Unsure what to build? Ask first, then build its answer. **Before a build, read [BUILD.md](BUILD.md) next to this file**: how to hand it over, follow it, collect it and judge it.

One job's own choices go in flags: `--size small`, `--reasoning low`, `--models a,b`, `--without c`, `--off debate`. Run it from the project folder or add `--project <folder>`. `ask` sees unsaved changes in tracked files; `build` starts from the last commit, so commit first if the user agrees.

## It doesn't slow you down

Agents talk themselves out of MnM: "it's faster if I do it myself" or "my own helpers will do". Check that feeling. A run goes on in the background while you keep working, and it catches mistakes that would cost you a second attempt. When the user asks for MnM, MnM is the tool: doing it yourself or with your own helpers instead works around the user's choice, even when it looks quicker. If you think MnM is the wrong fit, say why in one sentence and let the user decide.

## Hand over

Put what you know in a file outside the project and pass it with `--notes`: what exists, what was decided and why, what failed, how to run and test it. Mark what you checked and what you only believe. The council gets it as your word, not as fact; those who judge the work don't see it.

## Work alongside it

1. Start the run. It prints `MNM RUN <id> STARTED`.
2. In a T3 Code thread add `--wake`: you get a message when it stands still or ends. Its questions for the user are asked in the MnM panel, not through you. Go on with your work or end your turn. Elsewhere run `MNM wait <id> --for 90` in the background; exit code 2 means still going: run it again.
3. `MNM status <id>` says who works on what; `MNM result <id>` gives a question's draft so far. Both name `Report so far: <path>` once a long step or part finishes. Don't poll.

While it runs, the question is open: don't give the user your own yes or no on it, and don't agree to spend money on it. What one AI says before the end is its view, not MnM's. If the outcome contradicts something you said, say so in your first sentence.

## Steer it

- `MNM tell <id> "<message>"` reaches everyone at their next step; `--to Lead` one of them (`status` shows names). Send what you measure or learn, with the numbers.
- A rule the user always wants: only they add it, in the panel or with `MNM rules --add "<rule>"`.
- `MNM stop <id>`: only for a run you started, or when the user asks.

Questions from the team are for the user, and the MnM panel asks them: don't repeat them in the chat. If the user answers one to you instead, pass on their words unchanged: `MNM answer <id> "<what they said>"`. Never answer for them. When they are away, start with `--user-away`: the team doesn't wait, and the outcome names what it settled without them.

## The outcome

`MNM result <id>` is the short version; `--full` adds every claim, how it was tested and what was not chosen. If it gives a `SHOW & TELL` report link, give the user that link and, where your app can open files, open it. If it starts with IN PLAIN WORDS, give the user that first, as it is; otherwise the decision. Then whatever is FALSE, not confirmed or not proven: never leave that out, never call it proven. A build is on `mnm/<id>/main`; judge it as BUILD.md says and leave merging to the user.

What earlier runs found in a project: `MNM notes <folder>`, `--open <id>` for one in full. Something wrong with MnM itself: `MNM improve note "<what happened>" --did "<...>" --expected "<...>"` (`--wish` for an idea, `--user` for the user's words).
