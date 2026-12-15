# Long runs

For training, benchmarks and sweeps that run on their own. `scripts/watchdog.py` is plain code: it costs no tokens and posts to the chat panel.

## Watch it

Start the run, then start this in the background:

```bash
python "<skill_dir>/scripts/watchdog.py" watch --dir .mnm --log train.log --pid <pid> --done "<text of the last line>" \
  --metric loss --plateau 500 --plateau-on val_loss --budget 6 --exit-on-alarm
```

| Alarm | When |
| :--- | :--- |
| Budget | Used up, or would be before the next look. Hours by default; for money or tokens add `--usage-cmd` (prints one number) and `--unit`. For a balance, `--usage-is left` |
| Blind | The budget could not be read 3 times in a row |
| Fatal, died | A fatal line in the log, or the process is gone without its `--done` text |
| Hang | The log stood still for 15 minutes (`--hang-min`) |
| Spike | The metric is NaN, or over 2x its median for 200 readings in a row |
| Plateau | The best value gained under 1% over `--plateau` readings |

- `--exit-on-alarm` ends the command at the first alarm, so you wake up. Look at the run, then start the watchdog again: it keeps the budget's count and does not repeat itself. `--fresh` starts over.
- It only warns. With `--stop-cmd "<command>"` it also ends the run, except on a hang or plateau: add `--stop-on hang,plateau`. For a rented machine the command should shut it down; with `--stop-on done` it does so after a good finish too. Ask the user before you give it one.
- A remote run: leave out `--pid` and point `--log` at a synced copy of the log.
- Your own training loop can act sooner: `SpikeGuard(rollback=<your function>)` rolls back once, then says `"fatal"`.

An alarm is a reason to look, not a result. Log the run in the ledger either way.

## Ask before a costly stage

```bash
python "<skill_dir>/scripts/watchdog.py" stage --dir .mnm --declare tiny,mid,full
python "<skill_dir>/scripts/watchdog.py" stage --dir .mnm --next full --why "8 hours, about 40 dollars" && python train.py --full
```

`--next` asks in the panel and exits non-zero until the user says yes. Only they can. A new `--declare` starts a new run, so old approvals no longer count. Mark the end with `stage --finish`.

## Side jobs on the same machine

`watchdog.py side --dir .mnm --avoid full -- python small_test.py` ends the side job (exit 3) when the main run enters that stage. Two jobs on one machine spoil both timings.
