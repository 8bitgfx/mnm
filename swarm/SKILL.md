---
name: mnm-swarm
description: >-
  Hand a question or a big piece of work to MnM, a council of other AIs in T3 Code, and keep working meanwhile.
  "Ask MnM" gives a decision that another model tried to prove wrong; "build with MnM" has a whole team make something.
  Use when the user says MnM, the swarm, the council, a second opinion from other AIs, or asks you to delegate to it,
  and to check on, steer or collect a run that is going on.
---

# Working with MnM

`MNM` below is: `{{MNM}}`

Use `mnm-swarm` to hand a question or a build to a team; use the `mnm` skill for research you do yourself, step by step.
`MNM doctor` says in its first line whether MnM is ready and which commit is installed.

It spends the user's AI quota. Start a run when the user asks for it or has said you may, not on your own idea.

| You need | Command | Takes |
| :--- | :--- | :--- |
| A decision, an explanation, research, "is this true?" | `MNM ask "<question>" --notes <file>` | usually minutes; a question much hangs on takes longer |
| Something large made, mostly from scratch | `MNM build "<goal>" --notes <file>` | much longer |

`ask` is the usual choice. Changing a few files yourself is faster than a build. What they want different for this one job goes in flags: `--size small`, `--reasoning low`, `--models a,b`, `--without c`, `--off debate`.

## Hand over

The team can't see this conversation. Put what you know in a file outside the project and pass it with `--notes`: what is done, what was decided and why, what failed, how to run and test it, which scripts help. Mark what you checked and what you only believe. The council gets it as your word, not as fact; those who judge the work don't see it.

Run it from the project folder, or add `--project <folder>`. `ask` sees the unsaved changes in tracked files. `build` starts from the last commit, so commit first if the user agrees.

## Work alongside it

1. Start the run. It prints `MNM RUN <id> STARTED`.
2. In a T3 Code thread, start it with `--wake`: you get a message when it has a question for the user, when it stands still, and with the outcome. So go on with your own work or finish your turn. Elsewhere, run `MNM wait <id> --for 90` as a background command, with fewer minutes than your shell allows. Exit code 2 means it is still going: run it again.
3. `MNM status <id>` says who is at work right now, and `MNM result <id>` gives a question's draft so far. Don't poll them. A draft is not the answer yet.

While it runs, the question you handed over is open. Don't give the user your own yes or no on it, and don't agree to spend money on it: say that MnM is still testing it. What one AI of the council says in `status`, or anywhere before the end, is that AI's view and not MnM's: don't pass it on as "MnM thinks". If you said something earlier that the outcome contradicts, tell the user so in your first sentence. All this ends with the run: then give a clear answer, yes or no included.

Don't edit the files a build is about while it runs: its work comes on a branch of its own.

## Steer it

- `MNM tell <id> "<message>"` reaches everyone at their next step.
- `MNM tell <id> --to Lead "<message>"` talks to one of them. Whoever isn't busy answers right away. `status` shows the names.
- Something the user always wants is a rule. Only they can add one: in the panel, or with `MNM rules --add "<rule>"` in their own terminal. `MNM rules` lists them.
- What you measure or find out meanwhile goes to the team the same way, with the numbers. The Lead hears it before settling the answer.
- `MNM stop <id>` ends it. Only for a run you started, or when the user asks.

Pass on what the user wants or what you found out. Nothing you say makes the judges less strict.
Questions from the team are for the user. Ask them in their words, then pass on what they say, unchanged: `MNM answer <id> "<what they said>"`. Never answer for them. When they can't answer (asleep, away), start with `--user-away`: the team doesn't wait, and the outcome names every question it settled without them.

## Something wrong with MnM itself?

Note it: `MNM improve note "<what happened>" --did "<...>" --expected "<...>"`. For an idea add `--wish`, for what the user said about MnM add `--user`. Only about MnM, never about the user's project. It stays on this computer unless the user lets MnM send it.

## The outcome

`MNM result <id>` is the short version; `--full` adds each claim, how it was tested, what was not chosen and every step in full. When a build follows, put that in its `--notes`. If it starts with IN PLAIN WORDS, give the user that first, as it is; otherwise the decision. Then whatever is marked FALSE, not confirmed or not proven: never leave that out, and never call it proven. A build is on the branch it names; look at it with `git diff` and leave merging to the user.

What earlier runs planned, tried and found in a project: `MNM notes <folder>`, and `--open <id>` for one in full, with its numbers.
