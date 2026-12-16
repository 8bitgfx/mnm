# Setup

Read when no models are set, before the first council. `mnm_start` handles most of this for you.

## Config

`~/.mnm/config.json`, written by `npx -y github:8bitgfx/mnm setup --ask`, or with the options below.

| Key | Values | Default | Meaning |
| :--- | :--- | :--- | :--- |
| `hosts` | host ids | detected hosts | Agent hosts MnM is installed for. Informational. |
| `viewer` | `browser`, `side`, `off` | `browser` | Where to show the chat panel. See [Viewer](#viewer). |
| `models.frontier` | model names, best first | `[]` | The user's strongest models. See [model-routing.md](./model-routing.md). |
| `models.cheap` | model names, or `[]` | `[]` | Cheaper models the user allows for bulk, low-risk work. Empty means frontier everywhere. |
| `cheap_roles` | `["scout"]` or `[]` | `[]` | Council roles that run on the first installed cheap model. Only the Scout may; the Reviewer, Socratic Questioner and Referee always run on frontier models. |
| `routing` | `cross-family`, `same` | `cross-family` | Reviewer and Socratic Questioner model family relative to the Builder. |
| `models.commands` | `{"name": {"argv": [...], "family": "..."}}` | none | Models run by your own command (prompt on stdin, reply on stdout), named `cmd:<name>` in the lists above: a router, a local server, a quota guard. MnM can't force such a command to be read-only, as it does with the other CLIs: name only one you trust with your files. Only the user edits this key; no MnM tool writes it. |
| `council_mode` | `full`, `lazy` | `full` | `lazy`: at `gate` and `claim` the Reviewer and the Socratic Questioner run first; the Scout and the Referee join only if one of them finds something, or in a random audit. |
| `audit_rate` | 0 to 1 | 0.15 | How often a clean lazy council runs the full team anyway, to measure what the shortcut misses. |

## If the config is missing, or `models.frontier` is empty

Stop and ask the user. Never choose models for them, and never save an empty list: MnM's scripts and the MCP server refuse to run reviews until the user has named models.

- With the MCP server, `mnm_start` asks the user itself through the host's form. If the host can't show forms, it returns `MNM_NEEDS_USER`: ask the user, then call `mnm_setup` with their exact words.
- Without it, ask in one message:
  - **Models**: "Which models should MnM's reviewers use, best first? Installed CLIs: claude, codex, gemini, opencode." Write `cli:model` when the name is ambiguous, e.g. `codex:gpt-6-luna, claude:claude-opus-5-5`; OpenCode models are `opencode:<provider>/<model>`.
  - **Cheaper models**: "Any cheaper models for searches and summaries? Say none to always use the models above." Free OpenCode models count. If they name some, ask whether the Scout may run on them (`--cheap-roles scout`).
  - **Chat panel**: `browser` (recommended) or `off`.
  - **Routing**: `cross-family` (recommended) or `same`.

  Save the answers: `npx -y github:8bitgfx/mnm setup --yes --frontier "a, b" --cheap none --viewer browser --routing cross-family`.

The user is away, or asleep? Don't wait and don't choose. Run the checks, keep the records, and write UNREVIEWED next to every result in your reply: the turn may then end without a council. Ask again when they are back, and run the councils you skipped.

Re-read the config before continuing.

## The swarm in T3 Code

When the user wants the swarm or its panel, run `npx -y github:8bitgfx/mnm swarm setup` yourself: about a minute, safe to repeat. Fix what it reports, then give the user, word for word, the steps it lists as theirs: they are T3 Code's own trust and Labs switches, so don't edit its settings files to skip them. If something is off: `npx -y github:8bitgfx/mnm swarm doctor`.

## Viewer

`mnm_start` (or `chat.py start --dir .mnm`) starts the panel and prints its URL (default `http://127.0.0.1:8765`).

- `side`: open the URL in the harness's built-in browser or preview pane. If there is none, use the system browser.
- `browser`: open it in the system browser.
- `off`: don't start it. Keep logging to `.mnm` as usual.

To open it from a phone or another machine on a trusted network, add `--bind 0.0.0.0` to the start command. It prints a link with a key for that device; whoever has the link can write as the user.
