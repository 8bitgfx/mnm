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

if "# Debate round" in prompt:
    import re
    others = [o.lower() for o in re.findall(r"## Reply from the (\w+)", prompt)]
    me = ("reviewer" if "You are the Reviewer" in prompt else "questioner" if "You are the Socratic Questioner" in prompt
          else "referee" if "You are the Referee" in prompt else "scout")
    if bad or os.environ.get("MNM_FAKE_DEBATE") == "bad":
        out = {"responses": [{"to": "nobody", "stance": "shrug", "point": ""}], "chat": ["meh"]}
    elif me == "questioner":
        out = {"responses": [{"to": others[0], "about": "the timing", "stance": "dispute",
                              "point": "Was warmup excluded in every run?", "evidence": "bench.py:2"}],
               "chat": ["Was warmup excluded in every run?"]}
    elif me == "referee":
        out = {"responses": [{"to": others[0], "about": "the speed-up", "stance": "agree", "point": "Agreed, one size is not enough."}],
               "verdict": os.environ.get("MNM_FAKE_REFEREE2", "MAJOR_REVISION"), "chat": ["Still needs a second input size."]}
    elif me == "scout":
        out = {"responses": [{"to": others[0], "about": "method", "stance": "refine", "point": "hyperfine already does warmup runs.",
                              "evidence": "https://github.com/sharkdp/hyperfine"}], "chat": ["hyperfine already handles warmup."]}
        if "# The Socratic Questioner's questions" in prompt:  # settle the first question with a source
            out["answers"] = [{"q": 1, "answer": "hyperfine reports it per input size.", "evidence": "https://github.com/sharkdp/hyperfine"}]
    else:
        out = {"responses": [{"to": others[0], "about": "warmup", "stance": "agree", "point": "Agreed, warmup matters."}],
               "verdict": os.environ.get("MNM_FAKE_VERDICT2", "FIX_FIRST"), "chat": ["Still FIX_FIRST after the debate."]}
elif "# Stage: rivals" in prompt:
    import re
    ids = list(dict.fromkeys(re.findall(r"- \[(mem_\w+)\]", prompt.split("COMPETING HYPOTHESES", 1)[-1])))[:3]
    out = {"cases": [{"hyp": h, "strongest_case": "fits the logged runs", "kill_test": "rerun with 5 seeds"} for h in ids],
           "experiments": [{"exp": "five_seeds", "text": "rerun the best config with 5 seeds", "cost_tokens": 8000,
                            "predict": {h: ("holds" if i == 0 else "vanishes") for i, h in enumerate(ids)}}],
           "chat": ["Five seeds would separate them."]}
elif "You are the Reviewer" in prompt:
    if bad:
        out = {"verdict": "KILL", "findings": [{"issue": "vibes", "evidence": "trust me"}], "chat": ["bad"]}
    else:
        out = {"verdict": "FIX_FIRST", "findings": [{"issue": "timing excludes warmup", "evidence": "bench.py:2",
                                                      "severity": "major", "falsification_test": "rerun with --warmup 3"}],
               "verified": [], "chat": ["Timing at bench.py:2 excludes warmup."]}
        if os.environ.get("MNM_FAKE_AGREE"):
            out = {"verdict": "PASS", "findings": [], "verified": [], "chat": ["Nothing to fix."]}
elif "You are the Referee" in prompt:
    kinds = ["goal_swap", "weak_baseline", "unfair_comparison", "cherry_picking", "success_theater",
             "noise", "clear_error", "not_useful", "overclaim", "slop"]
    if bad:
        out = {"verdict": "ACCEPT", "shown": "it works", "checked": [], "chat": ["Looks great!"]}
    elif os.environ.get("MNM_FAKE_AGREE"):
        out = {"verdict": "ACCEPT", "shown": "Two input sizes, five runs each, both faster than the baseline.",
               "checked": [{"kind": k, "status": "ok", "how": "read bench.py and the ledger"} for k in kinds],
               "weaknesses": [], "chat": ["Holds up."]}
    else:
        out = {"verdict": "MAJOR_REVISION", "shown": "One input size was timed once against the old version.",
               "checked": [{"kind": k, "status": "problem" if k == "noise" else "ok", "how": "read bench.py and the claim"} for k in kinds],
               "weaknesses": [{"kind": "noise", "issue": "one run per side", "severity": "major", "evidence": "bench.py:2",
                               "needed": "five runs per side with the spread"}],
               "would_change_mind": "five runs per side where the gap beats the spread", "chat": ["One run per side is not a speed-up."]}
elif "You are the Socratic Questioner" in prompt:
    if bad:
        out = {"questions": [{"q": "Try a bigger cache."}], "chat": ["Try a bigger cache."]}
    else:
        import re
        answered = re.findall(r"- \[(mem_\w+)\] Q:", prompt)
        level = os.environ.get("MNM_FAKE_LEVEL", "cost")
        out = {"questions": [{"q": "Does the gain survive at 10x the input size?", "targets": "claim", "level": level, "parent": None}],
               "disagreements": [] if os.environ.get("MNM_FAKE_AGREE") else ["The claim says 2x but only one size was measured."],
               "chat": ["Does the gain survive at 10x the input size?"]}
        if answered:  # examine the Builder's answers: follow the first up, settle the rest
            out["examined"] = [{"id": answered[0], "action": "follow_up", "why": "the answer rests on one machine"}] + [
                {"id": a, "action": "settled", "why": "a measured answer; more questions would not change the plan"} for a in answered[1:]]
            out["questions"] = [{"q": "Does the answer hold on a second machine?", "targets": "answer", "level": "detail", "parent": answered[0]}]
            if "# Stage: followup" not in prompt:  # outside a followup, one question still zooms out
                out["questions"].append({"q": "Where does the time go, and what is the floor?", "targets": "plan", "level": "cost", "parent": None})
else:
    if bad:
        out = {"findings": [{"title": "Some paper"}], "chat": ["x"]}
    else:
        out = {"findings": [{"title": "hyperfine", "url": "https://github.com/sharkdp/hyperfine", "mechanism": "repeated timed runs",
                             "status": "UNEXPLORED" if os.environ.get("MNM_FAKE_AGREE") else "EXISTS", "limits": "CLI-level only"}], "best_known": "hyperfine", "chat": ["Use of hyperfine exists."]}

print("Reasoning goes here.\n```json\n" + json.dumps(out) + "\n```")
