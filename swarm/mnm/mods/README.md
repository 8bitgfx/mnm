# mods

Things others made for MnM: a watchdog, a tracker, a screen, a skill. A mod is a folder with a `mod.json`. It is code that runs with the user's rights, so nothing of it runs before the user said yes, or after its files changed. What is on main in their library has that yes.

- `manifest.mjs`: reads a mod.json and says what is wrong with it. `tree.mjs`: the files of a mod, their hash, copying them.
- `source.mjs`: finds a mod in a folder or a git repo. `modlibrary.mjs`: the copy of the user's library of mods, a git repo, and getting one out of it.
- `store.mjs`: what waits, what is installed, on and off, and what the panel lists.
- `command.mjs`: runs one command of a mod. `status.mjs`: what it said last. `modwatch.mjs`: when it runs, and who hears of it. `uses.mjs`: which job uses it.
- `skills.mjs`: its skill, in the skills folders of the user's agents. `brief.mjs`: the lines for MnM's own agents, and the rules of the packs. `join.mjs`: which mods join a run as a professional pack, and the copy the run keeps. `teamcheck.mjs`: the checks they bring.
- **Not here:** the command line and the starter: `../../app/`. The guide is `docs/MODS.md`.
