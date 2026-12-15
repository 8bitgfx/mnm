---
name: mnm
description: >-
  MnM: Make No Mistake. Rigorous research: math, ML, software performance, science.
  Use for any question, proof, benchmark, experiment or study where a wrong conclusion
  would be expensive. Scripts check proofs (Lean), leakage, benchmarks, power and
  significance at 0 tokens; a Scout, Reviewer and Socratic Questioner question the work.
---

# MnM: Make No Mistake

You choose how to think. MnM checks what you claim to know.

## Pick a mode and a domain

| The user has | Mode | Load |
| :--- | :--- | :--- |
| A question or plan, nothing run yet | Consult | [protocols/consult.md](./protocols/consult.md) |
| An existing paper, repo or result to explain | Appraise | [protocols/appraise.md](./protocols/appraise.md) |
| Something to prove, measure or test | Investigate | Startup below, then [iteration-loop.md](./protocols/iteration-loop.md) |

Load the domain pack that fits, or several: [ml](./domains/ml/DOMAIN.md), [math](./domains/math/DOMAIN.md), [perf](./domains/perf/DOMAIN.md) (software performance), [science](./domains/science/DOMAIN.md), [quant](./domains/quant/DOMAIN.md) (trading, financial time series). With none, use the core alone. Each pack lists its rulers, usual mistakes, checks and community tools.

## Team

| Role | Runs | When |
| :--- | :--- | :--- |
| Builder | You (the parent session) | Always: framing, work, decisions |
| Scout, Reviewer, Socratic Questioner, Referee | `mnm_council`, on the user's models, cross-family, in parallel | The stage decides who: `framing` = Scout + Socratic Questioner; `consult` / `stall` add the Referee; `gate` adds the Reviewer; `claim` / `appraise` = all four |
| Watchdog | `ledger.py` alarms, 0 tokens | Every logged run |

Role prompts: [scout](./agents/scout.md), [reviewer](./agents/reviewer.md), [questioner](./agents/questioner.md), [referee](./agents/referee.md) (hostile peer review; its REJECT counts as KILL). Never play a reviewer yourself or hand-pick one.

## How to work

1. **Understand before solving.** State the problem, what "right" means, and what would show you are wrong.
2. **Frame it more than one way.** For a new or hard problem, or a stall, start 2 or 3 one-off Builder drafts that see only the problem statement, never your notes. Each writes a one-paragraph framing. Run `mnm_council` stage `framing` with all of them, so the Scout and Socratic Questioner ask where they disagree and why. Pick, merge or test cheaply; save the others with `memory.py add --kind hypothesis --tags framing`.
3. **Choose the cheapest decisive method.** Derive, look it up (Scout), simulate, or run an experiment: whichever settles the open question for the least cost. A proof or a known result can replace a run.
4. **Question until it stops paying.** Plan 2 to 4 rounds normally; 5+ only when the goal is unclear or answers contradict (one measured session: value fell off near five). Each round, name the one decision still open. Settle when a round only re-asks a ranking already given. Stop when no question would change it, or the budget ends. Save chains with `memory.py add --kind question --parent <id>`.
5. **Label what each claim rests on.** Measured (`discovery`, `error_slice`, `regime`), derived (`proof`, claimed until `memory.py check` with a reviewer or receipt), untested (`hypothesis`, `assumption`). A threshold or size in a final claim needs a second instance or a parameter sweep first, since one setting can hide a 10x swing. Settled is never final: give `--reopen-if`, and record contradicting evidence with `--contradicts <id>`, which reopens it.
6. **Make tools you need.** Put new checks in `.mnm/tools/`. A tool prints one JSON line with a verdict; validate it on a planted error and a clean case (`checks.py custom --validate`) before it can gate. Promote tools that recur into a domain pack.

## Using MnM (enforced)

With the `mnm` MCP server and guard hooks installed (`npx -y github:8bitgfx/mnm install`):

1. **`mnm_start`** first. It asks the user which models to use if none are set, creates `.mnm/`, opens the chat panel in their browser, and lists the packs to read.
2. **`mnm_council`** (stage + subject with exact numbers and ids), then **`mnm_wait`**. Use `gate` after work that changes data, method, ruler or proof; `claim` before reporting anything as better, faster, proved or significant. Report the verdict as given, including `KILL` / `FIX_FIRST`.
3. **`mnm_check`**, **`mnm_ledger`**, **`mnm_memory`** for checks, runs and findings. Never edit `.mnm/` by hand: receipts are hash-chained, and the guard refuses it.
4. **Answer the Socratic Questioner, don't collect questions.** Answer each with `mnm_memory answer` (with evidence; run any check that costs minutes first, and mark each number measured or guessed; "unknown, finding out costs X" or "doesn't change the decision because Y" are answers). When the answers changed something, run `mnm_council` stage `followup`: it examines them and settles each or asks one narrower question (chains stop at 3). A `claim` council and the end of the turn wait until your questions are answered. One council runs per topic: give separate lines of work their own `topic` (e.g. `speed`, `optimization`) to run them in parallel, each with its own questions. In the debate the other roles answer the questions they can settle with evidence. Put timings in the council subject, so cost questions have numbers.
5. **`mnm_ask`** asks the user in the panel (confirm, choice, text, an API key into the OS vault, models); **`mnm_reply`** answers what they wrote to you there.
6. **`mnm_status`** shows what still blocks you. The Stop hook won't let the turn end while a council runs, work is unreviewed, a verdict is unreported, or the user's panel message is unread.

Without the server, use the scripts: `council.py start --stage <s> --subject "..." --wait`, `audit.py`, `checks.py`, `ledger.py`, `memory.py`, and `chat.py start` for the panel. Never pick models yourself: if `~/.mnm/config.json` has none, ask the user ([setup.md](./references/setup.md), also for setting up the T3 Code swarm).

## The user's rules

When the user corrects you, rejects an approach or locks a choice, save it at once: `memory.py add --kind rule --who user --text "<the rule, in their words>"` (add `--global` for "always"/"never" rules that hold in every project; `memory.py retire` when they withdraw one). Answers to intent questions are `--kind decision`. Every council packet lists both, so reviewers flag work that breaks them and nobody asks again.

## Before any claim

Load [pre-ship.md](./protocols/pre-ship.md): the gate receipts, the scope of the claim, its mechanism, and why it matters.
