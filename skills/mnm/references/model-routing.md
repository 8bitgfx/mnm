# MnM — Model Routing

Spend reasoning where mistakes are expensive. Strong models for **Zuck**, **Socrates** and **Gordon Ramsay**; a fast model for **Euler**; no model for **Karen** (`ledger.py` alerts).

## Use a different model family for the reviewers

If the builder and the reviewers run on the same model family, they share blind spots. When the host supports cross-provider delegation, put Socrates and Gordon on a different family than Zuck. This catches more leakage, evaluation and math bugs.

## Multi-provider hosts (e.g. T3 Code)

Call `orchestrator_capabilities` once before the first `delegate_task` (or `swarm(action="models")` in native swarm mode), then map:

| Handle | Model | Effort | Why |
| :--- | :--- | :--- | :--- |
| `zuck` (Builder) | Parent session, strongest coder | Medium–High | Owns code, experiments and decisions. |
| `socrates` (Questions Only) | Strong reasoner, other family | Medium–High | Finding the flaw in a claim is the hardest reasoning job. |
| `gordon-ramsay` (Code & Math Falsifier) | Precise reasoner, other family | Medium | Leakage and math checks need precision; only runs at gates. |
| `euler` (Prior-Art Scout) | Fast mid-tier with web/code search | Low–Medium | Search and synthesis, not deep reasoning. |
| `karen` (Watchdog) | None | — | Deterministic `ledger.py` alerts. |

## Single-provider hosts

| Host | Zuck | Socrates | Gordon Ramsay | Euler |
| :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | Parent (Opus / Sonnet) | Opus | Opus or Sonnet | Sonnet or Haiku |
| **Gemini CLI / Antigravity** | Parent (Pro) | Pro | Pro | Flash |
| **Codex** | Parent | Flagship reasoning | Flagship reasoning | Mid-tier |
| **Cursor / OpenCode** | Primary | Strongest reasoning | Strongest reasoning | Fast search model |

## Forking and context rot

- Fork members from the coordinator when the host supports it, so they share the prompt cache and full context.
- Re-fork every ~5–6 iterations or after a pivot so dead-end hypotheses don't bias fresh review.
- Across providers without shared history, pass the Context Card from [council-briefs.md](./council-briefs.md).
