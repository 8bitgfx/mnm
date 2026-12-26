# Mods

A mod adds something to MnM on your computer: a watchdog, a tracker, a screen, a button, a skill for your agents. Get one from the library with one click, or have your agent make one.

**From the library:** in the MnM panel choose **⋯ > Mods > Official library**, and **Get** beside the one you want. Or ask your agent: "Get me the mod that watches my Colab GPU".

**From anywhere else:** paste any git link or folder with a mod in it under **⋯ > Mods > From anywhere else**. MnM says that it isn't from the official library and shows what it would run. Then you click **Install**, or not.

**An agent asks for one:** when a mod would help, your agent or MnM's team can ask. A popup says what for, where it comes from and what it would run, with **Install** and **No**.

**Some need more:** a key of yours, a command or an MCP server, such as your RunPod key or the `colab` command. You see that before you install. A missing key is asked for right after, with a card in the corner, and saved once. For a command or server the mod says how to get it.

**While it is used,** a mod's screen is on MnM's main screen, beside the job, under "In use". The agents read the same numbers, press the buttons that need no yes, and can wait for something: "tell me when the training stops".

**A professional pack** goes further: on a job about its field, such as a trading strategy, the mod joins MnM's team by itself. It brings experts, rules for the work and checks that a build has to pass. The log says which mod joined and why, and its screen shows beside the job. Turn a mod off, or say "without packs" for one job (`--off packs`).

**A new one:** ask your agent: "Make a mod for MnM that shows ...". It reads `swarm mods help`, looks in the library first, and else builds the mod and offers it. Under **⋯ > Mods** look at what it would run, and click **Install**.

## Is it safe?

A mod is code that runs on your computer with your rights, like any program. MnM does not lock it in and does not read it for you. **Your click is the check.** So look at where it comes from and at the commands it would run, and only install what you would also run yourself.

What MnM does:

- Nothing of a mod runs before you say yes. An agent's `mods add` only offers it.
- The library is the one exception. What is on `main` of [mnm-mods](https://github.com/8bitgfx/mnm-mods) counts as read and approved, so an agent can install it for you without asking. Whoever merges there decides that. It never replaces a mod you have from somewhere else, or one you turned off, without your click.
- If its files change later, it stops and asks you again. An update waits too; the version you have goes on until then.
- Its own screen is shut in: no network, no files, nothing of the panel.
- Of your keys its commands are given only those it names, and none of them comes back in what it reports. That is no lock: a mod runs with your rights, so install only what you trust.
- Its commands have a time limit.
- Only you turn mods on and off or remove them, in the panel or in a terminal of your own. That keeps an agent from doing it by mistake. A program that is out to harm you, and already runs with your rights, can get around it.

Removing a mod also removes its data and its skill.

## Make one

A mod is a folder with a `mod.json`:

```json
{ "id": "disk-space", "name": "Disk space", "about": "One plain sentence", "version": "1.0.0",
  "watch": { "run": "node watch.mjs", "every": 300 },
  "panel": "panel.html",
  "skill": "skill",
  "actions": [{ "id": "clean", "label": "Clean up", "run": "node clean.mjs", "confirm": "Delete the old files?" }],
  "needs": [{ "key": "HF_TOKEN", "why": "Reads your private models", "url": "https://huggingface.co/settings/tokens" }] }
```

It needs at least one of `watch`, `panel`, `skill`, `actions` and `team`.

| | |
| :--- | :--- |
| `watch` | Runs every so many seconds, 15 or more. Its last line of output is `{"level":"ok","text":"212 GB free","data":{}}`; `level` is `ok`, `warn` or `bad`. When it turns bad or fine again, running MnM teams hear it |
| `panel` | One HTML file, shown in the panel |
| `app` | `true`: when it is opened its screen fills MnM's, scrolls by itself and brings its own buttons. Beside a job it is small (`view` in the message says which) |
| `icon` | An SVG file of at most 10 KB, shown in the lists |
| `team` | What it brings to MnM's team, see below |
| `skill` | A folder with a `SKILL.md`. Your agents have it as `mnm-mod-<id>` while the mod is on. Without one MnM writes a short one, so agents know of every mod. Its tools touch the file `.used` in the mod's data folder when an agent uses them: the mod then shows under "In use" for an hour, for any thread and without a run |
| `actions` | Buttons. `confirm` is asked first |
| `needs` | What it can't do without: a `key` (the user is asked for it), a `cli` command or an `mcp` server, each with a `why`, and `url` or `install` for how to get it. Its commands wait until all is there, and get the keys in their environment. `"optional": true`: works without it too |

### A pack for one field

```json
"team": {
  "signs": ["backtest", "sharpe ratio", "walk-forward"],
  "experts": [{ "field": "market risk", "eyes": "What they check that others forget" }],
  "rules": "team/rules.md",
  "checks": [{ "id": "honest-backtest", "why": "One line", "run": "node team/check.mjs" }]
}
```

- `signs`: 3 to 40 words or phrases in small letters. The mod joins when the goal has one of them as whole words, so take none that other work uses too. At most 3 mods join a run, those with the most signs first.
- `experts`: at most 3 fields, each with what somebody from there checks that others forget. They join the experts MnM picks itself.
- `rules`: a markdown file of at most 3 KB for the Lead, the builders and the Checker. The Questioner never sees it.
- `checks`: at most 3, for builds. Each runs in the mod's folder after every part and on the finished work, with the folder to check in `MNM_PROJECT`, for at most 60 seconds and without your keys. It ends with the same line of JSON as a watch. `bad` blocks the work, and its text says what to fix. A check that crashes, hangs or says anything else is reported as broken: it is no pass, and it blocks nothing.
- A run keeps the version of the mod it began with. Turning the mod off ends its checks at once.
- A check should only read. Git can change line ends between copies, so hash text files without `\r`.

```
mnm swarm mods library [--fresh]        what the library has
mnm swarm mods find <words>
mnm swarm mods get <id>
mnm swarm mods ask <id, or git link and id> --why "<what for>"    an agent asks you in a popup
mnm swarm mods show <id>                what it sees, for an agent; its screen then shows beside the job
mnm swarm mods wait <id> "<condition>"  ends when that is so, such as "gpus[0].mem<20": an agent hears it without looking again and again
mnm swarm mods act <id> <action>        one of its buttons, unless it asks you first
mnm swarm mods new <folder>             a working mod to start from
mnm swarm mods check <folder>           what is wrong with it, and one run of its watch and its checks
mnm swarm mods add <folder or git link> [<id>]
mnm swarm mods                          what you have
mnm swarm mods on|off|remove <id>
mnm swarm mods help                     everything, for whoever writes one
```

(`mnm` is `npx -y github:8bitgfx/mnm`.)

## Share them

Put mods in a git repo, one folder for each, at most three folders deep. Others take one with `mods add <git link> <id>`. The link starts with `https://`, `ssh://` or `git@`.

The official library is such a repo, and public. To add a mod to it, open a pull request there; whoever owns it reads every line before it goes in. Its address is `LIBRARY` in `swarm/mnm/basics/config.mjs`; `MNM_MODS_REPO` names another one for a test or a fork, and what an agent gets from there waits for your click.
