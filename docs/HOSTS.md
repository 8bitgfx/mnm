# Hosts and Install

MnM is a `SKILL.md` bundle. Requires Python 3.9+ and Node 18+. No other dependencies.

## Install

This research skill is deprecated: `npx -y github:8bitgfx/mnm` sets up only the swarm now, and leaves an install that is already there as it is. To get the skill anyway, add `--research` to that command, or only the skill:

```bash
npx -y github:8bitgfx/mnm install
```

Installs for every detected host. Use `--agent <name>` for one host or `--agent all`.

| `--agent` | Destination |
| :--- | :--- |
| `claude-code` | `~/.claude/skills/mnm` |
| `codex` | `~/.codex/skills/mnm` |
| `antigravity` | `~/.gemini/config/skills/mnm` (plus T3 Antigravity config dirs if found) |
| `gemini` | `~/.gemini/skills/mnm` |
| `cursor` | `~/.cursor/skills/mnm` |
| `opencode` | `~/.config/opencode/skills/mnm` |

Add `--dry-run` to preview. Install prints the next steps when it finishes.

## Setup

Writes `~/.mnm/config.json`: hosts, chat panel, your frontier and cheaper models, routing.

Interactive (asks five questions, Enter accepts the default):

```bash
npx -y github:8bitgfx/mnm setup --ask
```

Non-interactive, for agents and scripts:

```bash
npx -y github:8bitgfx/mnm setup --yes
npx -y github:8bitgfx/mnm setup --yes --hosts claude-code,codex --viewer browser --frontier "claude-opus-5-5" --cheap none
```

Keys, values and defaults: [skills/mnm/references/setup.md](../skills/mnm/references/setup.md).

## Hooks only in MnM projects

`install --scoped-hooks` (or `MNM_SCOPED_HOOKS=1`) skips the guard in folders where MnM has never started, so other sessions pay nothing. The first prompt before `mnm_start` is then not recorded as your words. macOS and Linux only.

## Doctor

```bash
npx -y github:8bitgfx/mnm doctor
```

Checks Python, Node, the skill scripts, the config and each host path.

## Uninstall

```bash
npx -y github:8bitgfx/mnm uninstall --agent all
```

Removes the research skill from your agents. `~/.mnm/config.json` is kept.

```bash
npx -y github:8bitgfx/mnm swarm uninstall
```

Removes the team of AIs: the workflow, the agents' `mnm-swarm` skill, the local server and the installed copy. Your settings and runs stay in `~/.mnm`. In T3 Code, switch off View > Use Custom Frontend.

## Viewing from a phone or LAN

The chat panel binds to `127.0.0.1` only. To open it from another device on a trusted network, add `--bind 0.0.0.0`.
