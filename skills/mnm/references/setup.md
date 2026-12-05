# Setup

Read once per project, before startup step 1 in [SKILL.md](../SKILL.md#startup).

## Config

`~/.mnm/config.json`, written by `npx -y github:8bitgfx/mnm setup`.

| Key | Values | Default | Meaning |
| :--- | :--- | :--- | :--- |
| `hosts` | host ids | detected hosts | Agent hosts MnM is installed for. Informational. |
| `viewer` | `side`, `browser`, `off` | `side` | Where to show the chat panel. See [Viewer](#viewer). |
| `models.frontier` | model names, best first | `[]` | The user's strongest models. See [model-routing.md](./model-routing.md). |
| `models.cheap` | model names, or `[]` | `[]` | Cheaper models the user allows for bulk, low-risk work. Empty means frontier everywhere. |
| `routing` | `cross-family`, `same` | `cross-family` | Reviewer and Questioner model family relative to the Builder. |

## If the config is missing, or `models.frontier` is empty

Do not continue silently. Either:

1. Ask the user, in one message, with these options:
   - **Frontier models**: "Which are the strongest models you want MnM to use, best first? For example Opus 5.5 from the Claude CLI, Neon 4." Offer the newest models your host lists as suggestions.
   - **Cheaper models**: "Any cheaper models I may use for searches and summaries? Say none to always use frontier models."
   - **Chat panel**: `side` (recommended), `browser`, `off`.
   - **Routing**: `cross-family` (recommended), `same`.

   Save the answers: `npx -y github:8bitgfx/mnm setup --yes --frontier "a, b" --cheap "c" --viewer side --routing cross-family` (`--cheap none` for none).
2. Or, if the user wants no questions or you run unattended: `npx -y github:8bitgfx/mnm setup --yes`, then use the newest frontier model your host offers for every role.

Re-read the config before continuing.

## Viewer

Startup step 2 in SKILL.md starts the panel and prints its URL (default `http://127.0.0.1:8765`).

- `side`: open the URL in the harness's built-in browser or preview pane. If there is none, use the system browser.
- `browser`: open it in the system browser.
- `off`: don't start it. Keep logging to `.mnm` as usual.

To open it from a phone or another machine on a trusted network, add `--bind 0.0.0.0` to the start command.
