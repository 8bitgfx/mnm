# Pre-ship gate

Before claiming a result or shipping a model/library, pass all 5 gates:

## 1. Leave-One-Out Component Ablation

- Run explicit `--kind ablation` experiments proving which exact component beats both the strongest matched SOTA baseline and an unconstrained simple stack/calibration baseline.
- Drop every component that does not earn its keep; log eliminated parts via `memory.py add --kind falsified`.

## 2. Frozen External Validity Gate

- Freeze all design choices and hyperparameters **before** evaluating on unseen real-world datasets/tasks plus null/noise stress tests.
- Never extrapolate a universal claim from synthetic benchmarks or a single dataset.

## 3. Paired HLN Significance & Suite Honesty (`audit.py`)

Run both checks with `--audit-log .mnm/audits.jsonl`:
- **Per-task paired HLN Diebold-Mariano Student-$t$ test** (use `--hac-lag > 0` on sequential data):
  ```bash
  python "<skill_dir>/scripts/audit.py" significance --base base_loss.txt --cand cand_loss.txt --hac-lag <lag> --audit-log .mnm/audits.jsonl
  ```
- **Multi-task suite honesty check** (guards against negative mean/median gain, catastrophic single-task loss, outlier dominance `>50%`, low activation rate `<50%`, and non-significant sign tests):
  ```bash
  python "<skill_dir>/scripts/audit.py" suite-check --deltas <d1,d2,...> --audit-log .mnm/audits.jsonl
  ```
  If `verdict` is `QUALIFY_CLAIM`, scope the claim to the proven regime — never claim universality.

## 4. Written Claim & Regime-Boundary Statement

State explicitly in writing:
- Exact matched baselines beaten and exact baselines **not** beaten,
- Whether ranking/representation improved or only calibration (`CALIBRATION_ONLY`),
- Exact activation / win / tie / loss rate across unseen tasks (including nulls and worst loss),
- **Mathematical failure & OOD boundary** (e.g., interpolation vs OOD extrapolation, distribution shift, scale limits), from the `regime` entries in memory,
- **Mechanism:** why it works, and whether that rests on a measurement, a derivation, or an untested hypothesis,
- **Significance:** what the result reveals beyond this task, and who would adopt it over which existing alternative, under what conditions,
- Any remaining open disagreements from `memory.py list --status open`.

## 5. Final One-Shot Test & Sign-Off

1. Execute the quarantined one-shot test evaluation script **once**.
2. Wake the **Reviewer** with a final `memory.py packet --role reviewer` for an explicit `PASS` sign-off.
3. Print `ledger.py report --file experiments.tsv`.
4. Leave the localhost viewer running while the user reads the summary, or stop it with `python "<skill_dir>/scripts/chat.py" stop --dir .mnm`.
