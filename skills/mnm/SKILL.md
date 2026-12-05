---
name: mnm
description: >-
  MnM: Make No Mistake. Rigorous research: math, ML, software performance, science.
  Use for any question, proof, benchmark, experiment or study where a wrong conclusion
  would be expensive. Scripts check proofs (Lean), leakage, benchmarks, power and
  significance at 0 tokens; a Scout, Reviewer and Questioner question the work.
---

# MnM: Make No Mistake

You choose how to think. MnM checks what you claim to know.

## Pick a mode and a domain

| The user has | Mode | Load |
| :--- | :--- | :--- |
| A question or plan, nothing run yet | Consult | [protocols/consult.md](./protocols/consult.md) |
| An existing paper, repo or result to explain | Appraise | [protocols/appraise.md](./protocols/appraise.md) |
| Something to prove, measure or test | Investigate | Startup below, then [iteration-loop.md](./protocols/iteration-loop.md) |

Load the domain pack that fits, or several: [ml](./domains/ml/DOMAIN.md), [math](./domains/math/DOMAIN.md), [perf](./domains/perf/DOMAIN.md) (software performance), [science](./domains/science/DOMAIN.md). With none, use the core alone. Each pack lists its rulers, usual mistakes, checks and community tools.

## Team

| Role | Prompt | When |
| :--- | :--- | :--- |
| Builder | You (the parent session) | Always: framing, work, ledger, decisions |
| Scout | [agents/scout.md](./agents/scout.md) | Start, pivots, plateaus, before deriving what may be known |
| Reviewer | [agents/reviewer.md](./agents/reviewer.md) | Gates: claimed proofs, claimed wins, changed rulers, pre-ship |
| Questioner | [agents/questioner.md](./agents/questioner.md) | Framing, claimed results, stalls; questions only |
| Watchdog | None. `ledger.py --chat-dir` posts alarms | Every logged run, 0 tokens |

Models per role: [model-routing.md](./references/model-routing.md).

## How to work

1. **Understand before solving.** State the problem, what "right" means, and what would show you are wrong.
2. **Frame it more than one way.** For a new or hard problem, or a stall, start 2 or 3 one-off Builder drafts that see only the problem statement, never your notes. Each writes a one-paragraph framing and plan. The Questioner asks where they disagree and why. Pick, merge or test cheaply; save the others with `memory.py add --kind hypothesis --tags framing`.
3. **Choose the cheapest decisive method.** Derive, look it up (Scout), simulate, or run an experiment: whichever settles the open question for the least cost. A proof or a known result can replace a run.
4. **Question until it stops paying.** Keep a line of questions going while each round produces a question whose answer would change a decision. Save chains with `memory.py add --kind question --parent <id>`. Stop when no round does, or the budget ends.
5. **Label what each claim rests on.** Measured (`discovery`, `error_slice`, `regime`), derived (`proof`, claimed until `memory.py check` with a reviewer or receipt), untested (`hypothesis`, `assumption`). Settled is never final: give `--reopen-if`, and record contradicting evidence with `--contradicts <id>`, which reopens it.
6. **Make tools you need.** Put new checks in `.mnm/tools/`. A tool prints one JSON line with a verdict; validate it on a planted error and a clean case (`checks.py custom --validate`) before it can gate. Promote tools that recur into a domain pack.

## Startup (Investigate)

0. **Config.** Read `~/.mnm/config.json`; if missing, follow [setup.md](./references/setup.md).
1. **Ledger** for anything measured repeatedly (any metric: loss, ms/op, effect size):
   ```bash
   python "<skill_dir>/scripts/ledger.py" init --file experiments.tsv --metric <name> --goal <min|max> --audit-log .mnm/audits.jsonl --resume
   ```
2. **Chat panel** unless `viewer` is `off`: `python "<skill_dir>/scripts/chat.py" start --dir .mnm --title "<goal>" --ledger experiments.tsv`. If the sandbox kills child processes, run `chat_server.py` as a daemon.
3. **Every run and message:** log runs with `--chat-dir .mnm`; show each reviewer's model with `chat.py agent --dir .mnm --who <role> --model "<id>" --provider "<p>" --status working --task "<task>"`; post reviewer summaries with `chat.py post --who <role> --model "<id>" --evidence "<proof>" --text "a || b"`; read replies with `chat.py inbox --dir .mnm --unread --ack`.

## Reviewer rules

1. **Packets, not your context.** Give each reviewer its role file, the domain pack, and `memory.py packet --dir .mnm --role <role> [--ledger experiments.tsv]`. Packets separate verified facts from `[UNVERIFIED ASSUMPTIONS]`.
2. **Two outputs.** Full reasoning (store with `memory.py add`) and a `CHAT:` summary of 1 to 3 messages split by `||`.
3. **No fixed round count.** Cross-examine while it changes decisions; record what stays open with `--kind disagreement`.
4. **Refresh packets** on pivots, stalls, repeated arguments, or a full context.

## Before any claim

Load [pre-ship.md](./protocols/pre-ship.md): the gate receipts, the scope of the claim, its mechanism, and why it matters.
