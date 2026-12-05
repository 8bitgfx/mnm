# Setup

Read once per project, before startup step 1 in [SKILL.md](../SKILL.md#startup).

## Config

`~/.mnm/config.json`, written by `npx -y github:8bitgfx/mnm setup`.

| Key | Values | Default | Meaning |
| :--- | :--- | :--- | :--- |
| `hosts` | host ids | detected hosts | Agent hosts MnM is installed for. Informational. |
| `viewer` | `side`, `browser`, `off` | `side` | Where to show the chat panel. See [Viewer](#viewer). |
| `routing` | `cross-family`, `same` | `cross-family` | Reviewer and Questioner model family. See [model-routing.md](./model-routing.md). |
| `scout` | `fast`, `strong` | `fast` | Scout model tier. See [model-routing.md](./model-routing.md). |

## If the config is missing

Do not continue silently. Either:

1. Ask the user four questions, with the default marked and "default" accepted as an answer:
   - Hosts: which agents to install for (default: the detected ones).
   - Viewer: `side` (recommended), `browser`, `off`.
   - Routing: `cross-family` (recommended), `same`.
   - Scout: `fast` (recommended), `strong`.

   Then save the answers: `npx -y github:8bitgfx/mnm setup --yes --hosts a,b --viewer side --routing cross-family --scout fast`
2. Or, if the user wants no questions or you run unattended: `npx -y github:8bitgfx/mnm setup --yes`

Re-read the config before continuing.

## Viewer

Startup step 2 in SKILL.md starts the panel and prints its URL (default `http://127.0.0.1:8765`).

- `side`: open the URL in the harness's built-in browser or preview pane. If there is none, use the system browser.
- `browser`: open it in the system browser.
- `off`: don't start it. Keep logging to `.mnm` as usual.

To open it from a phone or another machine on a trusted network, add `--bind 0.0.0.0` to the start command.
