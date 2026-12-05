"""Plays a reviewer model for council tests: reads the prompt on stdin, answers per role.

MNM_FAKE_MODE=bad_first makes the first reply break its contract, to test the retry.
MNM_FAKE_MODE=always_bad never complies, to test REJECTED.
"""
import json
import os
import sys

prompt = sys.stdin.read()
if os.environ.get("MNM_FAKE_SLEEP"):
    import random, time
    time.sleep(random.random() * float(os.environ["MNM_FAKE_SLEEP"]))
mode = os.environ.get("MNM_FAKE_MODE", "")
retry = "previous reply was rejected" in prompt
bad = mode == "always_bad" or (mode == "bad_first" and not retry)

if "You are the Reviewer" in prompt:
    if bad:
        out = {"verdict": "KILL", "findings": [{"issue": "vibes", "evidence": "trust me"}], "chat": ["bad"]}
    else:
        out = {"verdict": "FIX_FIRST", "findings": [{"issue": "timing excludes warmup", "evidence": "bench.py:2",
                                                      "severity": "major", "falsification_test": "rerun with --warmup 3"}],
               "verified": [], "chat": ["Timing at bench.py:2 excludes warmup."]}
elif "You are the Questioner" in prompt:
    if bad:
        out = {"questions": [{"q": "Try a bigger cache."}], "chat": ["Try a bigger cache."]}
    else:
        out = {"questions": [{"q": "Does the gain survive at 10x the input size?", "targets": "claim", "parent": None}],
               "disagreements": ["The claim says 2x but only one size was measured."],
               "chat": ["Does the gain survive at 10x the input size?"]}
else:
    if bad:
        out = {"findings": [{"title": "Some paper"}], "chat": ["x"]}
    else:
        out = {"findings": [{"title": "hyperfine", "url": "https://github.com/sharkdp/hyperfine", "mechanism": "repeated timed runs",
                             "status": "EXISTS", "limits": "CLI-level only"}], "best_known": "hyperfine", "chat": ["Use of hyperfine exists."]}

print("Reasoning goes here.\n```json\n" + json.dumps(out) + "\n```")
