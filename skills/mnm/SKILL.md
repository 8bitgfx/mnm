---
name: mnm
description: >-
  MnM (Make No Mistake): rigorous ML research with a small review team. Deterministic
  scripts check data leakage, splits, baselines and significance at 0 tokens (audit.py),
  log every run with automatic alarms (ledger.py), and keep bias-separated memory for
  reviewers (memory.py). A Scout, Reviewer and Questioner check the work at set points,
  and a local chat panel shows it all. Use for any ML experiment where a wrong number
  would be expensive: leakage, unfair baselines, one-seed wins, calibration-only gains.
---

# MnM — Make No Mistake

Scripts catch the mistakes that can be measured, for free. Reviewers read only their own role file plus a bias-separated packet, and write plain technical prose.

## Team

| Role | Handle | Prompt | When |
| :--- | :--- | :--- | :--- |
| Builder | `builder` | You (the parent session) | Always: code, runs, ledger, decisions |
| Scout | `scout` | [agents/scout.md](./agents/scout.md) | Phase 0, pivots, plateaus, math bottlenecks |
| Reviewer | `reviewer` | [agents/reviewer.md](./agents/reviewer.md) | Gates: Phase 0, eval/data/arch changes, `OVERFIT_GAP` / `BLOCKED` / `PROVISIONAL`, pre-ship |
| Questioner | `questioner` | [agents/questioner.md](./agents/questioner.md) | After benchmarks or claimed wins; questions only |
| Watchdog | `watchdog` | None. `ledger.py --chat-dir` posts alarms | Every logged run, 0 tokens |

Which model runs each role: [references/model-routing.md](./references/model-routing.md).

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
   In sandboxes that kill child processes, run `chat_server.py --dir .mnm --ledger experiments.tsv` as a daemon after writing `.mnm/meta.json`.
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
4. **Don't re-investigate settled findings.** Search memory first (`memory.py search`); packets already show settled items to every reviewer.
5. **Ask why it matters.** For a result that survives review, write what it reveals beyond this task and who would adopt it over what they use now. Pre-ship requires it.

## Phases

Load each file when you enter the phase.

- [protocols/phase0-audit.md](./protocols/phase0-audit.md): hardware, leakage and split audits, honest baselines.
- [protocols/iteration-loop.md](./protocols/iteration-loop.md): scale ladder, error slices, `INFO_GAIN`, when to wake whom.
- [protocols/pre-ship.md](./protocols/pre-ship.md): ablations, external validity, significance, written claim.
