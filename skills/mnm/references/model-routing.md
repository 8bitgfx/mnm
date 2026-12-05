# MnM Model Routing & Provider Presets

MnM uses **tiered intelligence** instead of burning flagship high-thinking tokens on every agent. Deep reasoning goes where mistakes are expensive (**Zuck**, **Socrates**, **Gordon Ramsay**); fast synthesis goes to **Einstein**; and deterministic zero-token code (`ledger.py`) handles routine checks before **Karen** ever spends a token.

## Why Cross-Family Routing Matters

When the coder and the critic run on the exact same model family, they share blind spots. Routing **Socrates** and **Gordon Ramsay** onto a different model family than **Zuck** (when your host supports multi-CLI / cross-provider delegation) measurably increases catch rates on subtle leakage, evaluation bias, and math bugs.

## Multi-Provider Setup (e.g. T3 Code / Multi-CLI)

Call `orchestrator_capabilities` once per thread before the first `delegate_task` (or `swarm(action="models")` in native swarm mode) to discover the exact model IDs configured on your machine, then map them by tier:

| Role | Tier | Effort | Rationale |
| :--- | :--- | :--- | :--- |
| `coordinator` (**Zuck**) | Flagship coder + reasoner | Medium / High | Owns code, experiments, synthesis, and final calls. |
| `socrates` (**Socrates**) | Cross-family flagship reasoner | Medium / High | Highest reasoning ROI for Pure-Questions Eudaimonia loops. |
| `gordon-ramsay` (**Gordon**) | Cross-family high-precision model | Medium | Never under-power Gordon — leakage and math audits need sharp reasoning. |
| `einstein` (**Einstein**) | Fast mid-tier synthesis model | Medium | Fast paper, community repo, and Rust/C++ framework scouting without flagship burn. |
| `karen` (**Karen**) | 0-token Python + lightweight mini | Low | Reads only a compact TSV ledger to call `PIVOT_NOW / SCALE_UP_VERIFY / SHIP_BEST / CALL_THE_MANAGER`. |

## Single-Provider Hosts

| Host | Zuck | Socrates | Gordon Ramsay | Einstein | Karen (Escalations) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | Parent (`opus` / `sonnet`) | `opus` | `opus` or `sonnet` | `sonnet` | `haiku` |
| **Gemini CLI / Antigravity** | Parent (`pro`) | `inherit` (`pro`) | `inherit` (`pro`) | `flash` | `flash-lite` |
| **Codex** | Parent | Flagship reasoning | Flagship reasoning | Mid-tier | Fast mini |
| **Cursor / OpenCode** | Primary | Strongest reasoning | Strongest reasoning | Fast coding/search | Fast mini |

## Forking & Context-Rot Rule

- When your host supports forked subagents (`fork: "coordinator"`), fork council members so they share the prompt-cache prefix and full experimental nuance.
- **Re-fork every ~5–6 iterations** (or after any paradigm pivot) so old dead-end hypotheses do not poison fresh questioning.
- When delegating across providers without shared history, pass the **Fallback Context Card** from [council-briefs.md](./council-briefs.md).
