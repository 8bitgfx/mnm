#!/usr/bin/env python3
"""MnM (Make No Mistake) ML experiment ledger + Karen, the 0-token watchdog.

Tracks git SHA, compute scale (tiny/mid/full), multi-seed uncertainty,
train-vs-val overfit gap, secondary ranking/calibration metric, p-value,
Phase-0 leak-check status, and cumulative end-to-end wall-clock time.

Usage:
  python ledger.py init   --file experiments.tsv --metric val_logloss --goal min --budget-s 60 --min-delta 0.002 --dummy-val 0.50 --max-gap 0.05 --split-type chronological
  python ledger.py log    --file experiments.tsv --exp exp01 --metric-val 0.2458 --train-val 0.2310 --std 0.0018 --n-seeds 3 --scale full --wall-s 2.15 \
      --secondary "roc=0.9547" --p-value 0.008 --leak-checked --hypothesis "4-fold LGBM + TreeKernelNewton"
      [--chat-dir .mnm]   # post tripped alarms to the MnM chat as Karen (no LLM, 0 tokens)
  python ledger.py status --file experiments.tsv
  python ledger.py report --file experiments.tsv
"""

import argparse
import csv
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone

HEADER = [
    "exp_id",
    "timestamp_utc",
    "git_sha",
    "scale",
    "n_seeds",
    "hypothesis",
    "metric_val",
    "metric_std",
    "train_val",
    "delta_vs_best",
    "wall_s",
    "decision",
    "karen_alarm",
    "secondary",
    "p_value",
    "leak_checked",
    "artifact",
    "extra",
]


def meta_path(tsv_path: str) -> str:
    return tsv_path + ".meta.json"


def detect_git_sha() -> str:
    try:
        sha = subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        dirty = subprocess.check_output(
            ["git", "status", "--porcelain"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        return f"{sha}*" if dirty else sha
    except Exception:
        return "nogit"


def is_better(new_val: float, best_val: float, goal: str, min_delta: float = 0.0) -> bool:
    return (best_val - new_val) > min_delta if goal == "min" else (new_val - best_val) > min_delta


def signed_gain(new_val: float, ref_val: float, goal: str) -> float:
    return (ref_val - new_val) if goal == "min" else (new_val - ref_val)


def cmd_init(args: argparse.Namespace) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(args.file)), exist_ok=True)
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
    }
    with open(meta_path(args.file), "w", encoding="utf-8") as f:
        json.dump(meta, f, indent=2)
    with open(args.file, "w", encoding="utf-8", newline="") as f:
        csv.writer(f, delimiter="\t").writerow(HEADER)
    print(
        f"Initialized MnM ledger: {args.file} "
        f"(metric={args.metric}, goal={args.goal}, split={args.split_type}, budget={args.budget_s}s)"
    )


def load_meta_and_rows(tsv_path: str):
    if not os.path.exists(meta_path(tsv_path)):
        print(f"ERROR: Missing metadata file {meta_path(tsv_path)}. Run `init` first.", file=sys.stderr)
        sys.exit(1)
    with open(meta_path(tsv_path), "r", encoding="utf-8") as f:
        meta = json.load(f)
    rows = []
    if os.path.exists(tsv_path):
        with open(tsv_path, "r", encoding="utf-8", newline="") as f:
            rows = list(csv.DictReader(f, delimiter="\t"))
    return meta, rows


RANKING_KEYS = {"roc", "roc_auc", "auc", "pr", "pr_auc", "ap", "ndcg", "map"}


def parse_secondary(s: str) -> dict:
    out = {}
    for part in (s or "").replace(",", ";").split(";"):
        if "=" in part:
            k, v = part.split("=", 1)
            try:
                out[k.strip().lower()] = float(v)
            except ValueError:
                pass
    return out


ALARM_ACTIONS = {
    "STALL": "pivot to a different idea or ship the current best",
    "SLOW": "cut data/rung or speed up the loop before more runs",
    "ZERO_WALL_CHEAT": "re-log with cumulative train+eval time",
    "LOSES_TO_DUMMY": "find the bug before tuning anything",
    "OVERFIT_GAP": "@gordon-ramsay check for leakage / overfit",
    "SINGLE_SEED_FULL": "rerun with >=3 seeds",
    "UNAUDITED_FULL": "run audit.py and pass --leak-checked",
    "NOT_SIGNIFICANT": "treat as noise until a paired test passes",
    "UNDER_NOISE_FLOOR": "treat as noise; don't stack on it",
    "CALIBRATION_ONLY": "ranking didn't improve; compare against base + Platt/temperature scaling",
}


def post_karen(chat_dir: str, exp_id: str, alarms: list) -> None:
    os.makedirs(chat_dir, exist_ok=True)
    lines = []
    for a in alarms:
        key = a.split("(", 1)[0]
        hint = ALARM_ACTIONS.get(key)
        lines.append(f"`{a}`" + (f" → {hint}" if hint else ""))
    msg = {
        "id": f"k_{int(time.time() * 1000)}_{os.getpid()}",
        "who": "karen",
        "text": f"{exp_id}: " + "\n".join(lines),
        "time": time.strftime("%H:%M", time.localtime()),
        "exp_id": exp_id,
    }
    with open(os.path.join(chat_dir, "messages.jsonl"), "a", encoding="utf-8") as f:
        f.write(json.dumps(msg) + "\n")


def cmd_log(args: argparse.Namespace) -> None:
    meta, rows = load_meta_and_rows(args.file)
    goal = meta["goal"]
    min_delta = float(meta["min_delta"])
    budget_s = float(meta["budget_s"])
    stall_limit = int(meta["stall_limit"])
    dummy_val = meta.get("dummy_val")
    max_gap = meta.get("max_gap")

    same_scale_kept = [
        float(r["metric_val"])
        for r in rows
        if r.get("decision") in ("KEEP", "BASELINE") and (r.get("scale") or "full") == args.scale
    ]
    all_kept = [float(r["metric_val"]) for r in rows if r.get("decision") in ("KEEP", "BASELINE")]
    ref_vals = same_scale_kept if same_scale_kept else all_kept

    eff_threshold = max(min_delta, 1.5 * args.std) if args.std is not None else min_delta

    if not ref_vals:
        delta = 0.0
        decision = "BASELINE"
    else:
        best_before = min(ref_vals) if goal == "min" else max(ref_vals)
        delta = signed_gain(args.metric_val, best_before, goal)
        if is_better(args.metric_val, best_before, goal, min_delta=eff_threshold):
            decision = "KEEP"
        elif is_better(args.metric_val, best_before, goal, min_delta=0.0):
            decision = "NOISE_REVERT"
        else:
            decision = "REVERT"

    if args.force_decision:
        decision = args.force_decision

    streak = 0
    if decision not in ("KEEP", "BASELINE"):
        streak = 1
        for r in reversed(rows):
            if r.get("decision") in ("KEEP", "BASELINE"):
                break
            streak += 1

    alarms = []
    if args.wall_s > budget_s:
        alarms.append(f"SLOW({args.wall_s:.2f}s>{budget_s:.1f}s)")
    if decision == "KEEP" and args.wall_s < 0.001:
        alarms.append("ZERO_WALL_CHEAT")
    if decision != "BASELINE" and dummy_val is not None and not is_better(args.metric_val, float(dummy_val), goal, 0.0):
        alarms.append(f"LOSES_TO_DUMMY({args.metric_val:.4f} vs {float(dummy_val):.4f})")
    if args.train_val is not None and max_gap is not None:
        overfit_gap = signed_gain(args.train_val, args.metric_val, goal)
        if overfit_gap > float(max_gap):
            alarms.append(f"OVERFIT_GAP({overfit_gap:.4f}>{float(max_gap):.4f})")
    if decision == "KEEP" and args.scale == "full" and args.n_seeds < 2:
        alarms.append(f"SINGLE_SEED_FULL(n_seeds={args.n_seeds})")
    if decision == "KEEP" and args.scale == "full" and not args.leak_checked:
        alarms.append("UNAUDITED_FULL")
    if decision == "KEEP" and args.p_value is not None and args.p_value >= 0.05:
        alarms.append(f"NOT_SIGNIFICANT(p={args.p_value:.4f}>=0.05)")
    if decision == "NOISE_REVERT":
        alarms.append(f"UNDER_NOISE_FLOOR(+{delta:.4f}<{eff_threshold:.4f})")
    if decision == "KEEP" and args.secondary:
        new_sec = parse_secondary(args.secondary)
        prev_kept = [r for r in rows if r.get("decision") in ("KEEP", "BASELINE")]
        prev_sec = parse_secondary(prev_kept[-1].get("secondary", "")) if prev_kept else {}
        for k in RANKING_KEYS & new_sec.keys() & prev_sec.keys():
            if new_sec[k] <= prev_sec[k]:
                alarms.append(f"CALIBRATION_ONLY({k} {new_sec[k]:.4f}<={prev_sec[k]:.4f})")
                break
    if streak >= stall_limit:
        alarms.append(f"STALL({streak}_NON_KEEP_RUNS)")

    alarm_str = "; ".join(alarms) if alarms else "OK"
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    git_sha = args.git_sha or detect_git_sha()
    std_str = f"{args.std:.6f}" if args.std is not None else ""
    tr_str = f"{args.train_val:.6f}" if args.train_val is not None else ""
    pval_str = f"{args.p_value:.6f}" if args.p_value is not None else ""

    row = [
        args.exp,
        ts,
        git_sha,
        args.scale,
        str(args.n_seeds),
        args.hypothesis.replace("\t", " ").replace("\n", " "),
        f"{args.metric_val:.6f}",
        std_str,
        tr_str,
        f"{delta:+.6f}",
        f"{args.wall_s:.3f}",
        decision,
        alarm_str,
        (args.secondary or "").replace("\t", " "),
        pval_str,
        "yes" if args.leak_checked else "no",
        (args.artifact or "").replace("\t", " "),
        (args.extra or "").replace("\t", " "),
    ]
    with open(args.file, "a", encoding="utf-8", newline="") as f:
        csv.writer(f, delimiter="\t").writerow(row)

    std_disp = f"±{args.std:.4f}" if args.std is not None else ""
    tr_disp = f" tr={args.train_val:.4f}" if args.train_val is not None else ""
    sec_disp = f" [{args.secondary}]" if args.secondary else ""
    p_disp = f" p={args.p_value:.4f}" if args.p_value is not None else ""
    print(
        f"[{decision}] {args.exp} ({args.scale}, {args.n_seeds}s, {git_sha}) | "
        f"{meta['metric']}={args.metric_val:.4f}{std_disp}{tr_disp}{sec_disp}{p_disp} "
        f"(gain={delta:+.4f}) | wall={args.wall_s:.3f}s | KAREN: {alarm_str}"
    )
    if args.chat_dir and alarms:
        post_karen(args.chat_dir, args.exp, alarms)


def get_best(rows, goal: str):
    kept = [r for r in rows if r.get("decision") in ("KEEP", "BASELINE")]
    if not kept:
        return None
    return (
        min(kept, key=lambda r: float(r["metric_val"]))
        if goal == "min"
        else max(kept, key=lambda r: float(r["metric_val"]))
    )


def cmd_status(args: argparse.Namespace) -> None:
    meta, rows = load_meta_and_rows(args.file)
    goal = meta["goal"]
    best = get_best(rows, goal)
    total_wall = sum(float(r.get("wall_s") or 0.0) for r in rows)
    print(
        f"Metric: {meta['metric']} ({goal}, split={meta.get('split_type', 'unspecified')}) | "
        f"Runs: {len(rows)} | Total compute: {total_wall:.2f}s | Budget/run: {meta['budget_s']}s"
    )
    if best:
        sec = f" [{best['secondary']}]" if best.get("secondary") else ""
        print(f"Best:   {best['exp_id']} = {float(best['metric_val']):.4f}{sec} ({best['hypothesis']})")
    print("\nRecent runs:")
    for r in rows[-args.tail:]:
        tr = f" tr={float(r['train_val']):.4f}" if r.get("train_val") else ""
        std = f"±{float(r['metric_std']):.4f}" if r.get("metric_std") else ""
        alarm = r.get("karen_alarm", "OK")
        print(
            f"  {r['exp_id']:12s} | {r.get('scale','full'):4s} | {float(r['metric_val']):.4f}{std}{tr} "
            f"({float(r['delta_vs_best']):+.4f}) | {float(r['wall_s']):6.2f}s | {r['decision']:12s} | {alarm} | {r['hypothesis']}"
        )


def cmd_report(args: argparse.Namespace) -> None:
    meta, rows = load_meta_and_rows(args.file)
    goal = meta["goal"]
    best = get_best(rows, goal)
    total_wall = sum(float(r.get("wall_s") or 0.0) for r in rows)
    print(f"### MnM ML Ledger (`{meta['metric']}`, `{goal}`, split `{meta.get('split_type', 'unspecified')}`)")
    if best:
        sec = f", {best['secondary']}" if best.get("secondary") else ""
        print(
            f"- **Champion:** `{best['exp_id']}` = `{float(best['metric_val']):.4f}`{sec} "
            f"({best['hypothesis']}, git `{best.get('git_sha', '?')}`)"
        )
    print(f"- **Runs:** {len(rows)} | **Total compute:** {total_wall:.2f}s | **Budget/run:** {meta['budget_s']}s\n")
    print("| Exp | Scale | Seeds | Val (±std) | Train | Secondary | p-val | Gain | Wall(s) | Decision | Alarm | Hypothesis |")
    print("| :--- | :--- | ---: | ---: | ---: | :--- | ---: | ---: | ---: | :--- | :--- | :--- |")
    for r in rows[-args.tail:]:
        tr = f"{float(r['train_val']):.4f}" if r.get("train_val") else "-"
        std = f" ±{float(r['metric_std']):.4f}" if r.get("metric_std") else ""
        sec = r.get("secondary") or "-"
        pv = f"{float(r['p_value']):.4f}" if r.get("p_value") else "-"
        alarm = r.get("karen_alarm", "OK")
        print(
            f"| `{r['exp_id']}` | {r.get('scale','full')} | {r.get('n_seeds','1')} | "
            f"{float(r['metric_val']):.4f}{std} | {tr} | {sec} | {pv} | {float(r['delta_vs_best']):+.4f} "
            f"| {float(r['wall_s']):.2f} | `{r['decision']}` | {alarm} | {r['hypothesis']} |"
        )


def main() -> None:
    p = argparse.ArgumentParser(description="MnM experiment ledger + Karen, the 0-token watchdog")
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
    pi.set_defaults(func=cmd_init)

    pl = sub.add_parser("log")
    pl.add_argument("--file", default="experiments.tsv")
    pl.add_argument("--exp", required=True)
    pl.add_argument("--metric-val", type=float, required=True)
    pl.add_argument("--std", type=float, default=None, help="Multi-seed or multi-fold standard deviation")
    pl.add_argument("--n-seeds", type=int, default=1)
    pl.add_argument("--scale", choices=["tiny", "mid", "full"], default="full")
    pl.add_argument("--train-val", type=float, default=None)
    pl.add_argument("--wall-s", type=float, required=True)
    pl.add_argument("--git-sha", default=None)
    pl.add_argument("--secondary", default="", help="Secondary ranking/calibration metric, e.g. roc=0.954")
    pl.add_argument("--p-value", type=float, default=None, help="Paired significance test p-value vs baseline")
    pl.add_argument("--leak-checked", action="store_true", help="Mark that Phase-0/OOF leakage audit passed")
    pl.add_argument("--artifact", default="")
    pl.add_argument("--hypothesis", required=True)
    pl.add_argument("--extra", default="")
    pl.add_argument("--chat-dir", default=None, help="MnM chat state dir (e.g. .mnm): post tripped alarms as Karen")
    pl.add_argument(
        "--force-decision",
        choices=["BASELINE", "KEEP", "REVERT", "NOISE_REVERT", "CRASH"],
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
