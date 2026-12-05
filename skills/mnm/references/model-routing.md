# MnM Model Routing & Dynamic Escalation

MnM allocates compute by reasoning difficulty instead of putting flagship tokens everywhere or under-powering critics.

## Why Cross-Family Routing Matters

When the coder and the falsifier run on the same model family, they share blind spots. Routing **Socrates** and **Gordon Ramsay** (and deep-math **Euler** calls) onto a different model family than **Zuck** raises catch rates on subtle leakage, math bugs, and hidden assumptions.

## Multi-Provider Setup (e.g. T3 Code / Multi-CLI)

Call `orchestrator_capabilities` once per thread before the first `delegate_task` (or `swarm(action="models")` in native swarm mode), then map roles by tier:

| Role | Tier | Effort | Rationale |
| :--- | :--- | :--- | :--- |
| `zuck` (**Builder**) | Flagship coder + reasoner | Medium / High | Owns code, experiments, ledger, and execution. |
| `socrates` (**Questions Only**) | Cross-family flagship reasoner | High | Highest ROI for first-principles questioning and 2×–10× reframing. |
| `gordon-ramsay` (**Code & Math Falsifier**) | Cross-family high-precision reasoner | Medium / High | Runs only at gates; leakage and math bugs hide in details. |
| `euler` (**Prior-Art Scout**) | **Dynamic:** Mid-tier (fast repo/API scouting) → **Flagship** (deep math / cross-field paper synthesis) | Medium → High | Searching is cheap; spotting that a theorem from another field solves an ML bottleneck needs strong reasoning. |
| `karen` (**Watchdog**) | **0 tokens** (`ledger.py --chat-dir`) | None | Pure Python alarms auto-posted to chat. Never spawn an LLM for Karen. |

## Single-Provider Hosts

| Host | Zuck | Socrates | Gordon Ramsay | Euler (Scout / Deep Math) | Karen |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Claude Code** | Parent (`opus` / `sonnet`) | `opus` | `opus` / `sonnet` | `sonnet` → `opus` | 0 tokens (`ledger.py`) |
| **Gemini CLI / Antigravity** | Parent (`pro`) | `inherit` (`pro`) | `inherit` (`pro`) | `flash` → `pro` | 0 tokens (`ledger.py`) |
| **Codex** | Parent | Flagship reasoning | Flagship reasoning | Mid-tier → Flagship | 0 tokens (`ledger.py`) |
| **Cursor / OpenCode** | Primary | Strongest reasoning | Strongest reasoning | Fast → Flagship | 0 tokens (`ledger.py`) |

## Context Delivery & Signal-Driven Refresh

- **Default:** Send each reviewer **only** its own `agents/<role>.md` file plus the bias-separated packet from `memory.py packet --role <role> [--since-exp <last_exp>]`.
- **Selective Forking:** Only fork coordinator context for deep raw-log debugging where prefix caching helps, and still label Zuck's narrative as `[UNVERIFIED INTERPRETATION]`.
- **Refresh Triggers:** Re-brief with a fresh packet on paradigm pivots, `STALL` / `DIAGNOSTIC_DRIFT`, repeated critic arguments, or context saturation.
