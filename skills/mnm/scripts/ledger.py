#!/usr/bin/env python3
"""MnM (Make No Mistake) ML experiment ledger + the 0-token Watchdog.

Tracks git SHA, compute scale (tiny/mid/full), experiment kind (optimize/ablation/
falsification/diagnostic), multi-seed uncertainty, train-vs-val overfit gap,
secondary ranking/calibration metric (with deterministic CALIBRATION_ONLY alarm),
p-value, verifiable audit.py receipts, role attribution, cumulative wall-clock time,
and optional 0-token Watchdog alert posting to the local chat UI (--chat-dir).

Usage:
  python ledger.py init   --file experiments.tsv --metric val_logloss --goal min --budget-s 60 --min-delta 0.002 --dummy-val 0.50 --max-gap 0.05 --split-type chronological --secondary-metric roc_auc --secondary-goal max
  python ledger.py log    --file experiments.tsv --exp exp01 --metric-val 0.2458 --train-val 0.2310 --std 0.0018 --n-seeds 3 --scale full --wall-s 2.15 \
      --secondary "roc=0.9547" --p-value 0.008 --audit-log .mnm/audits.jsonl --chat-dir .mnm --hypothesis "4-fold LGBM + LocalLinearKernel"
  python ledger.py status --file experiments.tsv
  python ledger.py report --file experiments.tsv
"""

import argparse
import csv
import hashlib
import json
import jsonl  # locked appends: council roles post in parallel
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

HEADER = [
    "exp_id",
    "timestamp_utc",
    "git_sha",
    "scale",
    "kind",
    "n_seeds",
    "hypothesis",
    "metric_val",
    "metric_std",
    "train_val",
    "delta_vs_best",
    "wall_s",
    "decision",
    "alarms",
    "secondary",
    "secondary_val",
    "p_value",
    "leak_checked",
    "credited_to",
    "artifact",
    "extra",
]

VALID_CHAMPION_DECISIONS = ("KEEP", "BASELINE")
HARD_BLOCK_ALARMS = ("ZERO_WALL_CHEAT", "LOSES_TO_DUMMY")
CROWN_STOPPERS = HARD_BLOCK_ALARMS + ("AUDIT_KILL_PRESENT", "NOT_FINITE")  # not even --force-decision crowns a run with one of these
PROVISIONAL_ALARMS = (
    "OVERFIT_GAP",
    "SINGLE_SEED_FULL",
    "UNAUDITED_FULL",
    "UNVERIFIED_LEAK_FLAG",
    "AUDIT_KILL_PRESENT",
    "NOT_SIGNIFICANT",
    "NO_WORST_LOOK",
)

RANKING_KEYS = {"roc", "auc", "roc_auc", "pr", "pr_auc", "ap", "f1", "acc", "accuracy"}

ALARM_ACTIONS = {
    "NOT_FINITE": "the score is not a number: the run broke, find out why before the next one",
    "SURPRISE": "the result is outside the range you predicted before the run: run mnm_council gate before building on it",
    "STALL": "@scout check prior art and pivot, or ship current champion",
    "DIAGNOSTIC_DRIFT": "too many non-optimizing runs; turn findings into a concrete experiment or pivot",
    "SLOW": "profile the bottleneck or drop back to tiny/mid scale before more runs",
    "ZERO_WALL_CHEAT": "re-log with cumulative train+eval time (run blocked from champion)",
    "LOSES_TO_DUMMY": "find the bug before tuning anything (run blocked from champion)",
    "OVERFIT_GAP": "@reviewer check for leakage or overfitting before trusting this score",
    "SINGLE_SEED_FULL": "rerun with >=3 seeds before crowning full champion",
    "UNAUDITED_FULL": "run audit.py --audit-log .mnm/audits.jsonl and pass --audit-log",
    "UNVERIFIED_LEAK_FLAG": "pass --audit-log from audit.py instead of bare --leak-checked",
    "AUDIT_KILL_PRESENT": "fix the failing audit.py KILL check before trusting results",
    "NOT_SIGNIFICANT": "treat as noise until a paired significance test passes (p < 0.05)",
    "NO_WORST_LOOK": "look at the worst cases, save them as one file and pass it with --worst-look",
    "UNDER_NOISE_FLOOR": "treat as noise; do not stack on it",
    "CALIBRATION_ONLY": "ranking did not improve; compare against base + Platt/temperature scaling",
}


def meta_path(tsv_path: str) -> str:
    return tsv_path + ".meta.json"


def detect_git_sha(cwd=None) -> str:
    # No inherited stdin: inside the MCP server it is the protocol pipe, and git would hang on it (Windows).
    quiet = {"stderr": subprocess.DEVNULL, "stdin": subprocess.DEVNULL, "text": True, "cwd": cwd,
             **({"creationflags": 0x08000000} if os.name == "nt" else {})}
    try:
        sha = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], **quiet).strip()
        dirty = subprocess.check_output(["git", "status", "--porcelain"], **quiet).strip()
        return f"{sha}*" if dirty else sha
    except Exception:
        return "nogit"


def num(x: float, sign: str = "") -> str:
    """A number for the ledger. Six decimals turned a loss of 0.0000004 into 0, so small ones keep their digits."""
    return format(x, f"{sign}.6f" if x == 0 or not math.isfinite(x) or abs(x) >= 0.01 else f"{sign}.6g")


def show(x: float, sign: str = "") -> str:
    """The same, short, for a line people read."""
    return format(x, f"{sign}.4f" if x == 0 or not math.isfinite(x) or abs(x) >= 0.01 else f"{sign}.4g")


def is_better(new_val: float, best_val: float, goal: str, min_delta: float = 0.0) -> bool:
    return (best_val - new_val) > min_delta if goal == "min" else (new_val - best_val) > min_delta


def signed_gain(new_val: float, ref_val: float, goal: str) -> float:
    return (ref_val - new_val) if goal == "min" else (new_val - ref_val)


def parse_secondary_map(secondary_str: str) -> Dict[str, float]:
    out: Dict[str, float] = {}
    for k, v in re.findall(r"([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)", secondary_str or ""):
        try:
            out[k.lower()] = float(v)
        except ValueError:
            pass
    return out


def parse_secondary_val(explicit: Optional[float], secondary_str: str) -> Optional[float]:
    if explicit is not None:
        return explicit
    if not secondary_str:
        return None
    m = re.search(r"[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?", secondary_str)
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def post_watchdog(chat_dir: str, exp_id: str, decision: str, alarms: List[str]) -> None:
    """Post tripped ledger alarms directly to chat as the Watchdog (0 LLM tokens)."""
    os.makedirs(chat_dir, exist_ok=True)
    lines = []
    for a in alarms:
        key = a.split("(", 1)[0]
        hint = ALARM_ACTIONS.get(key)
        lines.append(f"- `{a}`" + (f": {hint}" if hint else ""))
    n = len(alarms)
    msg = {
        "id": f"k_{int(time.time() * 1000)}_{os.getpid()}",
        "who": "watchdog",
        "text": f"{exp_id} logged as {decision.lower().replace('_', ' ')}, {n} alarm{'s' if n != 1 else ''}:\n" + "\n".join(lines),
        "time": time.strftime("%H:%M", time.localtime()),
        "exp_id": exp_id,
        "provenance": "deterministic_watchdog",
    }
    jsonl.append(os.path.join(chat_dir, "messages.jsonl"), [msg])


def verify_audit_log(audit_log_path: Optional[str], audit_id: Optional[str] = None) -> Tuple[str, Optional[str]]:
    """Verify actual audit.py JSONL receipts.

    Returns (status_code, detail_id):
      ("VERIFIED", "aud_...") if at least one gate check (leak, equivalence, lean_check, custom_*) passed and none is KILL.
                              With audit_id, that receipt must be the newest one of a gate check, and a PASS
      ("KILL", "check_name")  if the latest receipt for any gate check or judge_agreement is KILL
      ("MISSING", None)       if no audit log or no relevant PASS receipt exists
    """
    if not audit_log_path:
        return "MISSING", None
    p = Path(audit_log_path)
    if not p.exists():
        return "MISSING", None

    records = []
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            records.append(json.loads(line))
        except Exception:
            continue

    if not records:
        return "MISSING", None

    import chain  # receipts edited outside audit.py / checks.py break the hash chain

    intact, broken_at = chain.verify(p)
    if not intact:
        return "KILL", f"tampered_audit_log(line {broken_at})"

    latest_by_check: Dict[str, dict] = {}
    for rec in records:
        chk = rec.get("check") if isinstance(rec, dict) else None
        if chk:
            latest_by_check[chk] = rec

    # Gate checks: a PASS lets a run be crowned, a KILL blocks it. ML leak checks, output
    # equivalence (software), kernel-checked proofs (math) and validated agent-made tools.
    gate_checks = ["duplicates", "group_overlap", "leak_scan", "near_dup", "equivalence", "lean_check"]
    gate_checks += sorted(c for c in latest_by_check if c.startswith("custom_"))
    # A KILL on the judge means the metric itself can't be trusted.
    for chk in gate_checks + ["judge_agreement", "tuning_overlap", "counterexample", "council"]:
        rec = latest_by_check.get(chk)
        if rec and rec.get("verdict") == "KILL":
            return "KILL", chk

    if latest_by_check.get("leak_scan", {}).get("verdict") == "INCONCLUSIVE":  # a possible leak on few rows is not settled by another check
        return "MISSING", None

    passed = [
        latest_by_check[chk]
        for chk in gate_checks
        if chk in latest_by_check and latest_by_check[chk].get("verdict") == "PASS"
        and audit_id in (None, latest_by_check[chk].get("audit_id"))
    ]
    if passed:
        ids = ",".join(str(r.get("audit_id", "ok")) for r in passed[-2:])
        return "VERIFIED", ids
    return "MISSING", None


def best_at_scale(rows: List[dict], scale: str, goal: str) -> Optional[dict]:
    """The best valid KEEP/BASELINE row of one scale."""
    valid = [r for r in rows if r.get("decision") in VALID_CHAMPION_DECISIONS and (r.get("scale") or "full") == scale
             and math.isfinite(float(r["metric_val"]))]
    if not valid:
        return None
    return (min if goal == "min" else max)(valid, key=lambda r: float(r["metric_val"]))


def select_champions(rows: List[dict], goal: str) -> Tuple[Dict[str, dict], Optional[dict]]:
    """Return (best_by_scale, headline_champion) strictly from valid KEEP/BASELINE rows.

    Never lets a `tiny` or `mid` proxy steal the headline crown from a verified `full` run,
    and never crowns BLOCKED / PROVISIONAL / INFO_GAIN / REVERT rows.
    """
    best = {scale: best_at_scale(rows, scale, goal) for scale in ("tiny", "mid", "full")}
    by_scale = {scale: row for scale, row in best.items() if row}
    headline = by_scale.get("full") or by_scale.get("mid") or by_scale.get("tiny")
    return by_scale, headline


def cmd_init(args: argparse.Namespace) -> None:
    tsv = Path(args.file)
    mp = Path(meta_path(args.file))
    tsv.parent.mkdir(parents=True, exist_ok=True)

    has_existing_rows = False
    if tsv.exists():
        lines = [ln for ln in tsv.read_text(encoding="utf-8").splitlines() if ln.strip()]
        has_existing_rows = len(lines) > 1

    if has_existing_rows and not args.force:
        if args.resume:
            meta, rows = load_meta_and_rows(args.file)
            print(
                f"Resuming existing MnM ledger: {args.file} "
                f"(metric={meta['metric']}, goal={meta['goal']}, existing_runs={len(rows)})"
            )
            return
        print(
            f"ERROR: Ledger {args.file} already contains experiment rows. "
            "Pass --resume to continue the session or --force to archive and start fresh.",
            file=sys.stderr,
        )
        sys.exit(2)

    if has_existing_rows and args.force:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
        bak = tsv.with_name(f"{tsv.stem}.{stamp}.bak{tsv.suffix}")
        shutil.copy2(tsv, bak)
        if mp.exists():
            shutil.copy2(mp, Path(str(bak) + ".meta.json"))
        print(f"Archived previous ledger to {bak}")

    meta = {
        "metric": args.metric,
        "goal": args.goal,
        "budget_s": args.budget_s,
        "min_delta": args.min_delta,
        "stall_limit": args.stall_limit,
        "dummy_val": args.dummy_val,
        "max_gap": args.max_gap,
        "split_type": args.split_type,
        "secondary_metric": args.secondary_metric,
        "secondary_goal": args.secondary_goal,
        "audit_log": args.audit_log,
        "looked_at": args.looked_at,
    }
    jsonl.write_json(mp, meta)
    with open(tsv, "w", encoding="utf-8", newline="") as f:
        csv.writer(f, delimiter="\t").writerow(HEADER)
    print(
        f"Initialized MnM ledger: {args.file} "
        f"(metric={args.metric}, goal={args.goal}, split={args.split_type}, budget={args.budget_s}s)"
    )


def load_meta_and_rows(tsv_path: str) -> Tuple[dict, List[dict]]:
    if not os.path.exists(meta_path(tsv_path)):
        print(f"ERROR: Missing metadata file {meta_path(tsv_path)}. Run `init` first.", file=sys.stderr)
        sys.exit(1)
    with open(meta_path(tsv_path), "r", encoding="utf-8") as f:
        meta = json.load(f)
    return meta, read_rows(tsv_path)


def read_rows(tsv_path: str) -> List[dict]:
    """Read ledger rows. Ledgers from v2.1 and earlier name the alarm column `karen_alarm`."""
    if not os.path.exists(tsv_path):
        return []
    with open(tsv_path, "r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f, delimiter="\t"))
    for r in rows:
        if "alarms" not in r and "karen_alarm" in r:
            r["alarms"] = r.pop("karen_alarm")
    return rows


INFO_KINDS = ("ablation", "falsification", "diagnostic")  # runs that teach something; they never compete for the crown


def raw_decision(args: argparse.Namespace, best: Optional[dict], goal: str, threshold: float) -> Tuple[str, float]:
    """(decision, gain) from the metric alone, before any alarm. `best` is the champion of the same scale."""
    if not math.isfinite(args.metric_val):  # NaN loses every comparison, so as a first run it would become the baseline
        return "CRASH", 0.0
    if best is None:
        return ("INFO_GAIN" if args.kind in INFO_KINDS else "BASELINE"), 0.0
    best_val = float(best["metric_val"])
    gain = signed_gain(args.metric_val, best_val, goal)
    if args.kind in INFO_KINDS:
        return "INFO_GAIN", gain
    if is_better(args.metric_val, best_val, goal, min_delta=threshold):
        return "KEEP", gain
    if is_better(args.metric_val, best_val, goal, min_delta=0.0):
        return "NOISE_REVERT", gain
    return "REVERT", gain


def run_alarms(args: argparse.Namespace, meta: dict, decision: str, audit_status: str, audit_detail: Optional[str]) -> List[str]:
    """What is wrong with this run on its own: slow, fake, overfit, unaudited, not significant."""
    alarms = []
    goal, dummy_val, max_gap = meta["goal"], meta.get("dummy_val"), meta.get("max_gap")
    if not math.isfinite(args.metric_val):
        alarms.append(f"NOT_FINITE({args.metric_val})")
    if args.wall_s > float(meta["budget_s"]):
        alarms.append(f"SLOW({args.wall_s:.2f}s>{float(meta['budget_s']):.1f}s)")
    if decision in ("KEEP", "BASELINE") and args.wall_s < 0.001 and args.kind not in INFO_KINDS:
        alarms.append("ZERO_WALL_CHEAT")
    if (
        decision not in ("BASELINE", "INFO_GAIN", "CRASH")
        and dummy_val is not None
        and not is_better(args.metric_val, float(dummy_val), goal, 0.0)
    ):
        alarms.append(f"LOSES_TO_DUMMY({args.metric_val:.4f} vs {float(dummy_val):.4f})")
    if args.train_val is not None and max_gap is not None:
        overfit_gap = signed_gain(args.train_val, args.metric_val, goal)
        if overfit_gap > float(max_gap):
            alarms.append(f"OVERFIT_GAP({overfit_gap:.4f}>{float(max_gap):.4f})")
    if audit_status == "KILL":
        alarms.append(f"AUDIT_KILL_PRESENT({audit_detail})")
    if decision == "KEEP" and args.scale == "full" and args.n_seeds < 2:
        alarms.append(f"SINGLE_SEED_FULL(n_seeds={args.n_seeds})")
    if decision == "KEEP" and args.scale == "full":
        if audit_status == "MISSING" and args.leak_checked:
            alarms.append("UNVERIFIED_LEAK_FLAG")
        elif audit_status == "MISSING":
            alarms.append("UNAUDITED_FULL")
    if getattr(args, "predict", None):  # written before the run; a council is worth its tokens when this misses
        lo, _, hi = args.predict.partition(":")
        try:
            lo_f, hi_f = float(lo), float(hi)
            if not (min(lo_f, hi_f) <= args.metric_val <= max(lo_f, hi_f)):
                alarms.append(f"SURPRISE({args.metric_val:.4f} outside {args.predict})")
        except ValueError:
            alarms.append(f"SURPRISE(bad --predict '{args.predict}', want lo:hi)")
    if decision == "KEEP" and args.p_value is not None and args.p_value >= 0.05:
        alarms.append(f"NOT_SIGNIFICANT(p={args.p_value:.4f}>=0.05)")
    if decision == "KEEP" and meta.get("looked_at") and not (args.worst_look and Path(args.worst_look).is_file()):
        alarms.append("NO_WORST_LOOK")
    return alarms


def calibration_alarm(args: argparse.Namespace, meta: dict, best: dict, sec_val: Optional[float]) -> Optional[str]:
    """Deterministic CALIBRATION_ONLY check (supports named ranking keys OR explicit --secondary-val)"""
    new_map = parse_secondary_map(args.secondary or "")
    prev_map = parse_secondary_map(best.get("secondary") or "")
    for k in sorted(RANKING_KEYS & new_map.keys() & prev_map.keys()):
        if new_map[k] <= prev_map[k] + 1e-9:
            return f"CALIBRATION_ONLY({k} {new_map[k]:.4f}<={prev_map[k]:.4f})"
    if sec_val is None:
        return None
    prev_sec = parse_secondary_val(float(best["secondary_val"]) if best.get("secondary_val") else None, best.get("secondary") or "")
    if prev_sec is None:
        return None
    sec_gain = signed_gain(sec_val, prev_sec, meta.get("secondary_goal") or "max")
    return f"CALIBRATION_ONLY({meta.get('secondary_metric') or 'secondary'} {sec_gain:+.4f})" if sec_gain <= 1e-6 else None


def gated_decision(decision: str, alarms: List[str]) -> str:
    """Enforce integrity gates on final decision (invalid runs NEVER become KEEP champion)"""
    if decision in ("KEEP", "BASELINE") and any(a.startswith(HARD_BLOCK_ALARMS) for a in alarms):
        return "BLOCKED"
    if decision == "BASELINE" and any(a.startswith("AUDIT_KILL_PRESENT") for a in alarms):
        return "PROVISIONAL"  # later runs would be measured against a score that leaks
    if decision == "KEEP" and any(a.startswith(PROVISIONAL_ALARMS) for a in alarms):
        return "PROVISIONAL"
    return decision


def streak_alarms(rows: List[dict], decision: str, stall_limit: int) -> List[str]:
    """Too many runs in a row without a KEEP, or that only diagnose."""
    alarms = []
    # Compute STALL streak ONLY over optimizing runs (INFO_GAIN doesn't penalize STALL)
    opt_stall_streak = 0
    if decision not in ("KEEP", "BASELINE", "INFO_GAIN"):
        opt_stall_streak = 1
        for r in reversed(rows):
            d = r.get("decision")
            if d in ("KEEP", "BASELINE"):
                break
            if d == "INFO_GAIN":
                continue
            opt_stall_streak += 1
    if opt_stall_streak >= stall_limit:
        alarms.append(f"STALL({opt_stall_streak}_NON_KEEP_RUNS)")

    diag_streak = 0
    if decision == "INFO_GAIN":
        diag_streak = 1
        for r in reversed(rows):
            if r.get("decision") == "INFO_GAIN":
                diag_streak += 1
            else:
                break
        if diag_streak >= 4:
            alarms.append(f"DIAGNOSTIC_DRIFT({diag_streak}_INFO_RUNS)")
    return alarms


def cmd_log(args: argparse.Namespace) -> None:
    given = (("--wall-s", args.wall_s, 0, math.inf), ("--std", args.std, 0, math.inf), ("--p-value", args.p_value, 0, 1),
             ("--n-seeds", args.n_seeds, 1, math.inf), ("--train-val", args.train_val, -math.inf, math.inf))
    for flag, value, lo, hi in given:
        if value is not None and not (math.isfinite(value) and lo <= value <= hi):
            print(f"ERROR: {flag} {value} is not possible. Nothing was logged.", file=sys.stderr)
            sys.exit(1)
    args.git_sha = args.git_sha or detect_git_sha()
    # Two runs that end together would both be measured against the old champion. The lock file stays out of the project.
    with jsonl.locked(Path(tempfile.gettempdir()) / f"mnm-ledger-{hashlib.sha256(str(Path(args.file).resolve()).encode()).hexdigest()[:16]}"):
        decision, alarms = log_run(args)
    if args.chat_dir and alarms:
        post_watchdog(args.chat_dir, args.exp, decision, alarms)


def log_run(args: argparse.Namespace) -> Tuple[str, List[str]]:
    """Judge one run against the ledger and add its row: (decision, alarms)."""
    meta, rows = load_meta_and_rows(args.file)
    goal = meta["goal"]
    min_delta = float(meta["min_delta"])
    threshold = max(min_delta, 1.5 * args.std) if args.std is not None else min_delta

    # Scale-scoped valid baselines/champions ONLY (never compare tiny vs full)
    best = best_at_scale(rows, args.scale, goal)
    raw, delta = raw_decision(args, best, goal, threshold)

    audit_status, audit_detail = verify_audit_log(args.audit_log or meta.get("audit_log"), args.audit_id)
    if audit_status == "VERIFIED":
        leak_field = f"verified:{audit_detail}"
    elif audit_status == "KILL":
        leak_field = f"kill:{audit_detail}"
    elif args.leak_checked:
        leak_field = "unverified_flag"
    else:
        leak_field = "no"

    sec_val = parse_secondary_val(args.secondary_val, args.secondary or "")
    alarms = run_alarms(args, meta, raw, audit_status, audit_detail)
    calibration = calibration_alarm(args, meta, best, sec_val) if raw == "KEEP" and best is not None else None
    if calibration:
        alarms.append(calibration)
    if raw == "NOISE_REVERT":
        alarms.append(f"UNDER_NOISE_FLOOR(+{show(delta)}<{show(threshold)})")

    decision = gated_decision(raw, alarms)
    if args.force_decision and not (args.force_decision in VALID_CHAMPION_DECISIONS and any(a.startswith(CROWN_STOPPERS) for a in alarms)):
        decision = args.force_decision
    alarms += streak_alarms(rows, decision, int(meta["stall_limit"]))

    alarm_str = "; ".join(alarms) if alarms else "OK"
    ts = jsonl.now()
    git_sha = args.git_sha
    std_str = num(args.std) if args.std is not None else ""
    tr_str = num(args.train_val) if args.train_val is not None else ""
    sec_val_str = num(sec_val) if sec_val is not None else ""
    pval_str = num(args.p_value) if args.p_value is not None else ""

    row = [
        args.exp,
        ts,
        git_sha,
        args.scale,
        args.kind,
        str(args.n_seeds),
        args.hypothesis.replace("\t", " ").replace("\n", " "),
        num(args.metric_val),
        std_str,
        tr_str,
        num(delta, "+"),
        f"{args.wall_s:.3f}",
        decision,
        alarm_str,
        (args.secondary or "").replace("\t", " "),
        sec_val_str,
        pval_str,
        leak_field,
        (args.credited_to or "").replace("\t", " "),
        (args.artifact or "").replace("\t", " "),
        " ".join(filter(None, [args.extra, args.worst_look and f"worst={args.worst_look}"])).replace("\t", " "),
    ]
    with open(args.file, "a", encoding="utf-8", newline="") as f:
        csv.writer(f, delimiter="\t").writerow(row)

    std_disp = f"±{show(args.std)}" if args.std is not None else ""
    tr_disp = f" tr={show(args.train_val)}" if args.train_val is not None else ""
    sec_disp = f" [{args.secondary}]" if args.secondary else ""
    p_disp = f" p={args.p_value:.4f}" if args.p_value is not None else ""
    print(
        f"[{decision}] {args.exp} ({args.scale}/{args.kind}, {args.n_seeds}s, {git_sha}) | "
        f"{meta['metric']}={show(args.metric_val)}{std_disp}{tr_disp}{sec_disp}{p_disp} "
        f"(gain={show(delta, '+')}) | wall={args.wall_s:.3f}s | WATCHDOG: {alarm_str}"
    )
    return decision, alarms


def overview(rows: List[dict], goal: str) -> Tuple[Optional[dict], List[Tuple[str, dict]], float]:
    """(headline champion, the best run of every other scale, total compute in seconds)"""
    by_scale, headline = select_champions(rows, goal)
    others = [(sc, by_scale[sc]) for sc in ("full", "mid", "tiny") if sc in by_scale and by_scale[sc] is not headline]
    return headline, others, sum(float(r.get("wall_s") or 0.0) for r in rows)


def cmd_status(args: argparse.Namespace) -> None:
    meta, rows = load_meta_and_rows(args.file)
    goal = meta["goal"]
    headline, others, total_wall = overview(rows, goal)
    print(
        f"Metric: {meta['metric']} ({goal}, split={meta.get('split_type', 'unspecified')}) | "
        f"Runs: {len(rows)} | Total compute: {total_wall:.2f}s | Budget/run: {meta['budget_s']}s"
    )
    if headline:
        sec = f" [{headline['secondary']}]" if headline.get("secondary") else ""
        print(
            f"Champion ({headline.get('scale', 'full')}): "
            f"{headline['exp_id']} = {show(float(headline['metric_val']))}{sec} ({headline['hypothesis']})"
        )
    for sc, b in others:
        print(f"Best ({sc}): {b['exp_id']} = {show(float(b['metric_val']))} ({b['hypothesis']})")

    print("\nRecent runs:")
    for r in rows[-args.tail:]:
        tr = f" tr={show(float(r['train_val']))}" if r.get("train_val") else ""
        std = f"±{show(float(r['metric_std']))}" if r.get("metric_std") else ""
        alarm = r.get("alarms", "OK")
        print(
            f"  {r['exp_id']:12s} | {r.get('scale','full'):4s}/{r.get('kind','opt')[:4]:4s} | "
            f"{show(float(r['metric_val']))}{std}{tr} ({show(float(r['delta_vs_best']), '+')}) | "
            f"{float(r['wall_s']):6.2f}s | {r['decision']:12s} | {alarm} | {r['hypothesis']}"
        )


def cmd_report(args: argparse.Namespace) -> None:
    meta, rows = load_meta_and_rows(args.file)
    goal = meta["goal"]
    headline, others, total_wall = overview(rows, goal)
    print(f"### MnM ML Ledger (`{meta['metric']}`, `{goal}`, split `{meta.get('split_type', 'unspecified')}`)")
    if headline:
        sec = f", {headline['secondary']}" if headline.get("secondary") else ""
        title = "Verified Champion" if (headline.get("leak_checked") or "").startswith("verified:") else "Champion, no audit passed yet"
        print(
            f"- **{title} (`{headline.get('scale', 'full')}`):** `{headline['exp_id']}` = "
            f"`{show(float(headline['metric_val']))}`{sec} ({headline['hypothesis']}, git `{headline.get('git_sha', '?')}`)"
        )
    for sc, b in others:
        print(f"- **Best (`{sc}`):** `{b['exp_id']}` = `{show(float(b['metric_val']))}` ({b['hypothesis']})")
    print(f"- **Runs:** {len(rows)} | **Total compute:** {total_wall:.2f}s | **Budget/run:** {meta['budget_s']}s\n")
    print("| Exp | Scale | Kind | Seeds | Val (±std) | Train | Secondary | p-val | Gain | Wall(s) | Decision | Alarm | Hypothesis |")
    print("| :--- | :--- | :--- | ---: | ---: | ---: | :--- | ---: | ---: | ---: | :--- | :--- | :--- |")
    for r in rows[-args.tail:]:
        tr = f"{show(float(r['train_val']))}" if r.get("train_val") else "-"
        std = f" ±{show(float(r['metric_std']))}" if r.get("metric_std") else ""
        sec = r.get("secondary") or "-"
        pv = f"{float(r['p_value']):.4f}" if r.get("p_value") else "-"
        alarm = r.get("alarms", "OK")
        print(
            f"| `{r['exp_id']}` | {r.get('scale','full')} | {r.get('kind','optimize')} | {r.get('n_seeds','1')} | "
            f"{show(float(r['metric_val']))}{std} | {tr} | {sec} | {pv} | {show(float(r['delta_vs_best']), '+')} "
            f"| {float(r['wall_s']):.2f} | `{r['decision']}` | {alarm} | {r['hypothesis']} |"
        )


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):  # a Windows pipe is not UTF-8, and the ± stopped the report
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    p = argparse.ArgumentParser(description="MnM experiment ledger + the 0-token Watchdog")
    sub = p.add_subparsers(dest="cmd", required=True)

    pi = sub.add_parser("init")
    pi.add_argument("--file", default="experiments.tsv")
    pi.add_argument("--metric", required=True)
    pi.add_argument("--goal", choices=["min", "max"], required=True)
    pi.add_argument("--budget-s", type=float, default=60.0)
    pi.add_argument("--min-delta", type=float, default=0.002)
    pi.add_argument("--stall-limit", type=int, default=2)
    pi.add_argument("--dummy-val", type=float, default=None)
    pi.add_argument("--max-gap", type=float, default=None)
    pi.add_argument("--split-type", default="unspecified", help="e.g. chronological, grouped, stratified")
    pi.add_argument("--secondary-metric", default=None, help="e.g. roc_auc, pr_auc, ece")
    pi.add_argument("--secondary-goal", choices=["min", "max"], default="max")
    pi.add_argument("--audit-log", default=None, help="Default path to audit.py JSONL receipt log")
    pi.add_argument("--looked-at", action="store_true", help="People look at the results (pictures, 3D, UI, text): a win needs --worst-look")
    pi.add_argument("--resume", action="store_true", help="Resume an existing ledger without overwriting")
    pi.add_argument("--force", action="store_true", help="Archive existing ledger and reinitialize")
    pi.set_defaults(func=cmd_init)

    pl = sub.add_parser("log")
    pl.add_argument("--file", default="experiments.tsv")
    pl.add_argument("--exp", required=True)
    pl.add_argument("--metric-val", type=float, required=True)
    pl.add_argument("--std", type=float, default=None, help="Multi-seed or multi-fold standard deviation")
    pl.add_argument("--n-seeds", type=int, default=1)
    pl.add_argument("--scale", choices=["tiny", "mid", "full"], default="full")
    pl.add_argument("--kind", choices=["optimize", "ablation", "falsification", "diagnostic"], default="optimize")
    pl.add_argument("--train-val", type=float, default=None)
    pl.add_argument("--wall-s", type=float, required=True)
    pl.add_argument("--git-sha", default=None)
    pl.add_argument("--secondary", default="", help="Secondary ranking/calibration metric, e.g. roc=0.954")
    pl.add_argument("--secondary-val", type=float, default=None, help="Numeric secondary metric value for CALIBRATION_ONLY checks")
    pl.add_argument("--p-value", type=float, default=None, help="Paired significance test p-value vs baseline")
    pl.add_argument("--predict", default=None, help="lo:hi range you expected BEFORE the run; outside it = SURPRISE alarm")
    pl.add_argument("--audit-log", default=None, help="Path to audit.py JSONL receipts for verified leak-check")
    pl.add_argument("--audit-id", default=None, help="Specific audit_id receipt to verify")
    pl.add_argument("--leak-checked", action="store_true", help="Legacy flag (triggers UNVERIFIED_LEAK_FLAG unless --audit-log verifies)")
    pl.add_argument("--credited-to", default="", help="Council role credited for the idea/catch (builder/scout/questioner/reviewer)")
    pl.add_argument("--artifact", default="")
    pl.add_argument("--hypothesis", required=True)
    pl.add_argument("--extra", default="")
    pl.add_argument("--worst-look", default=None, help="File with the worst cases you looked at (a win needs it after init --looked-at)")
    pl.add_argument("--chat-dir", default=None, help="MnM chat state dir (e.g. .mnm): post tripped alarms as the Watchdog (0 tokens)")
    pl.add_argument(
        "--force-decision",
        choices=["BASELINE", "KEEP", "PROVISIONAL", "BLOCKED", "INFO_GAIN", "REVERT", "NOISE_REVERT", "CRASH"],
        default=None,
    )
    pl.set_defaults(func=cmd_log)

    ps = sub.add_parser("status")
    ps.add_argument("--file", default="experiments.tsv")
    ps.add_argument("--tail", type=int, default=8)
    ps.set_defaults(func=cmd_status)

    pr = sub.add_parser("report")
    pr.add_argument("--file", default="experiments.tsv")
    pr.add_argument("--tail", type=int, default=12)
    pr.set_defaults(func=cmd_report)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
