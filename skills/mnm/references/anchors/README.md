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
