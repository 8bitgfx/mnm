"""Runs GEPA (https://github.com/gepa-ai/gepa) for evolve.mjs, which starts it through uvx with a fixed version of the package.

GEPA decides what to try next. It asks nobody itself: every score and every new text comes from evolve.mjs, one JSON object per line. That side has
the cases, the models and the budget, so no key and no model library is needed here.
"""

import json
import sys

import gepa
from gepa import EvaluationBatch

out, sys.stdout = sys.stdout, sys.stderr  # whatever GEPA prints must not get between the lines


def ask(**what):
    out.write(json.dumps(what) + "\n")
    out.flush()
    line = sys.stdin.readline()
    if not line:
        sys.exit("evolve.mjs is gone")
    return json.loads(line)


class Cases:
    propose_new_texts = None  # GEPA's own way of writing a new text

    def evaluate(self, batch, candidate, capture_traces=False):
        rows = ask(op="score", text=candidate["brief"], cases=batch)["rows"]
        return EvaluationBatch(outputs=rows, scores=[r["score"] for r in rows], trajectories=rows if capture_traces else None)

    def make_reflective_dataset(self, candidate, eval_batch, components_to_update):
        rows = [{"Inputs": r["asked"], "Generated Outputs": r["answer"], "Feedback": r["feedback"]} for r in eval_batch.trajectories]
        return {name: rows for name in components_to_update}


class Log:
    def log(self, message):
        print(message, file=sys.stderr)


job = json.loads(sys.stdin.readline())
result = gepa.optimize(
    seed_candidate={"brief": job["text"]},
    trainset=job["train"],
    valset=job["held"],
    adapter=Cases(),
    reflection_lm=lambda prompt: ask(op="write", prompt=prompt)["text"],
    reflection_prompt_template=job["template"],
    reflection_minibatch_size=job["batch"],
    # A batch without a mistake costs nothing and teaches nothing, so rounds are counted too.
    stop_callbacks=[lambda state: state.i >= job["rounds"] or not ask(op="more")["more"]],
    logger=Log(),
    seed=0,
)
out.write(json.dumps({"op": "end", "found": [{"text": c["brief"], "score": s} for c, s in zip(result.candidates, result.val_aggregate_scores)]}) + "\n")
out.flush()
