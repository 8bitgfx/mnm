#!/usr/bin/env python3
"""MnM research engine: spend tokens where they buy the most information.

Four parts, all deterministic code (models only supply estimates, which get calibrated):

  Token ledger   every council call logs its tokens (.mnm/tokens.jsonl); a project budget keeps a reserve
                 for verification, and TOKEN_DRIFT fires when councils stop producing information.
  ACH matrix     competing hypotheses x evidence (Heuer's Analysis of Competing Hypotheses). Standing null
                 hypotheses (noise, leakage, bug...) come from the domain packs. The leader is the hypothesis
                 with the FEWEST inconsistencies. Rows with 3+ inconsistencies retire on their own.
  Crucial tests  each hypothesis predicts an outcome label per proposed experiment; `pick` ranks experiments
                 by how much the leading rivals disagree, per token. `result` rates every row, scores the
                 forecasts (Brier) and flags the leader when the outcome went against it.
  VOI queue      open questions, hypotheses, assumptions and untested experiments, ranked by
                 P(changes the decision) x stakes / token cost, with 10% exploration.

  research.py hyp      --dir .mnm --text "..." [--null] [--who builder]
  research.py nulls    --dir .mnm --domain ml|math|perf|science|quant
  research.py evidence --dir .mnm --text "..." --rate mem_a=+,mem_b=- [--ref exp04|aud_x|file:line]
  research.py propose  --dir .mnm --exp E --text "what to run" --cost 20000 --predict mem_a=up,mem_b=flat
  research.py forecast --dir .mnm --exp E --who builder --outcome up --p 0.7
  research.py result   --dir .mnm --exp E --outcome up [--ref exp05]
  research.py matrix | pick | claim-check   --dir .mnm
  research.py estimate --dir .mnm --id mem_x|exp:E --p-change 0.3 --stakes 1|2|3 --cost 20000 [--who builder]
  research.py next     --dir .mnm [--n 5]
  research.py done     --dir .mnm --id mem_x|exp:E --changed yes|no
  research.py budget   --dir .mnm --set 400000 [--reserve 0.2]
  research.py tokens | calibration | value   --dir .mnm
  research.py deadends --query "words"          (every project's dead ends; global index)
Python 3.9+ stdlib only.
"""

import argparse
import hashlib
import json
import os
import random
import re
import sys
import time
from pathlib import Path
from typing import Dict, List, Optional

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))
import chain  # noqa: E402
import jsonl  # noqa: E402
import memory  # noqa: E402

RETIRE_AT = 3          # inconsistencies that retire a hypothesis
TOP_K = 3              # rivals that count when picking a crucial experiment
EXPLORE = float(os.environ.get("MNM_EXPLORE", "0.1"))
DEFAULT_EST = {"p_change": 0.3, "stakes": 1.0, "cost": 20000.0}
INFO_KINDS = ("discovery", "falsified", "deadend", "proof", "regime", "error_slice")

# Standing rivals per domain: a claim does not pass while one of these has no evidence against it.
NULLS = {
    "ml": ["The gain is noise: seed or split variance explains it",
           "Leakage: information from the target or the test set reaches training",
           "A bug in the metric or the evaluation code produces the number"],
    "perf": ["The speed-up is noise: run-to-run variance explains it",
             "The benchmark measures something else (warm-up, caching, I/O) than the change",
             "The faster version computes a different (wrong) result"],
    "quant": ["The edge is noise or multiple-testing luck (deflated Sharpe near zero)",
              "Lookahead: the strategy uses information not available at decision time",
              "Costs, slippage or survivorship bias erase the edge"],
    "science": ["Chance: the effect is within sampling noise",
                "A confounder explains the association",
                "Measurement or selection bias produces the effect"],
    "math": ["A step in the argument is wrong or assumes the conclusion",
             "The statement is false: a counterexample exists"],
}


def now() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def home() -> Path:
    """Where cross-project files live: next to the user's config (as the global rules do)."""
    return Path(os.environ.get("MNM_CONFIG") or Path.home() / ".mnm" / "config.json").parent


def rfile(state_dir: Path) -> Path:
    return state_dir / "research.jsonl"


def tfile(state_dir: Path) -> Path:
    return state_dir / "tokens.jsonl"


def _rid(prefix: str, *parts) -> str:
    return prefix + hashlib.blake2b("|".join(map(str, parts + (time.time(),))).encode(), digest_size=5).hexdigest()


def _home_append(name: str, rec: dict) -> None:
    """One line in a cross-project file. These are statistics: a full disk or a busy lock must not break the work."""
    try:
        home().mkdir(parents=True, exist_ok=True)
        jsonl.append(home() / name, [dict(rec, ts=now())])
    except OSError:
        pass


def _cost(x) -> float:
    x = float(x)
    if not 0 < x < float("inf"):
        raise ValueError("the cost must be a positive number of tokens")
    return x


def _append(state_dir: Path, rec: dict) -> dict:
    rec = dict(rec, ts=now())
    state_dir.mkdir(parents=True, exist_ok=True)
    chain.append(rfile(state_dir), [rec])
    return rec


# ---------------------------------------------------------------- token ledger

def record_tokens(state_dir: Path, **rec) -> None:
    """One model call. in/out/cached are token counts; est=True when the CLI gave no usage and chars/4 was used."""
    try:
        state_dir.mkdir(parents=True, exist_ok=True)
        jsonl.append(tfile(state_dir), [dict(rec, ts=now())])
    except OSError:
        pass  # accounting must never break a review


def _meta(state_dir: Path) -> dict:
    try:
        return json.loads((state_dir / "project.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def set_budget(state_dir: Path, budget: int, reserve: float = 0.2) -> dict:
    if budget < 0 or not 0 <= reserve < 1:
        raise ValueError("the budget is 0 (none) or more tokens, the reserve a share from 0 up to 1")
    f = state_dir / "project.json"
    meta = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}  # unreadable: stop, never overwrite it
    meta.update(token_budget=budget, token_reserve=reserve)
    state_dir.mkdir(parents=True, exist_ok=True)
    tmp = f.with_name(f"project.{os.getpid()}.tmp")
    tmp.write_text(json.dumps(meta, indent=2), encoding="utf-8")
    os.replace(tmp, f)
    return budget_state(state_dir)


def spent(state_dir: Path) -> int:
    return sum(int(r.get("in", 0)) + int(r.get("out", 0)) for r in jsonl.read(tfile(state_dir)))


def budget_state(state_dir: Path) -> dict:
    m = _meta(state_dir)
    b = int(m.get("token_budget") or 0)
    s = spent(state_dir)
    reserve = float(m.get("token_reserve", 0.2))
    return {"budget": b, "spent": s, "reserve": reserve, "left": max(0, b - s) if b else None,
            "work_left": max(0, int(b * (1 - reserve)) - s) if b else None,
            "verification_only": bool(b) and s >= b * (1 - reserve), "exhausted": bool(b) and s >= b}


VERIFY_STAGES = ("gate", "claim", "followup")


def budget_block(state_dir: Path, stage: str) -> Optional[str]:
    """Why a council may not start under the budget, or None. The reserve is kept for checking the work."""
    st = budget_state(state_dir)
    if not st["budget"]:
        return None
    if st["exhausted"]:
        return (f"Token budget used up ({st['spent']} of {st['budget']}). Report what is verified and what is not; "
                "ask the user before spending more.")
    if st["verification_only"] and stage not in VERIFY_STAGES:
        return (f"Only the verification reserve is left ({st['left']} tokens of {st['budget']}). Stage {stage} would spend "
                "it on new work: run gate or claim on what you have instead.")
    return None


def drift(state_dir: Path, window: int = 3) -> Optional[str]:
    """TOKEN_DRIFT: the last `window` finished councils spent tokens, and neither they nor the work up to the next
    council added information (a discovery, falsification, checked proof, resolved item or experiment result)."""
    jobs = []
    for p in sorted((state_dir / "council").glob("c_*.json")):
        try:
            j = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if j.get("status") == "done" and j.get("stage") != "chat":
            jobs.append(j)
    jobs.sort(key=lambda j: j.get("started", ""))
    if len(jobs) < window:
        return None
    entries = memory.load_entries(state_dir)
    results = [r for r in jsonl.read(rfile(state_dir)) if r.get("op") == "result"]
    toks = jsonl.read(tfile(state_dir))
    dry = 0
    for j, nxt in zip(jobs[-window:], jobs[-window:][1:] + [{}]):
        t0, t1 = j.get("started", ""), nxt.get("started") or "9"
        gained = [e for e in entries if t0 <= e.get("timestamp_utc", "") <= t1 + "~" and (
            e.get("kind") in INFO_KINDS or e.get("status") in ("resolved", "checked"))]
        gained += [r for r in results if t0 <= r.get("ts", "") <= t1 + "~"]
        used = sum(int(r.get("in", 0)) + int(r.get("out", 0)) for r in toks if r.get("job") == j.get("job"))
        if not gained and used:
            dry += 1
    if dry == window:
        return (f"TOKEN_DRIFT: the last {window} councils spent tokens and recorded no new information. Pick the next "
                "item with `research.py next`, run a crucial experiment (`research.py pick`), or reframe.")
    return None


def token_summary(state_dir: Path) -> dict:
    rows = jsonl.read(tfile(state_dir))
    by: Dict[str, int] = {}
    for r in rows:
        k = f"{r.get('stage', '?')}/{r.get('role', '?')}"
        by[k] = by.get(k, 0) + int(r.get("in", 0)) + int(r.get("out", 0))
    out = dict(budget_state(state_dir), calls=len(rows), estimated=sum(1 for r in rows if r.get("est")),
               cached=sum(int(r.get("cached", 0)) for r in rows), by_stage_role=dict(sorted(by.items(), key=lambda kv: -kv[1])))
    d = drift(state_dir)
    if d:
        out["alarm"] = d
    return out


# ---------------------------------------------------------------- ACH matrix

def _hyps(state_dir: Path) -> List[dict]:
    ids = {r["hyp"]: r for r in jsonl.read(rfile(state_dir)) if r.get("op") == "hyp"}
    out = []
    for e in memory.load_entries(state_dir):
        if e["id"] in ids:
            out.append(dict(e, null=ids[e["id"]].get("null", False)))
    return out


def add_hyp(state_dir: Path, text: str, null: bool = False, who: str = "builder") -> str:
    e = memory.add_entry(state_dir, "hypothesis", who, text, tags="ach" + (",null" if null else ""))
    _append(state_dir, {"op": "hyp", "hyp": e["id"], "null": null})
    return e["id"]


def add_nulls(state_dir: Path, domain: str) -> List[str]:
    have = {memory.norm(h["text"]) for h in _hyps(state_dir)}
    return [add_hyp(state_dir, t, null=True) for t in NULLS.get(domain, []) if memory.norm(t) not in have]


def _cells(state_dir: Path) -> Dict[str, Dict[str, str]]:
    """hyp -> evidence id -> '+', '-' or '0'."""
    out: Dict[str, Dict[str, str]] = {}
    for r in jsonl.read(rfile(state_dir)):
        if r.get("op") == "evidence":
            for h, v in (r.get("cells") or {}).items():
                out.setdefault(h, {})[r["id"]] = v
    return out


def parse_rates(s: str) -> Dict[str, str]:
    out = {}
    for part in filter(None, (x.strip() for x in s.split(","))):
        h, _, v = part.partition("=")
        v = {"+": "+", "-": "-", "0": "0", "consistent": "+", "inconsistent": "-", "neutral": "0"}.get(v.strip())
        if not h.strip() or not v:
            raise ValueError(f"rate each hypothesis as id=+, id=- or id=0, not '{part}'")
        out[h.strip()] = v
    return out


def add_evidence(state_dir: Path, text: str, cells: Dict[str, str], ref: str = "", who: str = "builder") -> dict:
    live = {h["id"] for h in _hyps(state_dir)}
    unknown = [h for h in cells if h not in live]
    if unknown:
        raise LookupError(f"not hypotheses in the matrix: {', '.join(unknown)} (add them with research.py hyp)")
    rec = _append(state_dir, {"op": "evidence", "id": _rid("ev_", text), "text": text.strip(), "cells": cells, "ref": ref, "who": who})
    _auto_retire(state_dir)
    return rec


def matrix(state_dir: Path) -> dict:
    hyps = [h for h in _hyps(state_dir) if h.get("status") not in ("resolved", "retired")]
    cells = _cells(state_dir)
    ev = [r for r in jsonl.read(rfile(state_dir)) if r.get("op") == "evidence"]
    rows = []
    for h in hyps:
        c = cells.get(h["id"], {})
        rows.append({"id": h["id"], "text": h["text"], "null": h.get("null", False), "status": h.get("status"),
                     "inconsistent": sum(1 for v in c.values() if v == "-"), "consistent": sum(1 for v in c.values() if v == "+")})
    rows.sort(key=lambda r: (r["inconsistent"], -r["consistent"]))
    diagnostic = [e["id"] for e in ev if len({(e.get("cells") or {}).get(h["id"], "0") for h in hyps}) > 1]
    return {"leader": rows[0]["id"] if rows else None, "rows": rows,
            "evidence": len(ev), "diagnostic": diagnostic, "non_diagnostic": [e["id"] for e in ev if e["id"] not in diagnostic]}


def _auto_retire(state_dir: Path) -> List[str]:
    out = []
    for r in matrix(state_dir)["rows"]:
        if r["inconsistent"] >= RETIRE_AT:
            memory.append_op(state_dir, {"op": "resolve", "id": r["id"], "by_exp": "",
                                         "outcome": f"retired by the ACH matrix: {r['inconsistent']} pieces of evidence against it",
                                         "by": "council"})
            out.append(r["id"])
    return out


def claim_check(state_dir: Path) -> List[str]:
    """Null hypotheses still standing with no evidence against them. Empty = the claim may go to council."""
    return [f"{r['id']}: {r['text']}" for r in matrix(state_dir)["rows"] if r["null"] and r["inconsistent"] == 0]


def _experiments(state_dir: Path) -> Dict[str, dict]:
    ex: Dict[str, dict] = {}
    for r in jsonl.read(rfile(state_dir)):
        if r.get("op") == "propose":
            ex[r["exp"]] = {"exp": r["exp"], "text": r.get("text", ""), "cost": float(r.get("cost") or DEFAULT_EST["cost"]),
                            "predict": dict(r.get("predict") or {}), "forecasts": [], "result": None}
        elif r.get("op") == "predict" and r.get("exp") in ex:
            ex[r["exp"]]["predict"][r["hyp"]] = r["outcome"]
        elif r.get("op") == "forecast" and r.get("exp") in ex:
            ex[r["exp"]]["forecasts"].append(r)
        elif r.get("op") == "result" and r.get("exp") in ex:
            ex[r["exp"]]["result"] = r["outcome"]
    return ex


def _check_open(state_dir: Path, exp: str, predict: Dict[str, str]) -> None:
    """Predictions come before the result, and only for rows that exist: a wrong id would fail when the result is rated."""
    if (_experiments(state_dir).get(exp) or {}).get("result") is not None:
        raise ValueError(f"{exp} already has a result; give a new run a new name")
    unknown = sorted(set(predict) - {h["id"] for h in _hyps(state_dir)})
    if unknown:
        raise LookupError(f"not hypotheses in the matrix: {', '.join(unknown)} (add them with research.py hyp)")


def propose(state_dir: Path, exp: str, text: str, cost: float, predict: Dict[str, str]) -> dict:
    _check_open(state_dir, exp, predict)
    return _append(state_dir, {"op": "propose", "exp": exp, "text": text, "cost": _cost(cost), "predict": predict})


def predict(state_dir: Path, exp: str, hyp: str, outcome: str) -> dict:
    if exp not in _experiments(state_dir):
        raise LookupError(f"no proposed experiment {exp}")
    _check_open(state_dir, exp, {hyp: outcome})
    return _append(state_dir, {"op": "predict", "exp": exp, "hyp": hyp, "outcome": outcome})


def disagreement(preds: Dict[str, str], rivals: List[str]) -> float:
    """0 when the rivals predict the same outcome (the run can't separate them), up to 1 when they all differ."""
    said = [preds[h] for h in rivals if h in preds]
    if len(said) < 2:
        return 0.0
    top = max(said.count(o) for o in set(said))
    return (1 - top / len(said)) * len(said) / max(2, len(rivals))


def pick(state_dir: Path) -> List[dict]:
    m = matrix(state_dir)
    rivals = [r["id"] for r in m["rows"][:TOP_K]]
    out = []
    for e in _experiments(state_dir).values():
        if e["result"] is not None:
            continue
        d = disagreement(e["predict"], rivals)
        out.append({"exp": e["exp"], "text": e["text"], "cost": e["cost"], "disagreement": round(d, 3),
                    "score": round(d / max(e["cost"], 1) * 1e4, 4)})
    return sorted(out, key=lambda x: -x["score"])


def forecast(state_dir: Path, exp: str, who: str, outcome: str, p: float) -> dict:
    if exp not in _experiments(state_dir):
        raise LookupError(f"no proposed experiment {exp}")
    if _experiments(state_dir)[exp]["result"] is not None:
        raise ValueError("the result is already in; forecasts are made before the run")
    return _append(state_dir, {"op": "forecast", "exp": exp, "who": who, "outcome": outcome, "p": max(0.0, min(1.0, p))})


def result(state_dir: Path, exp: str, outcome: str, ref: str = "") -> dict:
    ex = _experiments(state_dir)
    if exp not in ex:
        raise LookupError(f"no proposed experiment {exp}")
    e = ex[exp]
    if e["result"] is not None:  # rated twice, one run would count as two pieces of evidence
        raise ValueError(f"{exp} already has a result ({e['result']}); give a repeat run a new name")
    leader = matrix(state_dir)["leader"]
    _append(state_dir, {"op": "result", "exp": exp, "outcome": outcome, "ref": ref})
    cells = {h: ("+" if o == outcome else "-") for h, o in e["predict"].items()}
    out = {"exp": exp, "outcome": outcome, "rated": cells}
    if cells:
        add_evidence(state_dir, f"{exp}: outcome {outcome} ({e['text']})", cells, ref or exp, "council")
    briers = []
    for f in e["forecasts"]:
        b = (f["p"] - (1.0 if f["outcome"] == outcome else 0.0)) ** 2
        briers.append({"who": f["who"], "brier": round(b, 4)})
        _home_append("calibration.jsonl", {"who": f["who"], "brier": b, "kind": "forecast"})
    out["brier"] = briers
    if leader and cells.get(leader) == "-":  # the run went against the favourite: say so loudly
        out["leader_contradicted"] = leader
    out["new_leader"] = matrix(state_dir)["leader"]
    return out


# ---------------------------------------------------------------- VOI queue

def _estimates(state_dir: Path) -> Dict[str, dict]:
    return {r["id"]: r for r in jsonl.read(rfile(state_dir)) if r.get("op") == "estimate"}


def estimate(state_dir: Path, item: str, p_change: float, stakes: float, cost: float, who: str = "builder") -> dict:
    return _append(state_dir, {"op": "estimate", "id": item, "p_change": max(0.0, min(1.0, p_change)),
                               "stakes": max(1.0, min(3.0, stakes)), "cost": max(100.0, _cost(cost)), "who": who,
                               "spent_at": spent(state_dir)})


def calibration(who: Optional[str] = None) -> dict:
    """Per estimator: how often its 'changes the decision' came true vs what it predicted, and real vs estimated
    cost. The factors correct its future estimates (clamped to 0.25..4)."""
    rows = [r for r in jsonl.read(home() / "calibration.jsonl") if r.get("kind") == "voi" and (who is None or r.get("who") == who)]
    by: Dict[str, dict] = {}
    for r in rows:
        b = by.setdefault(r["who"], {"n": 0, "p": 0.0, "hit": 0, "est_cost": 0.0, "real_cost": 0.0})
        b["n"] += 1
        b["p"] += r["p_change"]
        b["hit"] += 1 if r["changed"] else 0
        b["est_cost"] += r["est_cost"]
        b["real_cost"] += r["real_cost"]
    out = {}
    for w, b in by.items():
        clamp = lambda x: max(0.25, min(4.0, x))
        out[w] = {"n": b["n"], "p_factor": clamp((b["hit"] + 1) / (b["p"] + 1)) if b["n"] >= 3 else 1.0,
                  "cost_factor": clamp((b["real_cost"] + 1) / (b["est_cost"] + 1)) if b["n"] >= 3 else 1.0}
    fc = [r for r in jsonl.read(home() / "calibration.jsonl") if r.get("kind") == "forecast" and (who is None or r.get("who") == who)]
    for r in fc:
        o = out.setdefault(r["who"], {"n": 0, "p_factor": 1.0, "cost_factor": 1.0})
        o.setdefault("brier_n", 0)
        o["brier_n"] += 1
        o["brier"] = round(((o.get("brier", 0.0) * (o["brier_n"] - 1)) + r["brier"]) / o["brier_n"], 4)
    return out


def queue(state_dir: Path, n: int = 5, rng: Optional[random.Random] = None) -> List[dict]:
    rng = rng or random.Random()
    est = _estimates(state_dir)
    cal = calibration()
    items = [{"id": e["id"], "kind": e["kind"], "text": e["text"]} for e in memory.load_entries(state_dir)
             if e.get("kind") in memory.OPEN_KINDS and e.get("status") == "open"]
    items += [{"id": f"exp:{x['exp']}", "kind": "experiment", "text": x["text"], "cost": x["cost"],
               "disagreement": x["disagreement"]} for x in pick(state_dir)]
    done = {r["id"] for r in jsonl.read(rfile(state_dir)) if r.get("op") == "done"}
    out = []
    for it in items:
        if it["id"] in done:
            continue
        e = est.get(it["id"])
        p = e["p_change"] if e else (max(DEFAULT_EST["p_change"], it.get("disagreement", 0)) if it["kind"] == "experiment" else DEFAULT_EST["p_change"])
        stakes = e["stakes"] if e else DEFAULT_EST["stakes"]
        cost = e["cost"] if e else it.get("cost", DEFAULT_EST["cost"])
        c = cal.get(e["who"] if e else "", {})
        p, cost = min(1.0, p * c.get("p_factor", 1.0)), cost * c.get("cost_factor", 1.0)
        out.append(dict(it, p_change=round(p, 3), stakes=stakes, cost=int(cost), estimated=bool(e),
                        voi=round(p * stakes / max(cost, 1) * 1e4, 4)))
    out.sort(key=lambda x: -x["voi"])
    if len(out) > n and rng.random() < EXPLORE:  # a badly estimated item would otherwise never run
        pickd = out.pop(rng.randrange(n, len(out)))
        out.insert(0, dict(pickd, explore=True))
    return out[:n]


def done(state_dir: Path, item: str, changed: bool) -> dict:
    e = _estimates(state_dir).get(item)
    real = spent(state_dir) - int(e["spent_at"]) if e else 0
    rec = _append(state_dir, {"op": "done", "id": item, "changed": changed, "real_cost": real})
    if e:
        _home_append("calibration.jsonl", {"kind": "voi", "who": e["who"], "p_change": e["p_change"],
                                           "changed": changed, "est_cost": e["cost"], "real_cost": real})
    return rec


# ---------------------------------------------------------------- cross-project memory

def check_value_record(role: str, domains: List[str], material: bool, tokens: int) -> None:
    _home_append("check_value.jsonl", {"role": role, "domains": domains or ["core"], "material": material, "tokens": tokens})


def check_value(domain: Optional[str] = None) -> Dict[str, dict]:
    by: Dict[str, dict] = {}
    for r in jsonl.read(home() / "check_value.jsonl"):
        if domain and domain not in (r.get("domains") or []):
            continue
        b = by.setdefault(r["role"], {"n": 0, "material": 0, "tokens": 0})
        b["n"] += 1
        b["material"] += 1 if r.get("material") else 0
        b["tokens"] += int(r.get("tokens") or 0)
    for b in by.values():
        b["rate"] = round(b["material"] / b["n"], 3)
        b["per_10k"] = round(b["material"] / max(b["tokens"], 1) * 1e4, 4)
    return by


def deadend_record(project: str, kind: str, text: str, why: str = "") -> None:
    _home_append("deadends.jsonl", {"project": project, "kind": kind, "text": text[:1000], "why": why[:500]})


def deadends(query: str, limit: int = 10) -> List[dict]:
    q = memory.words(query)
    scored = []
    for r in jsonl.read(home() / "deadends.jsonl"):
        s = len(q & memory.words(r.get("text", "") + " " + r.get("why", "")))
        if s:
            scored.append((s, r))
    return [r for _, r in sorted(scored, key=lambda x: -x[0])[:limit]]


# ---------------------------------------------------------------- packet section

def packet_lines(state_dir: Path, role: str) -> List[str]:
    """ACH matrix and the top of the queue, for council packets. Non-diagnostic evidence is left out."""
    m = matrix(state_dir)
    if not m["rows"]:
        return []
    lines = ["\n## COMPETING HYPOTHESES (ACH: FEWEST INCONSISTENCIES LEADS; NULL = STANDING RIVAL)"]
    for r in m["rows"][:7]:
        lines.append(f"- [{r['id']}]{' NULL' if r['null'] else ''} -{r['inconsistent']}/+{r['consistent']}: {r['text'][:200]}")
    picks = pick(state_dir)[:3]
    if picks and role in ("questioner", "scout", "builder"):
        lines.append("Crucial experiments (rivals disagree most per token): " +
                     "; ".join(f"{p['exp']} (disagreement {p['disagreement']}, ~{int(p['cost'])} tok)" for p in picks))
    if m["non_diagnostic"]:
        lines.append(f"({len(m['non_diagnostic'])} evidence items fit every hypothesis and are left out: they decide nothing.)")
    return lines


# ---------------------------------------------------------------- CLI

def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)

    def sp(name, **kw):
        s = sub.add_parser(name, **kw)
        s.add_argument("--dir", default=".mnm")
        return s
    s = sp("hyp"); s.add_argument("--text", required=True); s.add_argument("--null", action="store_true"); s.add_argument("--who", default="builder")
    s = sp("nulls"); s.add_argument("--domain", required=True, choices=sorted(NULLS))
    s = sp("evidence"); s.add_argument("--text", required=True); s.add_argument("--rate", required=True); s.add_argument("--ref", default="")
    s = sp("propose"); s.add_argument("--exp", required=True); s.add_argument("--text", required=True)
    s.add_argument("--cost", type=float, default=DEFAULT_EST["cost"]); s.add_argument("--predict", default="", help="mem_a=up,mem_b=flat")
    s = sp("predict"); s.add_argument("--exp", required=True); s.add_argument("--hyp", required=True); s.add_argument("--outcome", required=True)
    s = sp("forecast"); s.add_argument("--exp", required=True); s.add_argument("--who", default="builder")
    s.add_argument("--outcome", required=True); s.add_argument("--p", type=float, required=True)
    s = sp("result"); s.add_argument("--exp", required=True); s.add_argument("--outcome", required=True); s.add_argument("--ref", default="")
    sp("matrix"); sp("pick"); sp("claim-check"); sp("tokens"); sp("calibration")
    s = sp("value"); s.add_argument("--domain", default=None)
    s = sp("estimate"); s.add_argument("--id", required=True); s.add_argument("--p-change", type=float, required=True)
    s.add_argument("--stakes", type=float, default=1.0); s.add_argument("--cost", type=float, required=True); s.add_argument("--who", default="builder")
    s = sp("next"); s.add_argument("--n", type=int, default=5)
    s = sp("done"); s.add_argument("--id", required=True); s.add_argument("--changed", choices=["yes", "no"], required=True)
    s = sp("budget"); s.add_argument("--set", type=int, required=True); s.add_argument("--reserve", type=float, default=0.2)
    s = sp("deadends"); s.add_argument("--query", required=True); s.add_argument("--limit", type=int, default=10)
    a = p.parse_args()
    st = Path(a.dir).resolve()
    try:
        if a.cmd == "hyp":
            out = {"id": add_hyp(st, a.text, a.null, a.who)}
        elif a.cmd == "nulls":
            out = {"added": add_nulls(st, a.domain)}
        elif a.cmd == "evidence":
            out = add_evidence(st, a.text, parse_rates(a.rate), a.ref)
        elif a.cmd == "propose":
            pred = {k: v for k, v in (x.split("=", 1) for x in a.predict.split(",") if "=" in x)}
            out = propose(st, a.exp, a.text, a.cost, {k.strip(): v.strip() for k, v in pred.items()})
        elif a.cmd == "predict":
            out = predict(st, a.exp, a.hyp, a.outcome)
        elif a.cmd == "forecast":
            out = forecast(st, a.exp, a.who, a.outcome, a.p)
        elif a.cmd == "result":
            out = result(st, a.exp, a.outcome, a.ref)
        elif a.cmd == "matrix":
            out = matrix(st)
        elif a.cmd == "pick":
            out = pick(st)
        elif a.cmd == "claim-check":
            probs = claim_check(st)
            out = {"ok": not probs, "standing_nulls": probs}
        elif a.cmd == "tokens":
            out = token_summary(st)
        elif a.cmd == "calibration":
            out = calibration()
        elif a.cmd == "value":
            out = check_value(a.domain)
        elif a.cmd == "estimate":
            out = estimate(st, a.id, a.p_change, a.stakes, a.cost, a.who)
        elif a.cmd == "next":
            out = queue(st, a.n)
        elif a.cmd == "done":
            out = done(st, a.id, a.changed == "yes")
        elif a.cmd == "budget":
            out = set_budget(st, a.set, a.reserve)
        else:
            out = deadends(a.query, a.limit)
    except (LookupError, ValueError) as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
