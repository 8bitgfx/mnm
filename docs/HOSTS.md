# Hosts and Install

MnM is a `SKILL.md` bundle. It needs Python 3.9+ and Node 18+, nothing else.

## Install

```bash
npx -y github:8bitgfx/mnm install
```

Auto-detects your agents. Use `--agent <name>` for one host, or `--agent all`:

| `--agent` | Destination |
| :--- | :--- |
| `claude-code` | `~/.claude/skills/mnm` |
| `codex` | `~/.codex/skills/mnm` |
| `antigravity` | `~/.gemini/config/skills/mnm` (plus T3 Antigravity config dirs if found) |
| `gemini` | `~/.gemini/skills/mnm` |
| `cursor` | `~/.cursor/skills/mnm` |
| `opencode` | `~/.config/opencode/skills/mnm` |

## Check your setup

```bash
npx -y github:8bitgfx/mnm doctor
```

Checks Python, Node and each detected agent path.

## Viewing from a phone

`chat.py start` binds to `127.0.0.1` only. To open it from a phone on the same trusted network, add `--bind 0.0.0.0`.
