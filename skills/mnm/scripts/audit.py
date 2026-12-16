#!/usr/bin/env python3
"""MnM (Make No Mistake) deterministic ML data, leakage, calibration & significance auditor.

Zero required external packages (pure Python 3.9+ stdlib).

Subcommands:
  audit.py duplicates   --train train.csv --val val.csv [--drop-cols id,target] [--strict] [--audit-log .mnm/audits.jsonl]
  audit.py groups       --train train.csv|.jsonl --val val.csv|.jsonl --group-col user_id [--strict] [--audit-log .mnm/audits.jsonl]
  audit.py tuned-on     --tuned tuned.txt|.jsonl|.csv|dir/ --eval eval.txt [--field id] [--strict] [--audit-log .mnm/audits.jsonl]
  audit.py leak-scan    --csv data.csv --target y [--threshold 0.92] [--mi-threshold 0.85] [--strict] [--audit-log .mnm/audits.jsonl]
  audit.py temporal     --csv data.csv --target y [--threshold 0.35] [--audit-log .mnm/audits.jsonl]
  audit.py calibration  --y-true y.txt --y-prob p.txt [--bins 10] [--audit-log .mnm/audits.jsonl]
  audit.py significance --base loss_a.txt --cand loss_b.txt [--hac-lag 0] [--audit-log .mnm/audits.jsonl]
  audit.py suite-check  --deltas 0.015,0.016,0.000,... [--eps 1e-6] [--audit-log .mnm/audits.jsonl]
  audit.py near-dup     --train a.jsonl|a.txt|dir/ --val b.jsonl|b.txt|dir/ [--field prompt] [--threshold 0.8] [--strict] [--audit-log ...]
  audit.py judge-agreement --judge judge.txt --human human.txt [--human2 human_b.txt] [--audit-log ...]
"""

import argparse
import bisect
import csv
import hashlib
import io
import json
import math
import random
import re
import sys
import zlib
from collections import Counter, defaultdict
from pathlib import Path
from typing import Callable, Dict, List, Optional, Sequence, Tuple

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from jsonl import now  # noqa: E402

DATE_RE = re.compile(
    r"^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[T\s]\d{1,2}:\d{2}(?::\d{2})?)?"
)
TIME_COL_HINT_RE = re.compile(r"(?:^|_)(?:date|time|timestamp|ts|created|updated|epoch|day|week|month|year)(?:$|_)", re.I)


csv.field_size_limit(2 ** 31 - 1)  # the default refuses a cell over 128 KB, such as a long document


def stop(msg: str) -> None:
    print(f"ERROR: {msg}", file=sys.stderr)
    sys.exit(1)


def read_text(path) -> str:
    """A text file however Windows tools saved it: UTF-8 with or without a byte order mark, UTF-16 (PowerShell's `>`), or an
    old code page. Nothing is dropped, so two different files never look the same."""
    raw = Path(path).read_bytes()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16")
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("latin-1")


def text_lines(path) -> List[str]:
    """Lines as editors count them. str.splitlines also breaks at characters that may stand inside a line (U+2028)."""
    return read_text(path).replace("\r\n", "\n").replace("\r", "\n").split("\n")


def read_csv(path) -> Tuple[List[str], List[dict]]:
    reader = csv.DictReader(io.StringIO(read_text(path), newline=""))
    return [c for c in (reader.fieldnames or [])], list(reader)


def read_floats(path: str) -> List[float]:
    """Numbers, one per line or separated by commas. Anything else stops the check: a NaN in a comparison would answer
    "not significant" instead of "broken"."""
    lines = [ln.strip() for ln in text_lines(path) if ln.strip()]
    if len(lines) > 1 and all(re.fullmatch(r"-?\d+,\d+", ln) for ln in lines):
        stop(f"{path}: is `{lines[0]}` one number or two? Write decimals with a point, and one number per line.")
    out = []
    for i, ln in enumerate(lines, 1):
        for x in filter(None, (t.strip() for t in ln.split(","))):
            try:
                v = float(x)
            except ValueError:
                stop(f"{path}, line {i}: `{x[:40]}` is not a number. The file holds numbers only, no header.")
            if not math.isfinite(v):
                stop(f"{path}, line {i}: {x} is not a finite number. Find out why it is there before you compare anything.")
            out.append(v)
    return out


def parse_float(val: Optional[str]) -> Optional[float]:
    if val is None:
        return None
    s = val.strip()
    if not s or s.lower() in ("nan", "na", "null", "none", "inf", "-inf"):
        return None
    try:
        v = float(s)
        return v if math.isfinite(v) else None
    except ValueError:
        return None


def file_sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()[:16]


def write_receipt(audit_log: Optional[str], out: dict, input_files: Optional[Dict[str, str]] = None) -> None:
    if not audit_log:
        return
    p = Path(audit_log)
    p.parent.mkdir(parents=True, exist_ok=True)
    ts = now()
    hashes = {}
    for k, fpath in (input_files or {}).items():
        if fpath and Path(fpath).exists():
            hashes[k] = file_sha256(fpath)
    payload_str = json.dumps({"check": out.get("check"), "verdict": out.get("verdict"), "hashes": hashes, "ts": ts}, sort_keys=True)
    aid = f"aud_{hashlib.blake2b(payload_str.encode('utf-8'), digest_size=6).hexdigest()}"
    rec = {
        "audit_id": aid,
        "timestamp_utc": ts,
        "check": out.get("check"),
        "verdict": out.get("verdict"),
        "input_hashes": hashes,
        "result": out,
    }
    import chain  # sibling module: keeps receipts tamper-evident

    chain.append(p, [rec])
    out["audit_id"] = aid


def finish(args: argparse.Namespace, out: dict, files: Optional[Dict[str, str]] = None, fail_on: Sequence[str] = ()) -> None:
    """Every check ends here: save the receipt, print the result, and with --strict exit 2 on a verdict in `fail_on`."""
    write_receipt(args.audit_log, out, files)
    print(json.dumps(out, indent=2))
    if out["verdict"] in fail_on and args.strict:
        sys.exit(2)


def pearson(xs: Sequence[float], ys: Sequence[float]) -> float:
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


def roc_auc_binary(scores: Sequence[float], labels: Sequence[int]) -> Optional[float]:
    pairs = sorted(zip(scores, labels), key=lambda t: t[0])
    n_pos = sum(1 for _, y in pairs if y == 1)
    n_neg = len(pairs) - n_pos
    if n_pos == 0 or n_neg == 0:
        return None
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


def quantile_bins(xs: Sequence[float], max_bins: int = 10) -> List[int]:
    n = len(xs)
    if n == 0:
        return []
    uniq = sorted(set(xs))
    if len(uniq) <= max_bins:
        idx_map = {v: i for i, v in enumerate(uniq)}
        return [idx_map[x] for x in xs]
    sorted_xs = sorted(xs)
    edges = [sorted_xs[int(n * q / max_bins)] for q in range(1, max_bins)]
    # Deduplicate edges
    edges = sorted(set(edges))
    out = []
    for x in xs:
        b = 0
        while b < len(edges) and x > edges[b]:
            b += 1
        out.append(b)
    return out


def theils_u(xs: Sequence, ys: Sequence, min_group_size: int = 2) -> Tuple[float, float]:
    """Compute Theil's uncertainty coefficient U(Y|X) = I(X;Y) / H(Y) over non-singleton groups.

    Returns (u_score, coverage_fraction) so unique ID columns do not produce false-positive 1.0 leaks.
    """
    n_total = len(xs)
    if n_total < 10:
        return 0.0, 0.0
    counts_x = Counter(xs)
    keep = [(x, y) for x, y in zip(xs, ys) if counts_x[x] >= min_group_size]
    coverage = len(keep) / n_total
    if len(keep) < 10 or coverage < 0.15:
        return 0.0, coverage

    n = len(keep)
    cy = Counter(y for _, y in keep)
    h_y = -sum((c / n) * math.log(c / n) for c in cy.values() if c > 0)
    if h_y <= 1e-12:
        return 0.0, coverage

    by_x: Dict = defaultdict(Counter)
    for x, y in keep:
        by_x[x][y] += 1

    h_y_given_x = 0.0
    for _, y_counter in by_x.items():
        nx = sum(y_counter.values())
        hx = -sum((c / nx) * math.log(c / nx) for c in y_counter.values() if c > 0)
        h_y_given_x += (nx / n) * hx

    mi = max(0.0, h_y - h_y_given_x)
    return min(1.0, mi / h_y), coverage


def eta_squared(groups: Sequence, ys: Sequence[float], min_group_size: int = 2) -> Tuple[float, float]:
    """Variance explained R^2 = 1 - SS_within / SS_total for categorical/binned X -> continuous Y."""
    n_total = len(groups)
    if n_total < 10:
        return 0.0, 0.0
    counts = Counter(groups)
    keep = [(g, y) for g, y in zip(groups, ys) if counts[g] >= min_group_size]
    coverage = len(keep) / n_total
    if len(keep) < 10 or coverage < 0.15:
        return 0.0, coverage

    mean_y = sum(y for _, y in keep) / len(keep)
    ss_tot = sum((y - mean_y) ** 2 for _, y in keep)
    if ss_tot <= 1e-15:
        return 0.0, coverage

    by_g: Dict = defaultdict(list)
    for g, y in keep:
        by_g[g].append(y)
    ss_within = 0.0
    for vals in by_g.values():
        mg = sum(vals) / len(vals)
        ss_within += sum((v - mg) ** 2 for v in vals)
    return max(0.0, min(1.0, 1.0 - ss_within / ss_tot)), coverage


def _betacf(a: float, b: float, x: float) -> float:
    """Lentz's continued fraction for regularized incomplete beta I_x(a, b)."""
    max_iter = 200
    eps = 3.0e-12
    fpmin = 1.0e-30
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0

    def nonzero(v: float) -> float:
        return fpmin if abs(v) < fpmin else v

    c = 1.0
    d = 1.0 / nonzero(1.0 - qab * x / qap)
    h = d
    for m in range(1, max_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 / nonzero(1.0 + aa * d)
        c = nonzero(1.0 + aa / c)
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 / nonzero(1.0 + aa * d)
        c = nonzero(1.0 + aa / c)
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            break
    return h


def betainc(a: float, b: float, x: float) -> float:
    if x <= 0.0:
        return 0.0
    if x >= 1.0:
        return 1.0
    bt = math.exp(
        math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log(1.0 - x)
    )
    if x < (a + 1.0) / (a + b + 2.0):
        return bt * _betacf(a, b, x) / a
    return 1.0 - bt * _betacf(b, a, 1.0 - x) / b


def student_t_sf_two_sided(t_stat: float, df: int) -> float:
    if df <= 0:
        return 1.0
    x = df / (df + t_stat * t_stat)
    return max(0.0, min(1.0, betainc(0.5 * df, 0.5, x)))


def _cell(v: Optional[str]) -> str:
    """One cell for comparing rows. Tools save the same number as 1, 1.0 or 1e0; whole numbers and ids such as 007 stay as they are."""
    s = (v or "").strip()
    if re.fullmatch(r"[-+]?(\d+\.\d*|\.\d+|\d+(?=[eE]))([eE][-+]?\d+)?", s):
        return f"{float(s) + 0.0:.15g}"
    return s


def cmd_duplicates(args: argparse.Namespace) -> None:
    drop = {c.strip() for c in (args.drop_cols or "").split(",") if c.strip()}

    def load(path: str) -> Tuple[List[str], List[dict]]:
        fields, rows = read_csv(path)
        return [c for c in fields if c not in drop], rows

    tr_fields, tr_rows = load(args.train)
    va_fields, va_rows = load(args.val)

    common_cols = sorted(set(tr_fields) & set(va_fields))
    schema_mismatch = sorted(set(tr_fields) ^ set(va_fields))

    if not common_cols or not tr_rows or not va_rows:
        out = {
            "check": "duplicates",
            "train_rows": len(tr_rows),
            "val_rows": len(va_rows),
            "common_columns": len(common_cols),
            "schema_mismatch_cols": schema_mismatch,
            "verdict": "INCONCLUSIVE",
            "reason": "Empty split or zero common columns after --drop-cols",
        }
        finish(args, out, {"train": args.train, "val": args.val}, fail_on=("INCONCLUSIVE",))
        return

    def hash_rows(rows: List[dict]) -> List[str]:
        hashes = []
        for row in rows:
            key = "\x1f".join(_cell(row.get(c)) for c in common_cols)
            hashes.append(hashlib.blake2b(key.encode("utf-8", "replace"), digest_size=12).hexdigest())
        return hashes

    tr_hashes = hash_rows(tr_rows)
    va_hashes = hash_rows(va_rows)
    tr_set = set(tr_hashes)
    va_set = set(va_hashes)

    affected_val_rows = sum(1 for h in va_hashes if h in tr_set)
    unique_overlap = len(tr_set & va_set)
    internal_tr_dups = len(tr_hashes) - len(tr_set)
    internal_va_dups = len(va_hashes) - len(va_set)
    pct = 100.0 * affected_val_rows / len(va_hashes)

    verdict = "PASS" if affected_val_rows == 0 else ("WARN" if pct < 0.5 else "KILL")
    out = {
        "check": "duplicates",
        "train_rows": len(tr_hashes),
        "val_rows": len(va_hashes),
        "common_columns": len(common_cols),
        "schema_mismatch_cols": schema_mismatch,
        "exact_overlap_rows": affected_val_rows,
        "unique_overlap_hashes": unique_overlap,
        "val_overlap_pct": round(pct, 4),
        "internal_train_duplicate_rows": internal_tr_dups,
        "internal_val_duplicate_rows": internal_va_dups,
        "verdict": verdict,
    }
    finish(args, out, {"train": args.train, "val": args.val}, fail_on=("KILL",))


def cmd_groups(args: argparse.Namespace) -> None:
    col = args.group_col

    def load_groups(path: str) -> List[str]:
        if path.lower().endswith(".jsonl"):
            rows = [json.loads(ln) for ln in text_lines(path) if ln.strip()]
            if rows and not any(isinstance(r, dict) and col in r for r in rows):
                print(f"ERROR: group field '{col}' not found in {path}", file=sys.stderr)
                sys.exit(1)
            got = [r.get(col) if isinstance(r, dict) else None for r in rows]
            return ["" if g is None else str(g).strip() for g in got]  # null is no group, not a group named None
        fields, rows = read_csv(path)
        if col not in fields:
            stop(f"group column '{col}' not found in {path}")
        return [(r.get(col) or "").strip() for r in rows]

    tr_g = load_groups(args.train)
    va_g = load_groups(args.val)
    tr_nonempty = [g for g in tr_g if g]
    va_nonempty = [g for g in va_g if g]
    if not tr_nonempty or not va_nonempty:
        out = {
            "check": "group_overlap",
            "group_col": col,
            "verdict": "INCONCLUSIVE",
            "reason": "No non-empty group values found",
        }
        finish(args, out, {"train": args.train, "val": args.val}, fail_on=("INCONCLUSIVE",))
        return

    tr_set = set(tr_nonempty)
    va_set = set(va_nonempty)
    overlap_groups = tr_set & va_set
    affected_val_rows = sum(1 for g in va_nonempty if g in tr_set)
    pct = 100.0 * affected_val_rows / len(va_g)
    verdict = "PASS" if not overlap_groups else "KILL"

    out = {
        "check": "group_overlap",
        "group_col": col,
        "train_groups": len(tr_set),
        "val_groups": len(va_set),
        "overlap_groups": len(overlap_groups),
        "affected_val_rows": affected_val_rows,
        "val_overlap_pct": round(pct, 4),
        "verdict": verdict,
    }
    finish(args, out, {"train": args.train, "val": args.val}, fail_on=("KILL",))


def cmd_tuned_on(args: argparse.Namespace) -> None:
    """Were any of the items behind a reported result also used to tune it?"""
    def items(path: str) -> set:
        if path.lower().endswith(".csv"):
            fields, rows = read_csv(path)
            if args.field not in fields:
                stop(f"{path} needs --field with one of its columns: {', '.join(fields)}")
            return {(r[args.field] or "").strip() for r in rows} - {""}
        return {text.strip() for _, text in load_items(path, args.field)} - {""}

    tuned, evaluated = items(args.tuned), items(args.eval)
    both = sorted(tuned & evaluated)
    out = {"check": "tuning_overlap", "n_tuned": len(tuned), "n_eval": len(evaluated), "n_both": len(both),
           "examples": [x[:80] for x in both[:5]]}
    if not tuned or not evaluated:
        out.update(verdict="INCONCLUSIVE", reason="One of the lists is empty")
    elif both:
        out.update(verdict="KILL", reason="The result is reported on items it was tuned on. Score it on items nobody tuned on")
    else:
        out.update(verdict="PASS", reason="No item was used for both")
    finish(args, out, {k: v for k, v in (("tuned", args.tuned), ("eval", args.eval)) if Path(v).is_file()},
           fail_on=("KILL", "INCONCLUSIVE"))


def load_rows_with_target(args: argparse.Namespace) -> List[dict]:
    rows = read_csv(args.csv)[1]
    if not rows or args.target not in rows[0]:
        print(f"ERROR: target column '{args.target}' not found in {args.csv}", file=sys.stderr)
        sys.exit(1)
    return rows


def cmd_leak_scan(args: argparse.Namespace) -> None:
    rows = load_rows_with_target(args)

    raw_targets = [(r.get(args.target) or "").strip() for r in rows]
    valid_idx = [i for i, v in enumerate(raw_targets) if v and v.lower() not in ("nan", "na", "null", "none")]
    if len(valid_idx) < 10:
        out = {
            "check": "leak_scan",
            "rows": len(valid_idx),
            "features_scanned": 0,
            "flagged": [],
            "verdict": "INCONCLUSIVE",
            "reason": "Fewer than 10 valid target rows",
        }
        finish(args, out, {"csv": args.csv}, fail_on=("INCONCLUSIVE",))
        return

    y_parsed = [parse_float(raw_targets[i]) for i in valid_idx]
    all_numeric_y = all(v is not None for v in y_parsed)
    y_str = [raw_targets[i] for i in valid_idx]
    uniq_str = sorted(set(y_str))

    if len(uniq_str) < 2:
        out = {
            "check": "leak_scan",
            "rows": len(valid_idx),
            "target_type": "constant",
            "features_scanned": 0,
            "flagged": [],
            "verdict": "INCONCLUSIVE",
            "reason": "Target column is constant",
        }
        finish(args, out, {"csv": args.csv}, fail_on=("INCONCLUSIVE",))
        return

    if len(uniq_str) == 2:
        target_type = "binary"
        pos_label = uniq_str[1]
        y_bin = [1 if v == pos_label else 0 for v in y_str]
        y_cat = y_str
        y_num = [float(v) for v in y_bin]
    elif not all_numeric_y or len(uniq_str) <= 20:
        target_type = "multiclass" if not all_numeric_y else "numeric_discrete_or_regression"
        y_bin = None
        y_cat = y_str
        y_num = [float(v) for v in y_parsed] if all_numeric_y else None
    else:
        target_type = "regression"
        y_bin = None
        y_cat = None
        y_num = [float(v) for v in y_parsed]

    cols = [c for c in rows[0].keys() if c is not None and c != args.target]  # None: a row with more cells than the header
    flagged = []
    tests: Dict[str, Tuple[Callable, list]] = {}  # how to score a flagged feature again, with the target shuffled
    high_card_skipped = []
    scanned = 0

    for col in cols:
        vals_raw = [(rows[i].get(col) or "").strip() for i in valid_idx]
        non_missing = [idx for idx, v in enumerate(vals_raw) if v and v.lower() not in ("nan", "na", "null", "none")]
        # An empty cell can give the answer away too: `refund_date` is only filled in for fraud.
        if min(len(non_missing), len(vals_raw) - len(non_missing)) >= 3:
            there = set(non_missing)
            is_there = [i in there for i in range(len(vals_raw))]
            gap = (lambda ys, x=is_there: theils_u(x, ys)[0]) if y_cat is not None else (lambda ys, x=is_there: eta_squared(x, ys)[0])
            ys_all = y_cat if y_cat is not None else y_num
            if gap(ys_all) >= args.mi_threshold:
                flagged.append({"feature": col, "kind": "missing_values", "metric": "theils_u" if y_cat is not None else "eta_squared",
                                "score": round(gap(ys_all), 5)})
                tests[col] = (gap, ys_all)
                scanned += 1
                continue
        if len(non_missing) < 10:
            continue

        num_pairs = [(idx, parse_float(vals_raw[idx])) for idx in non_missing]
        numeric_ratio = sum(1 for _, v in num_pairs if v is not None) / len(non_missing)
        scanned += 1

        if numeric_ratio >= 0.85:
            xs = [v for _, v in num_pairs if v is not None]
            idxs = [idx for idx, v in num_pairs if v is not None]
            if len(xs) < 10 or len(set(xs)) < 2:
                continue

            best_score = 0.0
            best_metric = ""
            if target_type == "binary" and y_bin is not None:
                ys_sub = [y_bin[i] for i in idxs]
                auc = roc_auc_binary(xs, ys_sub)
                if auc is not None:
                    auc_sym = max(auc, 1.0 - auc)
                    best_score, best_metric = auc_sym, "univariate_auc"
                xb = quantile_bins(xs, max_bins=10)
                u_val, _ = theils_u(xb, ys_sub, min_group_size=2)
                if u_val >= args.mi_threshold and u_val > best_score:
                    best_score, best_metric = u_val, "binned_theils_u"
            elif target_type == "multiclass" and y_cat is not None:
                ys_sub = [y_cat[i] for i in idxs]
                xb = quantile_bins(xs, max_bins=10)
                u_val, _ = theils_u(xb, ys_sub, min_group_size=2)
                best_score, best_metric = u_val, "binned_theils_u"
            elif y_num is not None:
                ys_sub = [y_num[i] for i in idxs]
                r_abs = abs(pearson(xs, ys_sub))
                best_score, best_metric = r_abs, "abs_pearson"
                xb = quantile_bins(xs, max_bins=10)
                e2, _ = eta_squared(xb, ys_sub, min_group_size=2)
                if e2 >= args.mi_threshold and e2 > best_score:
                    best_score, best_metric = e2, "binned_eta_sq"

            thresh = args.mi_threshold if best_metric in ("binned_theils_u", "binned_eta_sq") else args.threshold
            if best_score >= thresh:
                flagged.append({"feature": col, "kind": "numeric", "metric": best_metric, "score": round(best_score, 5)})
                tests[col] = ({"univariate_auc": lambda ys, x=xs: max(a := roc_auc_binary(x, ys), 1.0 - a),
                               "binned_theils_u": lambda ys, x=xb: theils_u(x, ys)[0],
                               "abs_pearson": lambda ys, x=xs: abs(pearson(x, ys)),
                               "binned_eta_sq": lambda ys, x=xb: eta_squared(x, ys)[0]}[best_metric], ys_sub)
        else:
            xs_cat = [vals_raw[i] for i in non_missing]
            uniq_ratio = len(set(xs_cat)) / len(xs_cat)
            if y_cat is not None and target_type in ("binary", "multiclass"):
                ys_sub = [y_cat[i] for i in non_missing]
                u_val, cov = theils_u(xs_cat, ys_sub, min_group_size=2)
                if cov < 0.15 and uniq_ratio > 0.85:
                    high_card_skipped.append(col)
                elif u_val >= args.mi_threshold:
                    flagged.append({"feature": col, "kind": "categorical", "metric": "theils_u", "score": round(u_val, 5), "coverage": round(cov, 3)})
                    tests[col] = (lambda ys, x=xs_cat: theils_u(x, ys)[0], ys_sub)
            elif y_num is not None:
                ys_sub = [y_num[i] for i in non_missing]
                e2, cov = eta_squared(xs_cat, ys_sub, min_group_size=2)
                if cov < 0.15 and uniq_ratio > 0.85:
                    high_card_skipped.append(col)
                elif e2 >= args.mi_threshold:
                    flagged.append({"feature": col, "kind": "categorical", "metric": "eta_squared", "score": round(e2, 5), "coverage": round(cov, 3)})
                    tests[col] = (lambda ys, x=xs_cat: eta_squared(x, ys)[0], ys_sub)

    flagged.sort(key=lambda d: d["score"], reverse=True)
    for f in flagged:
        by_luck = _by_luck(*tests[f["feature"]], f["score"])
        if by_luck * scanned > 0.05:  # one positive among 12 rows sits at the top of every sixth column
            f["chance"] = f"a shuffled target scores this high in {by_luck:.1%} of tries, and {scanned} features were scanned"
    sure = [f for f in flagged if "chance" not in f]
    if scanned == 0 or (flagged and not sure):
        verdict = "INCONCLUSIVE"
    else:
        verdict = "KILL" if flagged else "PASS"

    out = {
        "check": "leak_scan",
        "rows": len(valid_idx),
        "target_type": target_type,
        "features_scanned": scanned,
        "high_cardinality_id_like": high_card_skipped,
        "threshold": args.threshold,
        "mi_threshold": args.mi_threshold,
        "flagged": flagged,
        "verdict": verdict,
    }
    if verdict == "INCONCLUSIVE" and flagged:
        out["reason"] = "Too few rows to tell these features from luck. Look at each one, or scan again with more rows."
    finish(args, out, {"csv": args.csv}, fail_on=("KILL", "INCONCLUSIVE"))


def _by_luck(score: Callable, ys: Sequence, seen: float, rounds: int = 1000) -> float:
    """How often a shuffled target scores as high as the real one. Only few rows, or few of the rarer class, can do that by luck."""
    classes = Counter(ys)
    if len(ys) > 200 and (len(classes) > 20 or min(classes.values()) >= 10):
        return 0.0
    rounds = max(20, min(rounds, 400_000 // len(ys)))
    rng, ys = random.Random(0), list(ys)
    hits = 0
    for _ in range(rounds):
        rng.shuffle(ys)
        hits += score(ys) >= seen - 1e-5
    return hits / rounds


def _categorical_lag1_stickiness(vals: Sequence[str]) -> Optional[float]:
    if len(vals) < 10:
        return None
    n = len(vals)
    counts = Counter(vals)
    chance = sum((c / n) ** 2 for c in counts.values())
    if chance >= 0.99:
        return None
    matches = sum(1 for a, b in zip(vals[:-1], vals[1:]) if a == b) / (n - 1)
    return (matches - chance) / (1.0 - chance)


def cmd_temporal(args: argparse.Namespace) -> None:
    rows = load_rows_with_target(args)

    n_rows = len(rows)
    y_raw = [(r.get(args.target) or "").strip() for r in rows]
    y_num = [v for v in (parse_float(s) for s in y_raw) if v is not None]
    y_checked = False
    y_ac1 = 0.0
    y_metric = "target_lag1_abs_r"

    if len(y_num) >= 10 and len(y_num) >= 0.8 * n_rows:
        y_ac1 = abs(pearson(y_num[:-1], y_num[1:]))
        y_checked = True
    else:
        y_nonempty = [s for s in y_raw if s]
        stick = _categorical_lag1_stickiness(y_nonempty)
        if stick is not None:
            y_ac1 = max(0.0, stick)
            y_metric = "target_lag1_categorical_stickiness"
            y_checked = True

    max_feat_ac1 = 0.0
    max_feat_name = None
    numeric_features_checked = 0
    time_or_order_cols = []

    cols = [c for c in rows[0].keys() if c is not None and c != args.target]
    for col in cols:
        raw_col = [(r.get(col) or "").strip() for r in rows]
        nonempty = [s for s in raw_col if s]
        if not nonempty:
            continue

        # Detect ISO dates/timestamps or explicit time column names
        sample = nonempty[: min(50, len(nonempty))]
        date_hits = sum(1 for s in sample if DATE_RE.match(s))
        if date_hits >= 0.8 * len(sample) or TIME_COL_HINT_RE.search(col):
            time_or_order_cols.append(col)

        xc = [v for v in (parse_float(s) for s in raw_col) if v is not None]
        if len(xc) >= 10:
            numeric_features_checked += 1
            ac = abs(pearson(xc[:-1], xc[1:]))
            if ac > max_feat_ac1:
                max_feat_ac1 = ac
                max_feat_name = col
            # Monotonic sequence detector (catches sorted step/id/timestamp columns)
            diffs = [b - a for a, b in zip(xc[:-1], xc[1:])]
            if diffs and (all(d >= 0 for d in diffs) or all(d <= 0 for d in diffs)) and xc[0] != xc[-1]:
                if col not in time_or_order_cols:
                    time_or_order_cols.append(col)

    if n_rows < 20 or (not y_checked and numeric_features_checked == 0):
        out = {
            "check": "temporal_autocorrelation",
            "rows": n_rows,
            "target_checked": y_checked,
            "numeric_features_checked": numeric_features_checked,
            "time_or_order_columns": time_or_order_cols,
            "verdict": "INCONCLUSIVE",
            "reason": "Too few rows (<20) or insufficient scannable target/features to rule out temporal structure",
        }
        finish(args, out, {"csv": args.csv})
        return

    sequential = (y_checked and y_ac1 >= args.threshold) or (max_feat_ac1 >= max(args.threshold, 0.70))
    if sequential:
        verdict = "WARN_SEQUENTIAL"
        rec_split = "chronological_with_embargo_gap"
    elif time_or_order_cols:
        verdict = "WARN_TIME_COLUMN"
        rec_split = "verify_chronological_or_grouped_split"
    else:
        verdict = "NO_LAG1_AUTOCORR_DETECTED"
        rec_split = "stratified_or_grouped_kfold_after_checking_entity_ids"

    out = {
        "check": "temporal_autocorrelation",
        "rows": n_rows,
        "target_metric": y_metric,
        "target_lag1_abs_r": round(y_ac1, 5),
        "numeric_features_checked": numeric_features_checked,
        "top_feature": max_feat_name,
        "top_feature_lag1_abs_r": round(max_feat_ac1, 5),
        "time_or_order_columns": time_or_order_cols,
        "threshold": args.threshold,
        "recommended_split": rec_split,
        "verdict": verdict,
    }
    finish(args, out, {"csv": args.csv})


def cmd_calibration(args: argparse.Namespace) -> None:
    y = read_floats(args.y_true)
    p = read_floats(args.y_prob)
    if len(y) != len(p) or not y:
        print("ERROR: y-true and y-prob must have identical non-zero length.", file=sys.stderr)
        sys.exit(1)

    bad_y = [v for v in y if abs(v) > 1e-9 and abs(v - 1.0) > 1e-9]
    if bad_y:
        print("ERROR: y-true must contain binary labels in {0, 1} for binary calibration.", file=sys.stderr)
        sys.exit(1)
    bad_p = [v for v in p if not (0.0 <= v <= 1.0)]
    if bad_p:
        print(
            f"ERROR: y-prob contains {len(bad_p)} values outside [0, 1] (e.g. {bad_p[0]}). "
            "Did you pass raw logits instead of probabilities?",
            file=sys.stderr,
        )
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

    bins = max(1, args.bins)
    ece = 0.0
    spread = []  # per bin: its share of the rows, and how far its hit rate strays when every probability is right
    for b in range(bins):
        lo = b / bins
        hi = (b + 1) / bins
        idxs = [i for i, pi in enumerate(p) if (lo <= pi < hi) or (b == bins - 1 and pi == 1.0)]
        if not idxs:
            continue
        avg_p = sum(p[i] for i in idxs) / len(idxs)
        avg_y = sum(y[i] for i in idxs) / len(idxs)
        ece += (len(idxs) / n) * abs(avg_p - avg_y)
        spread.append((len(idxs) / n, math.sqrt(sum(p[i] * (1 - p[i]) for i in idxs)) / len(idxs)))
    # Few rows give an ECE above zero even for perfect probabilities, so compare it with what those would give.
    rng = random.Random(0)
    by_luck = sorted(sum(w * abs(rng.gauss(0, sd)) for w, sd in spread) for _ in range(2000))[1899]
    off = ece > by_luck + 1e-9 and ece > 0.01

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
        "ece_if_calibrated_95pct": round(by_luck, 6),
        "bottom_5pct_bias": round(lo_bias, 6),
        "top_5pct_bias": round(hi_bias, 6),
        "verdict": "WARN" if off else "OK",
        "reason": "The probabilities are off by more than luck explains: recalibrate, or don't read them as probabilities" if off else
                  f"The error is within what {n} rows show for perfect probabilities. That is no proof of calibration when rows are few",
    }
    finish(args, out, {"y_true": args.y_true, "y_prob": args.y_prob})


def cmd_significance(args: argparse.Namespace) -> None:
    a = read_floats(args.base)
    b = read_floats(args.cand)
    if len(a) != len(b) or len(a) < 5:
        print("ERROR: base and cand loss files must have equal length >= 5.", file=sys.stderr)
        sys.exit(1)

    higher = args.goal == "max"
    d = [bi - ai if higher else ai - bi for ai, bi in zip(a, b)]
    gain_key = "mean_gain_cand_minus_base" if higher else "mean_gain_base_minus_cand"
    n = len(d)
    mean_d = sum(d) / n
    centered = [x - mean_d for x in d]

    lag = max(0, min(args.hac_lag, n - 1))
    if lag == 0:
        var_hat = sum(x * x for x in centered) / max(1, n - 1)
    else:
        gamma0 = sum(x * x for x in centered) / n
        var_hat = gamma0
        for h in range(1, lag + 1):
            w = 1.0 - h / (lag + 1.0)
            cov = sum(centered[t] * centered[t - h] for t in range(h, n)) / n
            var_hat += 2.0 * w * cov

    size = max(max(map(abs, a)), max(map(abs, b)))  # rounding noise grows with the numbers themselves
    if max(map(abs, centered)) <= 1e-12 * size:
        if abs(mean_d) <= 1e-12 * size:
            t_stat = 0.0
            p_val = 1.0
            verdict = "NOT_SIGNIFICANT"
        else:  # the same gain every time: a t-test divides by zero here, so count signs; n equal signs happen by luck in 2 of 2^n
            t_stat = float("inf") if mean_d > 0 else float("-inf")
            p_val = 2.0 ** (1 - n)
            verdict = "NOT_SIGNIFICANT" if p_val >= 0.05 else "SIGNIFICANT_WIN" if mean_d > 0 else "SIGNIFICANT_LOSS"
        out = {
            "check": "paired_diebold_mariano_hln",
            "n": n,
            "df": n - 1,
            "hac_lag": lag,
            gain_key: float(f"{mean_d:.6g}"),
            "se": 0.0,
            "t_stat": "inf" if math.isinf(t_stat) and t_stat > 0 else ("-inf" if math.isinf(t_stat) else round(t_stat, 4)),
            "two_sided_p": round(p_val, 6),
            "note": "ZERO_VARIANCE_DIFF",
            "verdict": verdict,
        }
        if mean_d:
            out["reason"] = "Every pair differs by the same amount. Check that the runs really differ; p is the sign test's"
        finish(args, out, {"base": args.base, "cand": args.cand})
        return

    se = math.sqrt(var_hat / n)
    raw_stat = mean_d / se
    # Harvey-Leybourne-Newbold (HLN) small-sample correction factor for horizon h = lag + 1
    h_hor = lag + 1
    hln_num = n + 1.0 - 2.0 * h_hor + (h_hor * (h_hor - 1.0)) / n
    hln_factor = math.sqrt(max(hln_num, 1.0) / n) if lag > 0 else 1.0
    t_stat = raw_stat * hln_factor
    p_val = student_t_sf_two_sided(t_stat, df=n - 1)

    out = {
        "check": "paired_diebold_mariano_hln",
        "n": n,
        "df": n - 1,
        "hac_lag": lag,
        gain_key: float(f"{mean_d:.6g}"),
        "se": float(f"{se:.6g}"),
        "t_stat": round(t_stat, 4),
        "z_stat": round(t_stat, 4),
        "two_sided_p": round(p_val, 6),
        "verdict": "SIGNIFICANT_WIN" if (mean_d > 0 and p_val < 0.05) else ("SIGNIFICANT_LOSS" if (mean_d < 0 and p_val < 0.05) else "NOT_SIGNIFICANT"),
    }
    r1 = pearson(d[:-1], d[1:])
    if lag == 0 and n >= 20 and r1 > 2 / math.sqrt(n):
        out["warning"] = (f"Neighbouring differences move together (r={r1:.2f}), so these are fewer than {n} independent rows. "
                          "If the order means something (time, the same document), use --hac-lag or checks.py cluster-ci")
    finish(args, out, {"base": args.base, "cand": args.cand})


def cmd_suite_check(args: argparse.Namespace) -> None:
    deltas = [parse_float(x) for x in args.deltas.split(",") if x.strip()]
    if not deltas or None in deltas:
        stop("provide comma-separated gains (positive = improvement). Every task needs a number: a failed task is a loss, not a gap.")
    n = len(deltas)
    wins = sum(1 for x in deltas if x > args.eps)
    losses = sum(1 for x in deltas if x < -args.eps)
    ties = n - wins - losses
    mean_gain = sum(deltas) / n
    sorted_d = sorted(deltas)
    median_gain = sorted_d[n // 2] if n % 2 == 1 else 0.5 * (sorted_d[n // 2 - 1] + sorted_d[n // 2])
    total_pos = sum(x for x in deltas if x > 0)
    max_single = max(deltas)
    worst_loss = min(deltas)
    max_share = (max_single / total_pos) if total_pos > 0 else 0.0

    k_nz = wins + losses
    if k_nz == 0:
        sign_p = 1.0
    else:
        tail = min(wins, losses)
        prob = sum(math.comb(k_nz, i) for i in range(tail + 1)) / (2 ** k_nz)
        sign_p = min(1.0, 2.0 * prob)

    flags = []
    if mean_gain <= 0.0:
        flags.append(f"MEAN_GAIN_NONPOSITIVE(mean={mean_gain:.6f}<=0)")
    if median_gain <= 0.0:
        flags.append(f"MEDIAN_GAIN_NONPOSITIVE(median={median_gain:.6f}<=0)")
    if worst_loss < -args.eps and total_pos > 0 and abs(worst_loss) >= total_pos:
        flags.append(f"CATASTROPHIC_LOSS(worst={worst_loss:.6f} wipes out total_pos={total_pos:.6f})")
    if wins <= losses:
        flags.append(f"WINS_DO_NOT_EXCEED_LOSSES({wins}W/{losses}L)")
    if max_share > 0.50 and wins > 1:
        flags.append(f"OUTLIER_DOMINATED(1 task carries {max_share*100:.1f}% of total gain)")
    if wins / n < 0.5:
        flags.append(f"LOW_ACTIVATION_RATE({wins}/{n} tasks: claim regime-specific, NOT universal)")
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
        "median_gain": round(median_gain, 6),
        "worst_loss": round(worst_loss, 6),
        "max_single_task_share": round(max_share, 4),
        "exact_sign_test_p": round(sign_p, 6),
        "flags": flags,
        "verdict": "UNIVERSAL_CLAIM_OK" if not flags else "QUALIFY_CLAIM",
    }
    finish(args, out)


# ---------------------------------------------------------------------------
# Any-modality checks: near-duplicate items and model-judge agreement
# ---------------------------------------------------------------------------

def load_items(path: str, field: Optional[str] = None) -> List[Tuple[str, str]]:
    """Return (item_id, text) pairs from a .jsonl file, a text file (one item per line) or a directory (one item per file).

    Any modality works if it is exported as text first: prompts, code, captions, perceptual hashes, SMILES, token ids.
    A file that is not text counts by its content hash: it matches only an identical file.
    """
    pth = Path(path)
    if pth.is_dir():
        files = sorted(f for f in pth.rglob("*") if f.is_file())
        return [(f.relative_to(pth).as_posix(), _file_item(f)) for f in files]
    items: List[Tuple[str, str]] = []
    if pth.suffix.lower() == ".jsonl":
        found = False
        for i, line in enumerate(text_lines(pth)):
            if not line.strip():
                continue
            rec = json.loads(line)
            if field:
                found = found or (isinstance(rec, dict) and field in rec)
                val = rec.get(field) if isinstance(rec, dict) else None
                val = "" if val is None else val
            else:
                val = rec if isinstance(rec, str) else json.dumps(rec, sort_keys=True)
            items.append((str(rec.get("id", i)) if isinstance(rec, dict) else str(i), val if isinstance(val, str) else json.dumps(val, sort_keys=True)))
        if field and items and not found:  # every item would be empty, and empty items all look the same
            stop(f"no record in {path} has a field '{field}'")
        return items
    for i, line in enumerate(text_lines(pth)):
        if line.strip():
            items.append((str(i), line))
    return items


def _file_item(path: Path) -> str:
    raw = path.read_bytes()
    if b"\0" in raw and raw[:2] not in (b"\xff\xfe", b"\xfe\xff"):
        return "binary file " + hashlib.sha256(raw).hexdigest().translate(str.maketrans("0123456789", "ghijklmnop"))  # no digits: not a number to compare
    return read_text(path)


def _normalize(text: str) -> str:
    return re.sub(r"\s+", " ", text.lower()).strip()


def _shingles(text: str, n: int) -> set:
    if len(text) <= n:
        return {zlib.crc32(text.encode("utf-8", "replace"))}
    return {zlib.crc32(text[i:i + n].encode("utf-8", "replace")) for i in range(len(text) - n + 1)}


def cmd_near_dup(args: argparse.Namespace) -> None:
    tr = load_items(args.train, args.field)
    va = load_items(args.val, args.field)
    files = {"train": args.train, "val": args.val}
    hashed = files if all(Path(f).is_file() for f in files.values()) else None  # a folder has no single hash
    empty = sum(not t.strip() for _, t in tr + va)  # an empty answer is in both splits without having leaked
    tr, va = [x for x in tr if x[1].strip()], [x for x in va if x[1].strip()]
    if not tr or not va:
        out = {"check": "near_dup", "train_items": len(tr), "val_items": len(va), "verdict": "INCONCLUSIVE", "reason": "Empty split or missing --field"}
        finish(args, out, hashed, fail_on=("INCONCLUSIVE",))
        return

    tr_norm = [_normalize(t) for _, t in tr]
    va_norm = [_normalize(t) for _, t in va]
    tr_exact = set(tr_norm)

    # Bottom-k sketches find candidates; exact Jaccard on full shingle sets confirms them. Pieces that many items share,
    # such as a long instruction above every prompt, say nothing about a copy: they stay out of the sketch, and out of the
    # comparison when they make up most of an item.
    k = 32
    tr_sh = [_shingles(t, args.ngram) for t in tr_norm]
    shared_by = Counter(h for sh in tr_sh for h in sh)
    cap = max(50, len(tr) // 100)
    own = lambda sh: {h for h in sh if shared_by.get(h, 0) <= cap}
    sketch = lambda sh: sorted(h for h in sh if 0 < shared_by.get(h, 0) <= cap)[:k]
    postings: Dict[int, List[int]] = defaultdict(list)
    for idx, sh in enumerate(tr_sh):
        for h in sketch(sh):
            postings[h].append(idx)
    by_size = sorted(range(len(tr_sh)), key=lambda i: len(tr_sh[i]))
    sizes = [len(tr_sh[i]) for i in by_size]

    exact_hits, near_hits, examples = 0, 0, []
    for (vid, _), vt in zip(va, va_norm):
        if vt in tr_exact:
            exact_hits += 1
            if len(examples) < 5:
                examples.append({"val": vid, "similarity": 1.0})
            continue
        vs = _shingles(vt, args.ngram)
        counts: Counter = Counter()
        for h in sketch(vs):
            counts.update(postings.get(h, ()))
        close = [idx for idx, _ in counts.most_common(20)]
        mine = own(vs)
        most_shared = len(mine) < 0.5 * len(vs)
        if most_shared and len(mine) < args.ngram:  # nothing of its own: one of many copies, so compare those of its length
            at = bisect.bisect_left(sizes, len(vs))
            close, most_shared = by_size[max(0, at - 100):at + 100], False
        if most_shared:
            vs = mine
        best, best_idx = 0.0, None
        for idx in close:
            ts = own(tr_sh[idx]) if most_shared else tr_sh[idx]
            j = len(vs & ts) / len(vs | ts)
            if j > best:
                best, best_idx = j, idx
        if best >= args.threshold:
            near_hits += 1
            if len(examples) < 5:
                examples.append({"val": vid, "train": tr[best_idx][0], "similarity": round(best, 3)})

    affected = exact_hits + near_hits
    pct = 100.0 * affected / len(va)
    verdict = "PASS" if affected == 0 else ("WARN" if pct < 0.5 else "KILL")
    out = {
        "check": "near_dup",
        "train_items": len(tr),
        "val_items": len(va),
        "exact_overlap": exact_hits,
        "near_overlap": near_hits,
        "empty_items_skipped": empty,
        "val_overlap_pct": round(pct, 4),
        "threshold_jaccard": args.threshold,
        "char_ngram": args.ngram,
        "examples": examples,
        "verdict": verdict,
    }
    finish(args, out, hashed, fail_on=("KILL",))


def _ranks(xs: Sequence[float]) -> List[float]:
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    ranks = [0.0] * len(xs)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        for k in range(i, j + 1):
            ranks[order[k]] = (i + j) / 2.0 + 1.0
        i = j + 1
    return ranks


def spearman(xs: Sequence[float], ys: Sequence[float]) -> float:
    return pearson(_ranks(xs), _ranks(ys))


def cohen_kappa(a: Sequence[str], b: Sequence[str]) -> float:
    n = len(a)
    po = sum(1 for x, y in zip(a, b) if x == y) / n
    ca, cb = Counter(a), Counter(b)
    pe = sum(ca[c] * cb.get(c, 0) for c in ca) / (n * n)
    return 1.0 if pe >= 1.0 else (po - pe) / (1.0 - pe)


def _agreement(a: List[str], b: List[str], numeric: bool) -> float:
    if numeric:
        return spearman([float(x) for x in a], [float(x) for x in b])
    return cohen_kappa(a, b)


def cmd_judge_agreement(args: argparse.Namespace) -> None:
    def lines(path: str) -> List[str]:
        out = [ln.strip() for ln in text_lines(path)]
        while out and not out[-1]:
            out.pop()
        gap = next((i for i, ln in enumerate(out, 1) if not ln), None)
        if gap:  # dropping it would shift every later line and compare different items
            stop(f"{path}: line {gap} is empty. Give every item a line, and leave out an unscored item in all files.")
        return out

    judge, human = lines(args.judge), lines(args.human)
    human2 = lines(args.human2) if args.human2 else None
    files = {"judge": args.judge, "human": args.human}
    if args.human2:
        files["human2"] = args.human2
    n = len(judge)
    if n != len(human) or (human2 is not None and len(human2) != n):
        stop("judge and human files must have the same number of lines, in the same item order.")

    numeric = all(parse_float(x) is not None for x in judge + human + (human2 or []))
    stat = "spearman" if numeric else "cohen_kappa"
    judge_h = _agreement(judge, human, numeric)
    out = {"check": "judge_agreement", "items": n, "statistic": stat, "judge_vs_human": round(judge_h, 4)}

    if numeric and n > 3:
        z = math.atanh(max(-0.999999, min(0.999999, judge_h)))
        se = 1.0 / math.sqrt(n - 3)
        out["judge_vs_human_95ci"] = [round(math.tanh(z - 1.96 * se), 4), round(math.tanh(z + 1.96 * se), 4)]
    elif not numeric and n:
        po = sum(x == y for x, y in zip(judge, human)) / n
        chance = sum(c * Counter(human)[k] for k, c in Counter(judge).items()) / (n * n)
        if chance < 1:
            se = math.sqrt(po * (1 - po) / n) / (1 - chance)
            out["judge_vs_human_95ci"] = [round(max(-1.0, judge_h - 1.96 * se), 4), round(min(1.0, judge_h + 1.96 * se), 4)]

    if human2 is not None:
        ceiling = _agreement(human, human2, numeric)
        judge_h2 = _agreement(judge, human2, numeric)
        out["human_vs_human"] = round(ceiling, 4)
        out["judge_vs_human2"] = round(judge_h2, 4)
        mean_judge = (judge_h + judge_h2) / 2.0
        out["judge_share_of_human_ceiling"] = round(mean_judge / ceiling, 4) if ceiling > 0 else None
        if ceiling < 0.4:
            verdict, reason = "WARN", "Humans disagree with each other; the target itself is ill-defined"
        elif mean_judge >= 0.8 * ceiling:
            verdict, reason = "PASS", "Judge agrees with humans nearly as well as humans agree with each other"
        elif mean_judge >= 0.6 * ceiling:
            verdict, reason = "WARN", "Judge tracks humans loosely; trust large gains only"
        else:
            verdict, reason = "KILL", "Judge disagrees with humans; optimising it optimises the wrong thing"
    else:
        lo = out.get("judge_vs_human_95ci", [judge_h])[0]
        if judge_h >= 0.6 and lo >= 0.4:
            verdict, reason = "PASS", "Strong agreement with human labels"
        elif judge_h >= 0.4:
            verdict, reason = "WARN", "Moderate agreement; add a second human rater to measure the ceiling"
        else:
            verdict, reason = "KILL", "Judge disagrees with humans; optimising it optimises the wrong thing"
    if n < 30:
        verdict, reason = "INCONCLUSIVE", f"Only {n} items; label at least 30 (50-100 recommended)"
    elif len(set(judge) | set(human)) == 1:
        verdict, reason = "INCONCLUSIVE", "Every item got the same label, so this can't show a judge that always says that. Add items of the other kinds"
    out["verdict"] = verdict
    out["reason"] = reason
    finish(args, out, files)


def main() -> None:
    p = argparse.ArgumentParser(description="MnM Deterministic ML Auditor (Make No Mistake)")
    sub = p.add_subparsers(dest="cmd", required=True)

    pd = sub.add_parser("duplicates", help="Exact row duplicate check between train and val CSVs")
    pd.add_argument("--train", required=True)
    pd.add_argument("--val", required=True)
    pd.add_argument("--drop-cols", default="")
    pd.add_argument("--strict", action="store_true")
    pd.add_argument("--audit-log", default=None, help="Optional JSONL path to append verifiable audit receipt")
    pd.set_defaults(func=cmd_duplicates)

    pg = sub.add_parser("groups", help="Entity/group ID overlap between train and val (CSV column or JSONL field)")
    pg.add_argument("--train", required=True)
    pg.add_argument("--val", required=True)
    pg.add_argument("--group-col", required=True)
    pg.add_argument("--strict", action="store_true")
    pg.add_argument("--audit-log", default=None)
    pg.set_defaults(func=cmd_groups)

    pu = sub.add_parser("tuned-on", help="Is a result reported on items that were used for tuning? Compares two lists of ids, hashes or items")
    pu.add_argument("--tuned", required=True, help="Items used to tune prompts, settings or thresholds, or to pick the winner")
    pu.add_argument("--eval", required=True, help="Items the reported number comes from")
    pu.add_argument("--field", default=None, help="Id column (.csv) or field (.jsonl)")
    pu.add_argument("--strict", action="store_true")
    pu.add_argument("--audit-log", default=None)
    pu.set_defaults(func=cmd_tuned_on)

    pl = sub.add_parser("leak-scan", help="Univariate & nonlinear/categorical single-feature target leakage scan")
    pl.add_argument("--csv", required=True)
    pl.add_argument("--target", required=True)
    pl.add_argument("--threshold", type=float, default=0.92)
    pl.add_argument("--mi-threshold", type=float, default=0.85)
    pl.add_argument("--strict", action="store_true")
    pl.add_argument("--audit-log", default=None)
    pl.set_defaults(func=cmd_leak_scan)

    pt = sub.add_parser("temporal", help="Lag-1 autocorrelation, stickiness & time/order column detector")
    pt.add_argument("--csv", required=True)
    pt.add_argument("--target", required=True)
    pt.add_argument("--threshold", type=float, default=0.35)
    pt.add_argument("--audit-log", default=None)
    pt.set_defaults(func=cmd_temporal)

    pc = sub.add_parser("calibration", help="Binary LogLoss, Brier, ROC-AUC, ECE & extreme-tail bias")
    pc.add_argument("--y-true", required=True)
    pc.add_argument("--y-prob", required=True)
    pc.add_argument("--bins", type=int, default=10)
    pc.add_argument("--audit-log", default=None)
    pc.set_defaults(func=cmd_calibration)

    ps = sub.add_parser("significance", help="Paired HLN Diebold-Mariano Student-t test with optional Newey-West HAC lag")
    ps.add_argument("--base", required=True)
    ps.add_argument("--cand", required=True)
    ps.add_argument("--goal", choices=["min", "max"], default="min", help="min for losses (default), max for scores such as accuracy")
    ps.add_argument("--hac-lag", type=int, default=0)
    ps.add_argument("--audit-log", default=None)
    ps.set_defaults(func=cmd_significance)

    psu = sub.add_parser("suite-check", help="Check mean/median gain, catastrophic loss, outlier dominance & sign test")
    psu.add_argument("--deltas", required=True, help="Comma-separated gains (positive = improvement)")
    psu.add_argument("--eps", type=float, default=1e-6)
    psu.add_argument("--audit-log", default=None)
    psu.set_defaults(func=cmd_suite_check)

    pn = sub.add_parser("near-dup", help="Exact + near-duplicate train/val overlap for text, code or any items exported as text")
    pn.add_argument("--train", required=True, help=".jsonl, .txt (one item per line) or a directory (one item per file)")
    pn.add_argument("--val", required=True)
    pn.add_argument("--field", default=None, help="JSONL field to compare, e.g. prompt or code")
    pn.add_argument("--threshold", type=float, default=0.8, help="Character n-gram Jaccard at or above which items count as near-duplicates")
    pn.add_argument("--ngram", type=int, default=5)
    pn.add_argument("--strict", action="store_true")
    pn.add_argument("--audit-log", default=None)
    pn.set_defaults(func=cmd_near_dup)

    pj = sub.add_parser("judge-agreement", help="Does a model judge (LLM, VLM, classifier) agree with human labels or scores?")
    pj.add_argument("--judge", required=True, help="One score or label per line, same item order as --human")
    pj.add_argument("--human", required=True)
    pj.add_argument("--human2", default=None, help="Second human rater: measures the agreement ceiling")
    pj.add_argument("--audit-log", default=None)
    pj.set_defaults(func=cmd_judge_agreement)

    argv = sys.argv[1:]
    for i, x in enumerate(argv[:-1]):  # argparse takes "-0.01,0.02" for an unknown option
        if x == "--deltas" and not argv[i + 1].startswith("--"):
            argv[i:i + 2] = [f"--deltas={argv[i + 1]}"]
            break
    args = p.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
