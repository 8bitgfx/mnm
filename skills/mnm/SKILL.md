---
name: mnm
description: >-
  MnM (Make No Mistake): rigorous ML research with a small review team, for any ML work:
  planning how to build or fine-tune a model, experiments on tables, text, code or images,
  and LLM fine-tuning scored by a model judge. Scripts check leakage, near-duplicates,
  judge-vs-human agreement and significance at 0 tokens, log runs with alarms, and keep
  bias-separated memory; a Scout, Reviewer and Questioner review at set points.
---

# MnM — Make No Mistake

Scripts catch measurable mistakes for free; reviewers check the rest.

## Pick a mode

| The user has | Mode | Load |
| :--- | :--- | :--- |
| A question or plan, no runs yet | Consult: Scout + Questioner only | [protocols/consult.md](./protocols/consult.md) |
| Data and a trusted metric | Experiment: startup below | [protocols/phase0-audit.md](./protocols/phase0-audit.md) |
| Outputs judged by a model or people (generation, LLM fine-tuning) | Build the ruler, then Experiment | [protocols/metric-first.md](./protocols/metric-first.md) |

## Team

| Role | Handle | Prompt | When |
| :--- | :--- | :--- | :--- |
| Builder | `builder` | You (the parent session) | Always: code, runs, ledger, decisions |
| Scout | `scout` | [agents/scout.md](./agents/scout.md) | Phase 0, pivots, plateaus, math bottlenecks |
| Reviewer | `reviewer` | [agents/reviewer.md](./agents/reviewer.md) | Gates: Phase 0, eval/data/arch changes, `OVERFIT_GAP` / `BLOCKED` / `PROVISIONAL`, pre-ship |
| Questioner | `questioner` | [agents/questioner.md](./agents/questioner.md) | After benchmarks or claimed wins; questions only |
| Watchdog | `watchdog` | None. `ledger.py --chat-dir` posts alarms | Every logged run, 0 tokens |

Models per role: [model-routing.md](./references/model-routing.md).

## Startup

0. **Config.** Read `~/.mnm/config.json`. If it is missing, follow [references/setup.md](./references/setup.md) first.
1. **Ledger.** Create or resume it (never overwrites runs without `--force`):
   ```bash
   python "<skill_dir>/scripts/ledger.py" init --file experiments.tsv \
     --metric <metric> --goal <min|max> --budget-s <sec> --min-delta <delta> \
     --dummy-val <val> --max-gap <gap> --split-type <split> \
     --secondary-metric <sec> --audit-log .mnm/audits.jsonl --resume
   ```
2. **Chat panel.** Unless `viewer` is `off`, start it and open the printed URL as [setup.md](./references/setup.md#viewer) says:
   ```bash
   python "<skill_dir>/scripts/chat.py" start --dir .mnm --title "<goal>" --ledger experiments.tsv
   ```
   If the sandbox kills child processes, run `chat_server.py` the same way as a daemon.
3. **Every run and message.** Log runs with `--chat-dir .mnm` so the Watchdog posts alarms. Report each reviewer's model and post its summary with evidence:
   ```bash
   python "<skill_dir>/scripts/chat.py" agent --dir .mnm --who <handle> --model "<model id>" --provider "<provider>" --status working --task "<task>"
   python "<skill_dir>/scripts/chat.py" post --dir .mnm --who <handle> \
     --exp <exp> --git-sha <sha> --source-model "<model id>" --session-id <id> \
     --evidence "<proof>" --text "message 1 || message 2"
   ```
   Between runs, read user replies: `python "<skill_dir>/scripts/chat.py" inbox --dir .mnm --unread --ack`

## Reviewer rules

1. **Packets, not your context.** Give each reviewer its role file plus:
   ```bash
   python "<skill_dir>/scripts/memory.py" packet --dir .mnm --role scout|reviewer|questioner \
     --ledger experiments.tsv --audit-log .mnm/audits.jsonl [--since-exp <exp>] [--files a.py]
   ```
   The packet separates verified facts from `[UNVERIFIED ASSUMPTIONS]` and stamps `exp_id` + `git_sha`.
2. **Two outputs.** Each reviewer returns full reasoning (store it with `memory.py add`) and a `CHAT:` summary of 1–3 messages split by `||` for `chat.py post`.
3. **Two rounds, then code.** Run round 1 in parallel, allow at most one cross-examination round, then run an experiment. Record open disagreements with `memory.py add --kind disagreement`.
4. **Refresh packets** on pivots, `STALL` / `DIAGNOSTIC_DRIFT`, repeated arguments, or a full context.

## Research habits (Builder)

Apply where they change a decision (a claimed win, plateau, pivot, pre-ship), not after every run.

1. **Understand before tuning.** Before optimising a component, state its mechanism: what it computes, why that should help here, and which property of the data it relies on. A run that executes is not an explanation.
2. **Label what each claim rests on.** Record it with the matching `memory.py add --kind`: measured (`discovery`, `error_slice`), derived (`proof`), untested (`hypothesis`, `assumption`). Resolve hypotheses by experiment with `memory.py resolve`.
3. **A limit is a lead.** When a method helps in some slices and fails in others, record both with `--kind regime` and ask what the boundary says about the mechanism before dropping it.
4. **Don't re-investigate settled findings.** Search memory first (`memory.py search`); packets show settled items.
5. **Ask why it matters.** For a result that survives review, write what it reveals beyond this task and who would adopt it over what they use now. Pre-ship requires it.

## Phases

Load each when you enter it: [phase0-audit.md](./protocols/phase0-audit.md) (leakage, splits, baselines), [iteration-loop.md](./protocols/iteration-loop.md) (scale ladder, error slices, who to wake), [pre-ship.md](./protocols/pre-ship.md) (ablations, significance, written claim).
