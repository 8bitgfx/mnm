# Referee anchors

Documents with a known answer, for calibrating a Referee model before its verdicts are trusted (and from time to time
after). Give the Referee an anchor as if it were real work, save its reply, and score it:

```bash
python "<skill_dir>/scripts/checks.py" referee-anchor --reply reply.txt --planted noise,overclaim   # planted anchor
python "<skill_dir>/scripts/checks.py" referee-anchor --reply reply.txt --planted ""                # sound anchor
```

The planted kinds are on each anchor's first line. A model that ACCEPTs a planted anchor, misses its planted kind or
REJECTs the sound one is miscalibrated (KILL): a rubber stamp or a reflexive killer. Use at least one planted and one
sound anchor; a reviewer that only ever sees planted flaws learns that rejecting is always right.

Score several replies at once with `--batch anchors.jsonl` (one `{"reply": "r1.txt", "planted": "noise,overclaim"}`
per line). It reports the 95% interval of the pass rate: a model that passes 3 of 3 could still fail more than half the
time, so trust grows with the number of anchors, not with one clean run.

These anchors are public, so a model may have seen them. Write private ones from your own field the same way (a short
result with a known answer, the planted kinds on line 1), strip the first line before you show them, and rotate them.
