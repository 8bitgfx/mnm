# Building with MnM

How the user's agent hands a big piece of work to MnM's team, follows it, and brings it home. `MNM` is the command in SKILL.md.

## Build, ask, or do it yourself

- **Do it yourself** when it is a few files, or you would finish before the team has read the project.
- **Ask** when the question is what to build, which way, or whether it is worth it. Its answer can become a build.
- **Build** when the work is large, mostly new, and tests can show it is done: a feature with several parts, a tool, a port, a rewrite behind an interface you can state.

A build runs for hours: a Dispatcher sizes it, the council asks the user what is unclear and settles a plan, managers split it, workers each build one part in their own copy, test writers write hidden tests from the goal, code runs the project's checks, and reviewers who built nothing look for mistakes. Small jobs skip the managers and the debate.

When the user already knows exactly what to build, step by step, `--straight` goes straight to one strong worker: no questions, no debate, no managers; the Lead writes the steps, hidden tests and one reviewer from another AI family check. Not usually the better choice: the council's questions and plan catch most mistakes before they cost hours.

## Before you start

1. The team starts from the last commit. Ask the user to commit, or commit with their OK.
2. Run the project's own tests and lint once. Write down what already fails: the team is told it isn't theirs.
3. Agree with the user on the goal in one sentence and on what "done" means. Ask them now what you would otherwise have to tell the team later.

## The notes

The goal goes on the command line, short. Everything else goes in a file outside the project, passed with `--notes`. Test writers and reviewers build their hidden tests from it, so what is vague there becomes tests that guess.

- **What exists**: the parts that matter, where they are, how to run and test them, the scripts that help.
- **The exact goal**: what the user will be able to do afterwards, with the names, files, commands and formats that must come out.
- **Acceptance tests**: how anyone can tell it is done. Commands and their expected output, numbers with their limits, which measurement counts when two could.
- **Constraints**: what must not change, what to leave alone, money and time limits, what the user never wants.
- **Decided, and why**; **tried, and what happened**. Mark what you checked and what you only believe.
- **Allowed outcomes**: "nothing to build" or "can't show it with a test, so change nothing" are fine results when they are true.

## While it runs

Start it with `--wake` in a T3 Code thread, then go on with other work or end your turn. `MNM status <id>` says who does what, and names `Report so far` once a long step or part finishes. Don't edit the files the build is about: its work comes on a branch of its own.

- A question from the team goes to the user in their words; their answer goes back with `MNM answer`, unchanged.
- Something you learn meanwhile (a measurement, a decision of the user's, a forgotten limit) goes in with `MNM tell <id> "<message>"`, with the numbers; `--to Lead` for the plan. Late changes to what counts as done cost a round of work, which is why they belong in the notes.
- Failing checks partway are normal: the team repairs and checks again. A long build is not a stuck one; `--wake` says when it stands still. A stopped build ends without an outcome or checks, so before `MNM stop` look at `status` and tell the team what is wrong instead.

## Collect and judge it

1. `MNM result <id> --full`: the Show & Tell report link (give it to the user and open it where your app can), the summary, the checks, and what is unfinished, dropped, open or unproven. These go to the user, never left out.
2. Look at the branch `mnm/<id>/main`: `git diff <your branch>...mnm/<id>/main`. Read the parts that carry the goal, not only the summary.
3. Run the acceptance tests from your notes yourself, one by one, on that branch (in a worktree, so the user's folder stays as it is). Say which passed, which failed, and what you couldn't run.
4. Tell the user plainly: what it does now, what you checked, what is still wrong. Merging and pushing are their call.

## Follow up

- A few small fixes: do them yourself on that branch, with the user's OK.
- A larger next step: once the user merged the branch or switched to it, start a new build whose notes say what the first one left open, which acceptance tests failed and what was learned.
- A problem with MnM itself (a check that judged wrongly, a role that got in the way): `MNM improve note`.
