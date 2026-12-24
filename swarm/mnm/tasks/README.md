# tasks

Work that several people share through the project's own repository: a task, who has it and until when, what came back, and whether it may go in.

- `task.mjs`: what a task is and what may happen to it. No git and no clock of its own.
- `refs.mjs`: keeps each task in a git ref of its own on the shared remote, where only one of two changes at once can win. `gitrun.mjs` runs git for the others.
- `sign.mjs` signs what this MnM hands in and tells whose key signed what. `handin.mjs`: the work comes back as a branch, is checked on this computer and goes in when that is approved. `undo` takes it out again.
- `auto.mjs`: does all of it without a person: takes, answers, checks, lets in or sends back. `asking.mjs`: its short questions to a cheap AI.
- `shares.mjs`: what the user agreed to share, and cutting such a goal into tasks. `private.mjs`: what never leaves this computer.
- `worker.mjs`: gives a taken task to MnM, keeps the claim alive meanwhile, and hands the work in.
