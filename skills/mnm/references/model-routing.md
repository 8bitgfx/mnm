# Model routing

Pick a model for each role by how hard its reasoning is. Read `routing` and `scout` from `~/.mnm/config.json` (see [setup.md](./setup.md)).

## Why cross-family

A coder and a checker from the same model family share blind spots. Running the Reviewer and Questioner on a different family than the Builder catches more leaks, math bugs and hidden assumptions.

- `routing: cross-family` (default): Reviewer and Questioner use a different family than the Builder. If the host offers only one family, use `same` and tell the user once.
- `routing: same`: they use the Builder's model.

## Tiers

| Role | Tier | Effort | Why |
| :--- | :--- | :--- | :--- |
| `builder` | Flagship coder | Medium–high | Owns code, runs and the ledger. |
| `questioner` | Flagship reasoner, cross-family | High | Most value per token: finds the reframing. |
| `reviewer` | High-precision reasoner, cross-family | Medium–high | Runs only at gates; leaks hide in details. |
| `scout` | `fast`: mid-tier, escalate for deep math or cross-field synthesis. `strong`: flagship always. | Medium → high | Searching is cheap; spotting that another field solved it is not. |
| `watchdog` | None | None | `ledger.py` alarms. Never spawn a model for it. |

On hosts with several providers, list the available models first (for example `orchestrator_capabilities` in T3 Code), then map roles to them.

## Single-provider hosts

| Host | Builder | Questioner | Reviewer | Scout (fast → deep) |
| :--- | :--- | :--- | :--- | :--- |
| Claude Code | parent (`opus` / `sonnet`) | `opus` | `opus` / `sonnet` | `sonnet` → `opus` |
| Gemini CLI / Antigravity | parent (`pro`) | `pro` | `pro` | `flash` → `pro` |
| Codex | parent | flagship reasoning | flagship reasoning | mid-tier → flagship |
| Cursor / OpenCode | primary | strongest reasoning | strongest reasoning | fast → flagship |

## Forking context

Reviewers get their packet, not your context ([SKILL.md](../SKILL.md#reviewer-rules)). Fork the full context only for deep raw-log debugging where prompt caching pays off, and label your narrative there as `[UNVERIFIED INTERPRETATION]`.

## Reporting models in the chat

Pass the exact model id with `chat.py agent --model <id> --provider <provider>` and `chat.py post --source-model <id>`. The chat panel shows the provider's logo from these (Anthropic, OpenAI, Google, Mistral, Meta, xAI), and a letter badge otherwise.
