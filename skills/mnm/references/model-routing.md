# Model routing

MnM always runs on state-of-the-art models. A wrong review costs far more than the tokens it saves.

## Rules

1. **Use the user's frontier list.** `models.frontier` in `~/.mnm/config.json` (see [setup.md](./setup.md)) lists the user's strongest models, best first. Use the first one your host can run, unless a rule below says otherwise.
2. **No list? Ask the user.** `mnm_start` shows them a form; without one, ask in chat which models to use, best first, and save their answer with `mnm_setup`. Never choose for them, and never fall back to an older generation or a smaller tier on your own.
3. **Cheap models only where the user allowed them**, and only for bulk, low-risk work: Scout searches, collecting sources, summaries, formatting. Never for reviewing code or math, asking the Socratic Questioner's questions, or deciding. In a council the Scout runs on the first installed `models.cheap` model only when the user also set `cheap_roles: ["scout"]`; `mnm_wait` shows each role's `tier`.
4. **Cross-family review.** With `routing: cross-family`, give the Reviewer and Socratic Questioner a frontier model from a different family than the Builder's, if the frontier list or host has one. A coder and a checker from the same family share blind spots. If no other family is available, use the Builder's model and tell the user once.
5. **Unavailable model?** Say so and use the next model in the list. Don't switch silently.

## OpenCode models

`opencode:<provider>/<model>` runs a role through `opencode run --agent plan` (read-only), so any provider OpenCode can reach works, free models included. The family comes from the model name (`deepseek`, `qwen`, `glm`, `kimi`, ...), so cross-family routing still applies. Free models change often and have shared quotas: list them as cheap models, keep a frontier model first, and expect rule 5 (say so, use the next) when one is gone.

## Roles

| Role | Model | Effort |
| :--- | :--- | :--- |
| `builder` | The parent session (the user's frontier model) | High |
| `questioner` | Frontier, cross-family | High |
| `reviewer` | Frontier, cross-family | High |
| `scout` | Frontier for synthesis and math; a cheap model only for raw searching, if allowed | High for synthesis |
| `watchdog` | None. `ledger.py` alarms, never a model | none |

## Calibrating a reviewer model

A cheaper or new model in the Referee seat can be a rubber stamp (accepts everything) or a reflexive killer (rejects everything), and its replies still pass every format check. Before trusting its verdicts, and again when you change it, run it on the known-answer documents in [`anchors/`](./anchors/README.md) and score each reply with `checks.py referee-anchor`. Use planted and sound anchors both. A model that fails is not used for gating until it passes.

## Forking context

Reviewers get their packet, not your context: `mnm_council` builds it. Fork the full context only for deep raw-log debugging where prompt caching pays off, and label your narrative there as `[UNVERIFIED INTERPRETATION]`.

## Reporting models in the chat

Pass the exact model id with `chat.py agent --model <id> --provider <provider>` and `chat.py post --source-model <id>`. The panel shows the provider's logo from these (Anthropic, OpenAI, Google, Mistral, Meta, xAI), and a letter badge otherwise.
