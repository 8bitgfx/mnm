# Host Support & Installation

MnM ships as a standard `SKILL.md` bundle with zero external Python or Node dependencies (Python 3.9+ standard library and Node 18+ built-ins only).

## One-Command Install

```bash
npx -y github:8bitgfx/mnm install
```

Pass `--agent <name>` to target a specific host, or `--agent all` to install everywhere:

| Host (`--agent`) | Destination | Notes |
| :--- | :--- | :--- |
| `claude-code` | `~/.claude/skills/mnm` | Works with Claude Code subagents & `/swarm` |
| `codex` | `~/.codex/skills/mnm` | Works with Codex subagents |
| `antigravity` | `~/.gemini/config/skills/mnm` (+ T3 Antigravity config dirs) | Auto-detects both standalone Antigravity and T3 Code Antigravity userdata |
| `gemini` | `~/.gemini/skills/mnm` | Gemini CLI skills directory |
| `cursor` | `~/.cursor/skills/mnm` | Cursor global skills directory |
| `opencode` | `~/.config/opencode/skills/mnm` | OpenCode global skills directory |

## Checking Your Environment

```bash
npx -y github:8bitgfx/mnm doctor
```

Verifies Python 3.9+, Node.js, and every detected coding-agent installation path.

## Mobile & Remote Viewing (e.g. T3 Phone Connect)

By default, `chat.py start` binds strictly to `127.0.0.1` for safety. If you are monitoring from a phone on the same trusted local network, start the viewer with `--bind 0.0.0.0`, or ask your agent to capture a live screenshot of the phone UI.
