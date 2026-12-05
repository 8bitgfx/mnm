#!/usr/bin/env python3
"""MnM (Make No Mistake) deterministic ML data, leakage, calibration & significance auditor.

Zero required external packages (pure Python stdlib — uses fast stdlib math so it works
in any Python 3.9+ environment out of the box).

Subcommands:
  audit.py duplicates   --train train.csv --val val.csv [--drop-cols id,target]
  audit.py leak-scan    --csv data.csv --target y [--threshold 0.90]
  audit.py temporal     --csv data.csv --target y [--threshold 0.35]
  audit.py calibration  --y-true y.txt --y-prob p.txt [--bins 10]
  audit.py significance --base loss_a.txt --cand loss_b.txt [--hac-lag 0]
  audit.py suite-check  --deltas 0.015,0.016,0.000,0.000,0.000,0.000,0.000,0.000
"""

import argparse
import csv
import hashlib
import json
import math
import sys
from pathlib import Path
from typing import List, Optional, Tuple


def read_floats(path: str) -> List[float]:
    raw = Path(path).read_text(encoding="utf-8").strip().replace(",", "\n").splitlines()
    return [float(x.strip()) for x in raw if x.strip()]


def parse_float(val: str) -> Optional[float]:
    if val is None:
        return None
    s = val.strip()
    if not s or s.lower() in ("nan", "na", "null", "none"):
        return None
    try:
        v = float(s)
        return v if math.isfinite(v) else None
    except ValueError:
        return None


def pearson(xs: List[float], ys: List[float]) -> float:
    n = len(xs)
    if n < 3:
        return 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if dx == 0.0 or dy == 0.0:
        return 0.0
    return num / (dx * dy)


def roc_auc_binary(scores: List[float], labels: List[int]) -> Optional[float]:
    pairs = sorted(zip(scores, labels), key=lambda t: t[0])
    n_pos = sum(1 for _, y in pairs if y == 1)
    n_neg = len(pairs) - n_pos
    if n_pos == 0 or n_neg == 0:
        return None
    # Tie-safe average ranks (Mann-Whitney U)
    rank_sum = 0.0
    i = 0
    n = len(pairs)
    while i < n:
        j = i + 1
        while j < n and pairs[j][0] == pairs[i][0]:
            j += 1
        avg_rank = 0.5 * (i + 1 + j)
        for k in range(i, j):
            if pairs[k][1] == 1:
                rank_sum += avg_rank
        i = j
    u = rank_sum - n_pos * (n_pos + 1) / 2.0
    return u / (n_pos * n_neg)


def norm_sf_two_sided(z: float) -> float:
    return math.erfc(abs(z) / math.sqrt(2.0))


def cmd_duplicates(args: argparse.Namespace) -> None:
    drop = set(c.strip() for c in (args.drop_cols or "").split(",") if c.strip())

    def row_hashes(path: str):
        hashes = set()
        total = 0
        with open(path, "r", encoding="utf-8", newline="") as f:
            reader = csv.DictReader(f)
            cols = [c for c in (reader.fieldnames or []) if c not in drop]
            for row in reader:
                total += 1
                key = "\x1f".join((row.get(c) or "").strip() for c in cols)
                hashes.add(hashlib.blake2b(key.encode("utf-8"), digest_size=12).hexdigest())
        return hashes, total

    tr_h, tr_n = row_hashes(args.train)
    va_h, va_n = row_hashes(args.val)
    overlap = len(tr_h & va_h)
    pct = (100.0 * overlap / max(1, va_n))
    verdict = "PASS" if overlap == 0 else ("WARN" if pct < 0.5 else "KILL")
    out = {
        "check": "duplicates",
        "train_rows": tr_n,
        "val_rows": va_n,
        "exact_overlap_rows": overlap,
        "val_overlap_pct": round(pct, 4),
        "verdict": verdict,
    }
    print(json.dumps(out, indent=2))
    if verdict == "KILL" and args.strict:
        sys.exit(2)


def cmd_leak_scan(args: argparse.Namespace) -> None:
    with open(args.csv, "r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows or args.target not in rows[0]:
        print(f"ERROR: target column '{args.target}' not found in {args.csv}", file=sys.stderr)
        sys.exit(1)

    y_raw = [parse_float(r[args.target]) for r in rows]
    valid_idx = [i for i, v in enumerate(y_raw) if v is not None]
    y_vals = [y_raw[i] for i in valid_idx]
    uniq_y = set(y_vals)
    is_binary = uniq_y.issubset({0.0, 1.0}) and len(uniq_y) == 2

    flagged = []
    cols = [c for c in rows[0].keys() if c != args.target]
    for col in cols:
        xs, ys = [], []
        for i in valid_idx:
            xv = parse_float(rows[i][col])
            if xv is not None:
                xs.append(xv)
                ys.append(y_raw[i])
        if len(xs) < 10:
            continue
        score = 0.0
        metric_name = "abs_pearson"
        if is_binary:
            auc = roc_auc_binary(xs, [int(v) for v in ys])
            if auc is not None:
                score = max(auc, 1.0 - auc)
                metric_name = "univariate_auc"
        else:
            score = abs(pearson(xs, ys))
        if score >= args.threshold:
            flagged.append({"feature": col, "metric": metric_name, "score": round(score, 5)})

    flagged.sort(key=lambda d: d["score"], reverse=True)
    out = {
        "check": "leak_scan",
        "rows": len(valid_idx),
        "features_scanned": len(cols),
        "threshold": args.threshold,
        "flagged": flagged,
        "verdict": "KILL" if flagged else "PASS",
    }
    print(json.dumps(out, indent=2))
    if flagged and args.strict:
        sys.exit(2)


def cmd_temporal(args: argparse.Namespace) -> None:
    with open(args.csv, "r", encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    if not rows or args.target not in rows[0]:
        print(f"ERROR: target column '{args.target}' not found in {args.csv}", file=sys.stderr)
        sys.exit(1)

    y_vals = [parse_float(r[args.target]) for r in rows]
    y_clean = [v for v in y_vals if v is not None]
    y_ac1 = abs(pearson(y_clean[:-1], y_clean[1:])) if len(y_clean) > 5 else 0.0

    max_feat_ac1 = 0.0
    max_feat_name = None
    cols = [c for c in rows[0].keys() if c != args.target][:50]
    for col in cols:
        xs = [parse_float(r[col]) for r in rows]
        xc = [v for v in xs if v is not None]
        if len(xc) > 10:
            ac = abs(pearson(xc[:-1], xc[1:]))
            if ac > max_feat_ac1:
                max_feat_ac1 = ac
                max_feat_name = col

    sequential = (y_ac1 >= args.threshold) or (max_feat_ac1 >= max(args.threshold, 0.70))
    out = {
        "check": "temporal_autocorrelation",
        "target_lag1_abs_r": round(y_ac1, 5),
        "top_feature": max_feat_name,
        "top_feature_lag1_abs_r": round(max_feat_ac1, 5),
        "threshold": args.threshold,
        "recommended_split": "chronological_with_embargo_gap" if sequential else "stratified_or_grouped_kfold",
        "verdict": "WARN_SEQUENTIAL" if sequential else "PASS_IID",
    }
    print(json.dumps(out, indent=2))


def cmd_calibration(args: argparse.Namespace) -> None:
    y = read_floats(args.y_true)
    p = read_floats(args.y_prob)
    if len(y) != len(p) or not y:
        print("ERROR: y-true and y-prob must have identical non-zero length.", file=sys.stderr)
        sys.exit(1)
    n = len(y)
    eps = 1e-15
    ll = 0.0
    brier = 0.0
    for yi, pi in zip(y, p):
        pc = min(max(pi, eps), 1.0 - eps)
        ll += -(yi * math.log(pc) + (1.0 - yi) * math.log(1.0 - pc))
        brier += (yi - pi) ** 2
    ll /= n
    brier /= n

    bins = args.bins
    ece = 0.0
    for b in range(bins):
        lo = b / bins
        hi = (b + 1) / bins
        idxs = [i for i, pi in enumerate(p) if (lo <= pi < hi) or (b == bins - 1 and pi == 1.0)]
        if not idxs:
            continue
        avg_p = sum(p[i] for i in idxs) / len(idxs)
        avg_y = sum(y[i] for i in idxs) / len(idxs)
        ece += (len(idxs) / n) * abs(avg_p - avg_y)

    # Extreme tail bias (top 5% and bottom 5% predicted probabilities)
    order = sorted(range(n), key=lambda i: p[i])
    k = max(1, int(0.05 * n))
    lo_idx = order[:k]
    hi_idx = order[-k:]
    lo_bias = (sum(p[i] for i in lo_idx) / k) - (sum(y[i] for i in lo_idx) / k)
    hi_bias = (sum(p[i] for i in hi_idx) / k) - (sum(y[i] for i in hi_idx) / k)
    auc = roc_auc_binary(p, [int(round(v)) for v in y])

    out = {
        "check": "calibration",
        "n": n,
        "logloss": round(ll, 6),
        "brier": round(brier, 6),
        "roc_auc": round(auc, 6) if auc is not None else None,
        "ece": round(ece, 6),
        "bottom_5pct_bias": round(lo_bias, 6),
        "top_5pct_bias": round(hi_bias, 6),
    }
    print(json.dumps(out, indent=2))


def cmd_significance(args: argparse.Namespace) -> None:
    a = read_floats(args.base)
    b = read_floats(args.cand)
    if len(a) != len(b) or len(a) < 5:
        print("ERROR: base and cand loss files must have equal length >= 5.", file=sys.stderr)
        sys.exit(1)
    # Positive d means candidate beats baseline (lower loss)
    d = [ai - bi for ai, bi in zip(a, b)]
    n = len(d)
    mean_d = sum(d) / n
    centered = [x - mean_d for x in d]

    # Newey-West / Bartlett HAC variance estimator (lag=0 reduces to standard paired DM)
    lag = max(0, min(args.hac_lag, n - 1))
    gamma0 = sum(x * x for x in centered) / n
    var_hac = gamma0
    for h in range(1, lag + 1):
        w = 1.0 - h / (lag + 1.0)
        cov = sum(centered[t] * centered[t - h] for t in range(h, n)) / n
        var_hac += 2.0 * w * cov
    se = math.sqrt(max(var_hac, 1e-18) / n)
    z = mean_d / se
    p_val = norm_sf_two_sided(z)

    out = {
        "check": "paired_diebold_mariano",
        "n": n,
        "hac_lag": lag,
        "mean_gain_base_minus_cand": round(mean_d, 6),
        "se": round(se, 6),
        "z_stat": round(z, 4),
        "two_sided_p": round(p_val, 6),
        "verdict": "SIGNIFICANT_WIN" if (mean_d > 0 and p_val < 0.05) else ("SIGNIFICANT_LOSS" if (mean_d < 0 and p_val < 0.05) else "NOT_SIGNIFICANT"),
    }
    print(json.dumps(out, indent=2))


def cmd_suite_check(args: argparse.Namespace) -> None:
    deltas = [float(x.strip()) for x in args.deltas.split(",") if x.strip()]
    if not deltas:
        print("ERROR: provide comma-separated gains (positive = improvement).", file=sys.stderr)
        sys.exit(1)
    n = len(deltas)
    wins = sum(1 for x in deltas if x > args.eps)
    losses = sum(1 for x in deltas if x < -args.eps)
    ties = n - wins - losses
    mean_gain = sum(deltas) / n
    total_pos = sum(x for x in deltas if x > 0)
    max_single = max(deltas)
    max_share = (max_single / total_pos) if total_pos > 0 else 0.0

    # Exact two-sided sign test over non-zero tasks
    k_nz = wins + losses
    if k_nz == 0:
        sign_p = 1.0
    else:
        tail = min(wins, losses)
        prob = sum(math.comb(k_nz, i) for i in range(tail + 1)) / (2 ** k_nz)
        sign_p = min(1.0, 2.0 * prob)

    flags = []
    if max_share > 0.50 and wins > 1:
        flags.append(f"OUTLIER_DOMINATED(1 task carries {max_share*100:.1f}% of total gain)")
    if wins / n < 0.5:
        flags.append(f"LOW_ACTIVATION_RATE({wins}/{n} tasks — claim regime-specific, NOT universal)")
    if sign_p >= 0.05:
        flags.append(f"SIGN_TEST_NS(p={sign_p:.4f}>=0.05 across {n} tasks)")

    out = {
        "check": "suite_honesty",
        "tasks": n,
        "wins": wins,
        "ties": ties,
        "losses": losses,
        "activation_rate": round(wins / n, 4),
        "mean_gain": round(mean_gain, 6),
        "max_single_task_share": round(max_share, 4),
        "exact_sign_test_p": round(sign_p, 6),
        "flags": flags,
        "verdict": "UNIVERSAL_CLAIM_OK" if not flags else "QUALIFY_CLAIM",
    }
    print(json.dumps(out, indent=2))


def main() -> None:
    p = argparse.ArgumentParser(description="MnM Deterministic ML Auditor (Make No Mistake)")
    sub = p.add_subparsers(dest="cmd", required=True)

    pd = sub.add_parser("duplicates", help="Exact row duplicate check between train and val CSVs")
    pd.add_argument("--train", required=True)
    pd.add_argument("--val", required=True)
    pd.add_argument("--drop-cols", default="")
    pd.add_argument("--strict", action="store_true")
    pd.set_defaults(func=cmd_duplicates)

    pl = sub.add_parser("leak-scan", help="Univariate single-feature target leakage scan")
    pl.add_argument("--csv", required=True)
    pl.add_argument("--target", required=True)
    pl.add_argument("--threshold", type=float, default=0.92)
    pl.add_argument("--strict", action="store_true")
    pl.set_defaults(func=cmd_leak_scan)

    pt = sub.add_parser("temporal", help="Lag-1 autocorrelation check to catch sequential datasets")
    pt.add_argument("--csv", required=True)
    pt.add_argument("--target", required=True)
    pt.add_argument("--threshold", type=float, default=0.35)
    pt.set_defaults(func=cmd_temporal)

    pc = sub.add_parser("calibration", help="LogLoss, Brier, ROC-AUC, ECE & extreme-tail bias")
    pc.add_argument("--y-true", required=True)
    pc.add_argument("--y-prob", required=True)
    pc.add_argument("--bins", type=int, default=10)
    pc.set_defaults(func=cmd_calibration)

    ps = sub.add_parser("significance", help="Paired Diebold-Mariano test with optional Newey-West HAC lag")
    ps.add_argument("--base", required=True)
    ps.add_argument("--cand", required=True)
    ps.add_argument("--hac-lag", type=int, default=0)
    ps.set_defaults(func=cmd_significance)

    psu = sub.add_parser("suite-check", help="Check activation rate, outlier dominance & exact sign-test p-value")
    psu.add_argument("--deltas", required=True, help="Comma-separated gains (positive = improvement)")
    psu.add_argument("--eps", type=float, default=1e-6)
    psu.set_defaults(func=cmd_suite_check)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
