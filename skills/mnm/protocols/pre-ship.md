# Before any claim

Before claiming a result, publishing it or shipping it, pass these gates. The domain pack names the receipts that apply.

## 1. Gate receipts

- The domain's gates pass in `.mnm/audits.jsonl`: ML leak checks and `judge-agreement`, `lean-check` for formal proofs, `equivalence` for performance work, validated `custom_*` tools. No latest receipt is `KILL`.
- Claimed proofs the result depends on are `checked` in memory (`memory.py list --kind proof`).
- The score comes from items nobody tuned on: `audit.py tuned-on --tuned <ids> --eval <ids>`. Tuning includes prompts, thresholds and picking the winner.
- **People will look at it** (pictures, 3D, UI, text)? Open the worst cases yourself, not the average and not your favourites. Open the ledger with `init --looked-at`; a win then needs `log --worst-look <file with the worst cases>`.

## 2. Ablate and simplify

Run explicit `--kind ablation` runs (or drop hypotheses from the proof) to show which part is needed. Drop every part that does not earn its keep and record it as `falsified`.

## 3. Frozen external check

Freeze all choices before testing on new data, new inputs, other hardware, or a held-out case. Never generalise from one dataset, one machine or one simulation setting.

## 4. Significance

Use the field's test:
- ML losses: `audit.py significance --base base.txt --cand cand.txt [--hac-lag <lag>]` (scores where higher is better: add `--goal max`), and `audit.py suite-check --deltas ...` across tasks.
- Several items per person, prompt, document or machine: `checks.py cluster-ci --data deltas.csv --value <col> --group <col>`.
- Performance: `checks.py bench-compare` with the whole CI above `1 + min_effect`.
- Studies: effect sizes with intervals, `checks.py power` for any null result, `checks.py multitest` across outcomes.

If a check says `QUALIFY_CLAIM`, scope the claim to where it holds.

## 5. Written claim

State in writing:
- What was compared against what, what was beaten and what was not.
- The narrow claim that survives, and its limits: where it fails, from the `regime` entries.
- **Mechanism:** why it works, and whether that rests on a measurement, a checked proof or an untested hypothesis.
- **Significance:** what it reveals beyond this task, and who would adopt it over what, under which conditions.
- Open disagreements and questions from `memory.py list --status open`.

## 6. Sign-off

1. Run any quarantined one-shot test **once**.
2. Run `mnm_council` stage `claim` on the written claim and report its verdict as given. `INCONCLUSIVE` means get the missing evidence or narrow the claim; it is not a pass.
3. Print `ledger.py report --file experiments.tsv` if a ledger exists.
4. Leave the chat panel running while the user reads, or stop it with `python "<skill_dir>/scripts/chat.py" stop --dir .mnm`.
