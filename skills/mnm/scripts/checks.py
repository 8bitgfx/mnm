#!/usr/bin/env python3
"""MnM (Make No Mistake) checks for math, software performance, science and agent-made tools.

audit.py covers ML data. These checks wrap the community tools each field already trusts
(Lean 4 + lake, hyperfine, your own test harness) and turn their output into the same
JSONL receipts, so ledger.py can gate on them. Python 3.9+ stdlib only.

Subcommands:
  checks.py lean-check    --project DIR --file Proofs.lean --theorems main_thm,lemma2 [--allow-axioms Lean.ofReduceBool] [--lean-cmd "lake env lean"] [--expect "main_thm := <statement>"] [--audit-log ...]
  checks.py counterexample --file claims.py [--target func] [--seconds 20] [--audit-log ...]   (functions with pre:/post: docstrings, solved by CrossHair)
  checks.py bench-compare --base base.json|txt --cand cand.json|txt [--goal min|max] [--min-effect 0.02] [--audit-log ...]
  checks.py equivalence   --base out_a --cand out_b [--field out] [--rtol 1e-9] [--atol 0] [--audit-log ...]
  checks.py power         --effect 0.3 [--n 40] [--alpha 0.05] [--power 0.8] [--design two-sample|paired] [--audit-log ...]
  checks.py multitest     --pvals p.txt [--method holm|bh] [--alpha 0.05] [--audit-log ...]
  checks.py cluster-ci    --data deltas.csv --value delta --group patient [--goal max] [--null 0] [--audit-log ...]
  checks.py neff          --data series.csv [--horizon 5] [--t 3.2]   |   --n 500 [--horizon 5] [--series 10 --rho 0.5] [--t 3.2]
  checks.py dsr           --returns r.txt --sharpes all_trials.txt   |   --sharpe 0.08 --n 750 --trials 40 [--var-sr V] [--skew 0] [--kurt 3]
  checks.py referee-anchor --reply referee.json --planted noise,overclaim   |   --batch anchors.jsonl   (empty --planted = sound anchor)
  checks.py custom        --name NAME --cmd "python .mnm/tools/x.py ..." [--audit-log ...]
  checks.py custom        --name NAME --validate --purpose "what it catches" --bad "cmd on a planted error" --good "the same cmd on a clean case" [--audit-log ...]
  checks.py tools         --audit-log .mnm/audits.jsonl      (the project's own tools: purpose, command, still trusted?)
"""

import argparse
import csv
import hashlib
import io
import json
import math
import os
import random
import re
import secrets
import shlex
import shutil
import statistics
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import List, Optional, Sequence, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from audit import load_items, parse_float, read_csv, read_floats, read_text, stop, text_lines, student_t_sf_two_sided, write_receipt  # noqa: E402
from watchdog import run_bounded  # noqa: E402

# Windows: a process without a console makes every console child (python, claude, codex) open a
# visible window. CREATE_NO_WINDOW gives children a hidden console instead.
NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}

STANDARD_AXIOMS = {"propext", "Classical.choice", "Quot.sound"}
CUSTOM_VERDICTS = ("PASS", "WARN", "KILL", "INCONCLUSIVE")


def _emit(args: argparse.Namespace, out: dict, files: Optional[dict] = None) -> None:
    write_receipt(getattr(args, "audit_log", None), out, files)
    print(json.dumps(out, indent=2))


# ---------------------------------------------------------------- lean-check

def _theorem_statements(src: str, names: Sequence[str]) -> dict:
    """The statement text of each theorem, so the Reviewer can check it says what the claim says."""
    out = {}
    for name in names:
        short = name.split(".")[-1]
        m = re.search(rf"(?:theorem|lemma|def|example)\s+(?:[\w.]*\.)?{re.escape(short)}(?![\w'])(.*?):=", src, re.S)
        if m:
            out[name] = " ".join(m.group(0)[:-2].split())[:600]
    return out


_LEAN_TOKEN = re.compile(
    r"«[^»\n]*»"                                   # a quoted name: def «/-» is a name, not a comment
    r'|(?<![\w.])r(?P<h>#*)"[\s\S]*?"(?P=h)'         # a raw string
    r'|"(?:\\[\s\S]|[^"\\])*"'
    r"|(?<![\w'!?»])'(?:\\[^\n]{1,8}?|[^\\'\n])'"   # a character: '"' does not open a string
    r"|--[^\n]*|/-")


def _lean_code(src: str) -> str:
    """The source as Lean reads it, without comments, strings and quoted names, so nothing can hide in them."""
    out, i = [], 0
    while True:
        m = _LEAN_TOKEN.search(src, i)
        if not m:
            return "".join(out) + src[i:]
        out.append(src[i:m.start()] + " ")
        i = m.end()
        if m.group(0) == "/-":  # comments nest
            depth = 1
            while depth:
                n = re.compile(r"/-|-/").search(src, i)
                if not n:
                    return "".join(out)
                depth += 1 if n.group(0) == "/-" else -1
                i = n.end()


# Ways to make a proof check pass without proving anything. Code that runs while Lean compiles can print a
# forged report or change what the checking commands mean, so it has to live in another file.
LEAN_LOOPHOLES = (
    (r"\bsorry\b", "sorry"), (r"\badmit\b", "admit"),
    (r"(?<![\w.])axiom\s", "new axiom declared"),
    (r"debug\.skipKernelTC", "kernel type check disabled"),
    (r"\bimplemented_by\b", "implemented_by swaps the checked definition"),
    (r"#eval\b|(?<![\w.])(?:run_cmd|run_elab|run_meta|run_tac|initialize|builtin_initialize)\b|\bby_elab\b", "code that runs during the check: move it to another file"),
    (r"(?<![\w.])(?:macro|macro_rules|syntax|declare_syntax_cat|elab|elab_rules|simproc|simproc_decl)\b(?!\s*:=)", "a macro or new syntax in the checked file: move it to another file"),
    (r"#exit\b", "#exit hides the rest of the file"),
)


def cmd_lean_check(args: argparse.Namespace) -> None:
    project = Path(args.project).resolve()
    src_path = (project / args.file) if not Path(args.file).is_absolute() else Path(args.file)
    theorems = [t.strip() for t in args.theorems.split(",") if t.strip()]
    out = {"check": "lean_check", "file": str(src_path), "theorems": theorems}
    if not src_path.exists():
        print(f"ERROR: {src_path} not found", file=sys.stderr)
        sys.exit(1)
    src = read_text(src_path)
    out["statements"] = _theorem_statements(src, theorems)

    m = re.match(r'\s*"([^"]+)"|\s*(\S+)', args.lean_cmd)
    exe = (m.group(1) or m.group(2)) if m else ""
    if not (shutil.which(exe) or Path(exe).is_file()):
        out.update(verdict="INCONCLUSIVE", reason=f"'{exe}' not found. Install Lean with elan (https://lean-lang.org/install) and run from a lake project.")
        _emit(args, out)
        return

    loopholes = [why for pat, why in LEAN_LOOPHOLES if re.search(pat, _lean_code(src))]

    # What Lean says after a random marker is ours. Anything printed before it may be forged by the file itself.
    marker = "mnm-" + secrets.token_hex(12)
    expected = []
    for e in args.expect or []:
        name, sep, statement = e.partition(":=")
        if not sep or name.strip() not in theorems or not statement.strip():
            print(f"ERROR: --expect must be '<one of --theorems> := <statement>', got {e!r}", file=sys.stderr)
            sys.exit(1)
        expected.append((name.strip(), " ".join(statement.split())))
    if expected:
        out["expected"] = dict(expected)
    probe = "\n".join([src.rstrip(), "", f'#print "{marker}"', *(f"#print axioms {t}" for t in theorems),
                       *(f"example : ({s}) := @{n}" for n, s in expected), ""])
    fd, tmp = tempfile.mkstemp(suffix=".lean", prefix="_mnm_check_", dir=str(src_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(probe)
        code, printed, errors = run_bounded(f'{args.lean_cmd} "{tmp}"', args.timeout, cwd=project)
        log = printed + errors
    except subprocess.TimeoutExpired:
        out.update(verdict="INCONCLUSIVE", reason=f"Lean did not finish in {args.timeout}s")
        _emit(args, out, {"source": str(src_path)})
        return
    finally:
        try:
            os.unlink(tmp)
        except OSError:
            pass

    errors = [ln.strip() for ln in log.splitlines() if ": error" in ln][:10]
    if re.search(r"declaration uses ['`]?sorry", log):
        loopholes.append("sorry (reported by Lean)")
    before, found, report = log.partition(marker)
    if not found and not errors and not loopholes and code != 0:  # Lean itself failed (no toolchain, out of memory): no word on the proof
        out.update(verdict="INCONCLUSIVE", reason="Lean stopped before checking the file: " + ((log.strip().splitlines() or ["it printed nothing"])[-1])[:300])
        _emit(args, out, {"source": str(src_path)})
        return
    if not found and not errors:
        errors.append("Lean never reached the end of the file, so nothing was checked")
    allowed = STANDARD_AXIOMS | {a.strip() for a in args.allow_axioms.split(",") if a.strip()}
    axioms, extra = {}, {}
    for t in theorems:
        short = re.escape(t)
        m = re.search(rf"'{short}' depends on axioms: \[(.*?)\]", report, re.S)
        if m:
            used = [a.strip() for a in m.group(1).replace("\n", " ").split(",") if a.strip()]
            axioms[t] = used
            bad = [a for a in used if a not in allowed]
            if bad:
                extra[t] = bad
        elif re.search(rf"'{short}' does not depend on any axioms", report):
            axioms[t] = []
        else:
            errors.append(f"no axiom report for '{t}' (unknown name?)")
    out.update(errors=errors, loopholes=sorted(set(loopholes)), axioms=axioms, nonstandard_axioms=extra)
    if errors or loopholes or any("sorryAx" in v for v in extra.values()):
        out.update(verdict="KILL", reason="Proof does not check: " + "; ".join((errors + loopholes)[:3] or ["uses sorryAx"]))
    elif extra:
        out.update(verdict="WARN", reason="Checks, but relies on axioms beyond propext/Classical.choice/Quot.sound")
    else:
        out.update(verdict="PASS", reason="Kernel-checked with standard axioms only. Still check that each statement says what the claim says.")
    _emit(args, out, {"source": str(src_path)})


# ---------------------------------------------------------------- counterexample

def cmd_counterexample(args: argparse.Namespace) -> None:
    """CrossHair solves for an input that breaks a contract. Random tests miss rare ones, such as two keys that collide."""
    src = Path(args.file).resolve()
    out = {"check": "counterexample", "target": args.target or str(src), "seconds_per_condition": args.seconds}
    if not src.exists():
        print(f"ERROR: {src} not found", file=sys.stderr)
        sys.exit(1)
    # As a module, so that the command also works in a container that only sees this folder.
    target = src.stem + (f".{args.target}" if args.target else "")
    cmd = f"{args.crosshair_cmd} check --report_all --per_condition_timeout {args.seconds} {target}"
    files = {"source": str(src)}
    try:
        _, printed, errors = run_bounded(cmd, args.timeout, cwd=src.parent)
        log = printed + errors
    except subprocess.TimeoutExpired:
        out.update(verdict="INCONCLUSIVE", reason=f"CrossHair did not finish in {args.timeout}s")
        _emit(args, out, files)
        return
    said = [m.groups() for m in re.finditer(r"^.*?:(\d+): (error|warning|info): (.*)$", log, re.M)]
    broken = [f"line {n}: {t.strip()}" for n, kind, t in said if kind == "error"]
    open_ = [f"line {n}: {t.strip()}" for n, kind, t in said if kind != "error" and not t.startswith("Confirmed over all paths")]
    confirmed = len(said) - len(broken) - len(open_)
    out.update(counterexamples=broken[:10], undecided=open_[:10], confirmed=confirmed)
    if broken:
        out.update(verdict="KILL", reason=f"Breaks on a concrete input: {broken[0]}")
    elif not said:
        why = log.strip().splitlines()[-1:] or ["it printed nothing"]
        out.update(verdict="INCONCLUSIVE", reason=f"CrossHair checked nothing ({why[0][:200]}). The file needs functions with a contract "
                   "(`pre:` and `post:` lines in the docstring). If the program itself is blocked or missing, run it in a container through --crosshair-cmd.")
    elif open_:
        out.update(verdict="INCONCLUSIVE", reason=f"No counterexample, but {len(open_)} of {len(said)} could not be decided. That is not a pass.")
    else:
        out.update(verdict="PASS", reason=f"All {confirmed} held on every path within their stated preconditions. This says nothing outside them, and it is not a general proof.")
    _emit(args, out, files)


# ---------------------------------------------------------------- bench-compare

def _load_samples(path: str, name: Optional[str], flag: str) -> Tuple[List[float], str, int]:
    """(the timings, what they are called, how many of those runs failed)"""
    p = Path(path)
    if p.suffix.lower() != ".json":
        return read_floats(path), p.stem, 0
    data = json.loads(read_text(p))
    results = [r for r in (data.get("results") if isinstance(data, dict) else None) or [] if r.get("times")]  # hyperfine --export-json
    if not results:
        stop(f"{path}: expected hyperfine JSON with results[].times (hyperfine --export-json)")
    names = ", ".join(f"'{r.get('command')}'" for r in results)
    if name:
        results = [r for r in results if r.get("command") == name]
    if len(results) != 1:  # taking the first one would compare the wrong program
        stop(f"{path} holds {names}: pick one with {flag}" + (f". There is {'no' if not results else 'more than one'} '{name}'" if name else ""))
    times = [float(x) for x in results[0]["times"]]
    return times, results[0].get("command") or p.stem, sum(c != 0 for c in results[0].get("exit_codes") or [])


def _bootstrap_ratio(base: List[float], cand: List[float], higher_better: bool, n_boot: int, seed: int) -> Tuple[float, float, float]:
    rng = random.Random(seed)

    def ratio(b: Sequence[float], c: Sequence[float]) -> float:
        mb, mc = statistics.median(b), statistics.median(c)
        return (mc / mb) if higher_better else (mb / mc)

    point = ratio(base, cand)
    reps = sorted(ratio([rng.choice(base) for _ in base], [rng.choice(cand) for _ in cand]) for _ in range(n_boot))
    return point, reps[int(0.025 * n_boot)], reps[int(0.975 * n_boot) - 1]


def cmd_bench_compare(args: argparse.Namespace) -> None:
    base, bname, bfailed = _load_samples(args.base, args.base_name, "--base-name")
    cand, cname, cfailed = _load_samples(args.cand, args.cand_name, "--cand-name")
    higher_better = args.goal == "max"
    out = {"check": "bench_compare", "base": bname, "cand": cname, "goal": args.goal,
           "n_base": len(base), "n_cand": len(cand)}
    if min(len(base), len(cand)) < 2 or not all(0 < x < math.inf for x in base + cand):
        stop("need >= 2 samples per side, each a number above 0")
    cv = {k: statistics.stdev(v) / statistics.mean(v) for k, v in (("base", base), ("cand", cand))}
    speedup, lo, hi = _bootstrap_ratio(base, cand, higher_better, args.boot, args.seed)
    out.update(median_base=statistics.median(base), median_cand=statistics.median(cand),
               improvement_ratio=round(speedup, 4), ci95=[round(lo, 4), round(hi, 4)],
               cv_base=round(cv["base"], 4), cv_cand=round(cv["cand"], 4))
    notes = []
    if max(cv.values()) > 0.10:
        notes.append("noisy runs (CV > 10%): pin CPU frequency, close other work, add --warmup, raise runs")
    if bfailed or cfailed:  # a program that crashes at once looks very fast
        verdict = "INCONCLUSIVE"
        notes.append(f"{bfailed} base and {cfailed} candidate runs ended with an error: time runs that work")
    elif min(len(base), len(cand)) < 10:
        verdict = "INCONCLUSIVE"
        notes.append("fewer than 10 runs per side")
    elif lo > 1.0 + args.min_effect:
        verdict = "SIGNIFICANT_WIN"
    elif hi < 1.0:
        verdict = "SIGNIFICANT_LOSS"
    else:
        verdict = "NOT_SIGNIFICANT"
        if lo > 1.0:
            notes.append(f"real but below --min-effect {args.min_effect}")
    out.update(verdict=verdict, notes=notes,
               reason="ratio > 1 means the candidate is better; win needs the whole 95% CI above 1 + min_effect. Check outputs match with `equivalence` too.")
    _emit(args, out, {"base": args.base, "cand": args.cand})


# ---------------------------------------------------------------- equivalence

NUM_RE = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


WHOLE = re.compile(r"^[-+]?\d+$")


def _same(a: str, b: str, rtol: float, atol: float) -> bool:
    if a == b:
        return True
    if NUM_RE.sub("#", a) != NUM_RE.sub("#", b):
        return False
    for x, y in zip(NUM_RE.findall(a), NUM_RE.findall(b)):
        if x == y:
            continue
        if rtol < 1e-6 and atol < 1 and WHOLE.match(x) and WHOLE.match(y) and int(x) != int(y):
            return False  # an id, a count or a hash: 12345678901 and 12345678902 are not rounding
        fx, fy = float(x), float(y)
        if not (abs(fx - fy) <= atol + rtol * abs(fy) or (math.isnan(fx) and math.isnan(fy))):
            return False
    return True


def cmd_equivalence(args: argparse.Namespace) -> None:
    base = load_items(args.base, args.field)
    cand = load_items(args.cand, args.field)
    out = {"check": "equivalence", "n_base": len(base), "n_cand": len(cand), "rtol": args.rtol, "atol": args.atol}
    if not base and not cand:
        out.update(verdict="INCONCLUSIVE", reason="Both outputs are empty, so nothing was compared")
        _emit(args, out, {"base": args.base, "cand": args.cand})
        return
    if args.field and not any(x.strip() for _, x in base + cand):
        out.update(verdict="INCONCLUSIVE", reason=f"Every '{args.field}' is empty, so nothing was compared")
        _emit(args, out, {"base": args.base, "cand": args.cand})
        return
    bids, cids = [i for i, _ in base], [i for i, _ in cand]
    if bids != cids and len(set(bids)) == len(bids) and set(bids) == set(cids):  # the same items in another order
        by_id = dict(cand)
        cand = [(i, by_id[i]) for i in bids]
    mismatches = []
    if bids != cids and Path(args.base).is_dir() and Path(args.cand).is_dir():  # a file's name is part of the output
        only = sorted(set(bids) ^ set(cids))
        mismatches += [{"item": f, "base": "there" if f in bids else "missing", "cand": "there" if f in cids else "missing"} for f in only]
        base, cand = [x for x in base if x[0] in cids], [x for x in cand if x[0] in bids]
    elif len(base) != len(cand):
        mismatches.append({"item": "count", "base": len(base), "cand": len(cand)})
    for (bid, b), (cid, c) in zip(base, cand):
        if not _same(b.strip(), c.strip(), args.rtol, args.atol):
            mismatches.append({"item": bid if bid == cid else f"{bid}|{cid}", "base": b[:160], "cand": c[:160]})
    out["n_mismatch"] = len(mismatches)
    out["examples"] = mismatches[:5]
    if mismatches:
        out.update(verdict="KILL", reason="Outputs differ: a speed-up that changes results is a different program")
    else:
        out.update(verdict="PASS", reason="Every output matches within tolerance")
    _emit(args, out, {"base": args.base, "cand": args.cand})


# ---------------------------------------------------------------- power

def _z(p: float) -> float:
    """Inverse standard normal CDF (Acklam's rational approximation, |error| < 1.2e-9)."""
    a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00]
    b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01]
    c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00]
    d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00]
    if p < 0.02425:
        q = math.sqrt(-2 * math.log(p))
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    if p > 1 - 0.02425:
        return -_z(1 - p)
    q = p - 0.5
    r = q * q
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)


def _phi(x: float) -> float:
    return 0.5 * (1 + math.erf(x / math.sqrt(2)))


def _t_crit(alpha: float, df: int) -> float:
    """The |t| that chance passes with probability alpha."""
    lo, hi = 0.0, 1.0
    while student_t_sf_two_sided(hi, df) > alpha:
        lo, hi = hi, hi * 2
    for _ in range(60):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if student_t_sf_two_sided(mid, df) > alpha else (lo, mid)
    return hi


def _t_power(d: float, n: int, per_group: float, alpha: float) -> float:
    """Power of the two-sided t-test with n per group. The normal shortcut promises too much when n is small: for d = 2 it
    asks for 4 per group where 6 are needed."""
    df = int(per_group) * (n - 1)
    if df < 1:
        return 0.0
    shift = d * math.sqrt(n / per_group)
    if df > 5000:
        return _phi(shift - _z(1 - alpha / 2))
    crit = _t_crit(alpha, df)
    # average over s, the sample's standard deviation relative to the true one
    log_c = math.log(2) + df / 2 * math.log(df / 2) - math.lgamma(df / 2)
    reach = 8 / math.sqrt(2 * df)
    a, b, steps = max(1e-9, 1 - reach), 1 + reach, 400
    total = 0.0
    for i in range(steps + 1):
        s = a + (b - a) * i / steps
        weight = 1 if i in (0, steps) else 4 if i % 2 else 2
        total += weight * math.exp(log_c + (df - 1) * math.log(s) - df * s * s / 2) * (_phi(shift - crit * s) + _phi(-shift - crit * s))
    return min(1.0, total * (b - a) / steps / 3)


def cmd_power(args: argparse.Namespace) -> None:
    d = abs(args.effect)
    if not 0 < d < math.inf:
        stop("--effect must be a non-zero standardized effect (Cohen's d).")
    if not (0 < args.alpha < 1 and args.alpha < args.power < 1):
        stop("--alpha and --power are shares between 0 and 1, and the power is above alpha (0.05 and 0.8)")
    if args.n is not None and args.n < 1:
        stop("--n is the number of samples per group, 1 or more")
    za, zb = _z(1 - args.alpha / 2), _z(args.power)
    per_group = 2.0 if args.design == "two-sample" else 1.0
    n_req = max(2, math.ceil(per_group * ((za + zb) / d) ** 2))
    while _t_power(d, n_req, per_group, args.alpha) < args.power:
        n_req += 1
    out = {"check": "power", "design": args.design, "effect_d": d, "alpha": args.alpha,
           "target_power": args.power, "n_required_per_group": n_req}
    if args.n:
        achieved = _t_power(d, args.n, per_group, args.alpha)
        out["n"] = args.n
        out["achieved_power"] = round(achieved, 4)
        if achieved < args.power:
            out.update(verdict="UNDERPOWERED", reason=f"A null result at n={args.n} says little; need about {n_req} per group")
        else:
            out.update(verdict="PASS", reason="Enough samples to detect this effect")
    else:
        out.update(verdict="PLAN", reason=f"Collect about {n_req} per group before testing")
    _emit(args, out)


# ---------------------------------------------------------------- multitest

def cmd_multitest(args: argparse.Namespace) -> None:
    ps = read_floats(args.pvals)
    m = len(ps)
    if m == 0 or not all(0 <= p <= 1 for p in ps):
        stop("need p-values, each between 0 and 1")
    order = sorted(range(m), key=lambda i: ps[i])
    adj = [0.0] * m
    if args.method == "holm":
        running = 0.0
        for rank, i in enumerate(order):
            running = max(running, min(1.0, (m - rank) * ps[i]))
            adj[i] = running
    else:  # Benjamini-Hochberg
        running = 1.0
        for rank in range(m - 1, -1, -1):
            i = order[rank]
            running = min(running, ps[i] * m / (rank + 1))
            adj[i] = min(1.0, running)
    raw_sig = sum(p < args.alpha for p in ps)
    adj_sig = sum(p < args.alpha for p in adj)
    out = {"check": "multitest", "method": args.method, "m": m, "alpha": args.alpha,
           "significant_raw": raw_sig, "significant_adjusted": adj_sig,
           "adjusted": [round(x, 6) for x in adj]}
    if adj_sig < raw_sig:
        out.update(verdict="QUALIFY_CLAIM", reason=f"{raw_sig - adj_sig} of {raw_sig} raw wins do not survive {args.method} correction")
    else:
        out.update(verdict="PASS", reason="Every raw win survives correction" if raw_sig else
                   f"None of the {m} tests is significant, so there is no win to correct")
    _emit(args, out, {"pvals": args.pvals})


# ---------------------------------------------------------------- cluster-ci

def cmd_cluster_ci(args: argparse.Namespace) -> None:
    """CI of a mean when items come in groups (per patient, prompt, machine): resample whole groups, not items."""
    groups, dropped = {}, 0
    fields, rows = read_csv(args.data)
    missing = {args.value, args.group} - set(fields)
    if missing:
        stop(f"no column {', '.join(sorted(missing))} in {args.data}")
    for row in rows:
        v, g = parse_float(row[args.value]), (row[args.group] or "").strip()
        if v is None or not g:
            dropped += 1
        else:
            groups.setdefault(g, []).append(v)
    if not groups:
        print("ERROR: no row has both a number and a group.", file=sys.stderr)
        sys.exit(1)
    parts = [(sum(v), len(v)) for v in groups.values()]
    rng = random.Random(args.seed)

    def mean(picked: Sequence[Tuple[float, int]]) -> float:
        return sum(s for s, _ in picked) / sum(n for _, n in picked)

    reps = sorted(mean(rng.choices(parts, k=len(parts))) for _ in range(args.boot))
    point, lo, hi = mean(parts), reps[int(0.025 * args.boot)], reps[int(0.975 * args.boot) - 1]
    if len(parts) > 1:  # with few groups the bootstrap interval is too narrow, so never narrower than the t interval
        avgs = [s / n for s, n in parts]
        weights = [n / sum(n for _, n in parts) for _, n in parts]
        g = len(parts)
        half = _t_crit(0.05, g - 1) * math.sqrt(g / (g - 1) * sum((w * (a - point)) ** 2 for w, a in zip(weights, avgs)))
        lo, hi = min(lo, point - half), max(hi, point + half)
    out = {"check": "cluster_ci", "n_items": sum(n for _, n in parts), "n_groups": len(parts), "n_dropped": dropped,
           "mean": point, "ci95": [lo, hi], "null": args.null, "goal": args.goal}
    above, below = lo > args.null, hi < args.null
    win, loss = (above, below) if args.goal == "max" else (below, above)
    if len(parts) < 10:
        out.update(verdict="INCONCLUSIVE", reason="Fewer than 10 groups: too few to resample, however many items there are")
    else:
        out.update(verdict="SIGNIFICANT_WIN" if win else "SIGNIFICANT_LOSS" if loss else "NOT_SIGNIFICANT",
                   reason="The sample size is the number of groups, not of items. A win needs the whole 95% CI on the good side of --null")
    if dropped:
        out["notes"] = [f"{dropped} rows without a number or a group were left out: say why they are missing"]
    _emit(args, out, {"data": args.data})


# ---------------------------------------------------------------- neff (time series)

def _read_columns(path: str) -> List[List[float]]:
    """A CSV of numbers, one column per series and one row per time step. A header row, and any row with a missing or
    non-numeric cell, is dropped, so every series covers the same steps."""
    rows = []
    for raw in csv.reader(io.StringIO(read_text(path), newline="")):
        vals = [parse_float(c) for c in raw]
        if raw and all(v is not None for v in vals):
            rows.append(vals)
    if not rows:
        return []
    width = max(set(len(r) for r in rows), key=lambda w: sum(len(r) == w for r in rows))
    return [list(c) for c in zip(*[r for r in rows if len(r) == width])]


def _acf(x: Sequence[float], lag: int) -> float:
    m = statistics.fmean(x)
    den = sum((v - m) ** 2 for v in x)
    if den == 0:
        return 0.0
    return sum((x[i] - m) * (x[i + lag] - m) for i in range(len(x) - lag)) / den


def _corr(a: Sequence[float], b: Sequence[float]) -> Optional[float]:
    ma, mb = statistics.fmean(a), statistics.fmean(b)
    sa = math.sqrt(sum((v - ma) ** 2 for v in a))
    sb = math.sqrt(sum((v - mb) ** 2 for v in b))
    if sa == 0 or sb == 0:
        return None
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (sa * sb)


def cmd_neff(args: argparse.Namespace) -> None:
    """Effective sample size of a pooled time-series statistic, and the t it really has.

    Time: autocorrelated rows carry n / f independent ones, f = 1 + 2 * sum of autocorrelations (the long-run variance
    factor). Overlapping h-step outcomes of independent steps have f = h exactly, summing lags 1 to h-1. With --data,
    f is measured: summed to lag h-1 for h > 1, Bartlett-weighted to the Newey-West lag otherwise. Without data,
    f = h is assumed.
    Series: k series with mean pairwise correlation rho carry k / (1 + (k-1) rho) (the design effect); measured with
    --data, assumed with --rho.
    A t computed as if every row were independent shrinks by sqrt(n_eff / rows), and is judged on a Student t with
    n_eff - 1 degrees of freedom, not on 1.96."""
    basis = {}
    t_raw = args.t
    extra = {}
    if args.data:
        cols = _read_columns(args.data)
        if not cols or len(cols[0]) < 8:
            print("ERROR: --data needs a CSV with at least 8 complete numeric rows (one column per series).", file=sys.stderr)
            sys.exit(1)
        k, n, h = len(cols), len(cols[0]), args.horizon
        if h > 1:
            lags = min(h - 1, n - 2)
            weights = [1.0] * lags
            basis["overlap"] = f"measured: autocorrelation summed to lag {lags} ({h}-step outcomes overlap)"
        else:
            lags = min(max(1, int(4 * (n / 100) ** (2 / 9))), n - 2)
            weights = [1 - j / (lags + 1) for j in range(1, lags + 1)]
            basis["overlap"] = f"measured: Bartlett-weighted autocorrelation to lag {lags} (Newey-West)"
        factors = [1 + 2 * sum(w * _acf(c, j) for j, w in enumerate(weights, 1)) for c in cols if len(set(c)) > 1]
        factor = max(1.0, statistics.fmean(factors)) if factors else 1.0
        pairs = [r for i in range(k) for j in range(i + 1, k) if (r := _corr(cols[i], cols[j])) is not None]
        rho = statistics.fmean(pairs) if pairs else 0.0
        basis["rho"] = "measured: mean pairwise correlation" if pairs else "one series"
        if t_raw is None:
            pooled = [v for c in cols for v in c]
            sd = statistics.stdev(pooled)
            if sd > 0:
                t_raw = statistics.fmean(pooled) / (sd / math.sqrt(len(pooled)))
                basis["t"] = "measured: pooled mean over its naive standard error"
        extra = {"autocorr_factor": round(factor, 3)}
    else:
        if args.n is None or args.n < 2 or args.horizon < 1 or args.series < 1:
            print("ERROR: give --data, or --n >= 2 with --horizon >= 1 and --series >= 1.", file=sys.stderr)
            sys.exit(1)
        k, n, factor, rho = args.series, args.n, float(args.horizon), args.rho
        basis["overlap"] = f"assumed: n / {args.horizon}" if args.horizon > 1 else "assumed: no autocorrelation"
        basis["rho"] = "one series" if k == 1 else f"assumed: {rho}"
    if not (-1 / max(k - 1, 1) <= rho <= 1):
        print(f"ERROR: rho {rho} is not a feasible mean correlation for {k} series.", file=sys.stderr)
        sys.exit(1)
    k_eff = k / (1 + (k - 1) * max(0.0, rho))  # series that move against each other don't make more than k, and don't undo the overlap
    n_raw = n * k
    n_eff = max(1.0, min(float(n_raw), (n / factor) * k_eff))
    out = {"check": "neff", "n_rows": n_raw, "horizon": args.horizon, "series": k, "rho": round(rho, 4),
           "n_eff": round(n_eff, 1), "series_eff": round(k_eff, 2), "deflation": round(math.sqrt(n_eff / n_raw), 4),
           **extra, "basis": basis}
    if k > 1 and not args.data and rho == 0:
        out["warning"] = "rho assumed 0: series that move together carry fewer independent observations; measure it with --data"
    if t_raw is None:
        out.update(verdict="PLAN", reason=f"{n_raw} rows carry about {n_eff:.0f} independent observations")
    else:
        t_adj = t_raw * math.sqrt(n_eff / n_raw)
        df_eff = max(1, int(n_eff) - 1)
        p_raw = student_t_sf_two_sided(t_raw, max(1, n_raw - 1))
        p_adj = student_t_sf_two_sided(t_adj, df_eff)
        out.update(t_reported=round(t_raw, 4), t_adjusted=round(t_adj, 3), p_reported=round(p_raw, 6),
                   p_adjusted=round(p_adj, 6), df_adjusted=df_eff, alpha=args.alpha)
        if p_raw < args.alpha <= p_adj:
            out.update(verdict="QUALIFY_CLAIM", reason=f"t {t_raw:.2f} counts {n_raw} rows as independent; with about "
                       f"{n_eff:.0f} effective observations it is {t_adj:.2f} (p {p_adj:.3f} on {df_eff} df), not significant")
        elif p_adj < args.alpha:
            out.update(verdict="PASS", reason=f"Still significant at the effective sample (p {p_adj:.4f} on {df_eff} df)")
        else:
            out.update(verdict="PASS", reason="Not significant even counting every row; nothing to qualify")
    _emit(args, out, {"data": args.data} if args.data else None)


# ---------------------------------------------------------------- dsr (deflated Sharpe)

GAMMA_EM = 0.5772156649015329  # the Mascheroni constant (gamma)


def cmd_dsr(args: argparse.Namespace) -> None:
    """Deflated Sharpe ratio (Bailey and Lopez de Prado, 2014): the probability that the best of `trials` strategies has
    a true Sharpe above zero, given the Sharpe one would expect from the best of that many pure-noise trials.
    Sharpes are per period (not annualised); kurtosis is raw (3 for a normal). Every input is measured from data when
    given (--returns for the chosen strategy, --sharpes for all trials) and marked assumed otherwise. Also returns the
    minimum track record length (Bailey and Lopez de Prado, 2012): periods needed before this Sharpe clears the bar."""
    basis = {}
    sr, n, skew, kurt = args.sharpe, args.n, args.skew, args.kurt
    if args.returns:
        r = read_floats(args.returns)
        if len(r) < 3 or len(set(r)) < 2:
            print("ERROR: --returns needs at least 3 returns that are not all equal.", file=sys.stderr)
            sys.exit(1)
        m, sd, psd = statistics.fmean(r), statistics.stdev(r), statistics.pstdev(r)
        sr, n = m / sd, len(r)
        skew = sum((v - m) ** 3 for v in r) / len(r) / psd ** 3
        kurt = sum((v - m) ** 4 for v in r) / len(r) / psd ** 4
        basis.update(sharpe="measured from returns", moments="measured from returns")
    else:
        basis["moments"] = "assumed normal" if (skew, kurt) == (0.0, 3.0) else "given"
    trials, var_sr = args.trials, args.var_sr
    if args.sharpes:
        s = read_floats(args.sharpes)
        if len(s) < 2:
            print("ERROR: --sharpes needs one per-period Sharpe per trial, at least 2.", file=sys.stderr)
            sys.exit(1)
        trials = max(len(s), trials or 0)
        var_sr = statistics.variance(s)
        if sr is None:
            sr = max(s)
        basis["var_sr"] = f"measured across {len(s)} trials"
        basis["trials"] = "measured" if trials == len(s) else f"given ({trials}; {len(s)} Sharpes supplied)"
    if sr is None or n is None or trials is None:
        print("ERROR: need --sharpe and --n (or --returns), and --trials (or --sharpes).", file=sys.stderr)
        sys.exit(1)
    if n < 3 or trials < 1:
        print("ERROR: need n >= 3 and trials >= 1.", file=sys.stderr)
        sys.exit(1)
    if var_sr is None:
        var_sr = 1.0 / (n - 1)
        basis["var_sr"] = "assumed: spread of pure-noise Sharpes at this n, 1/(n-1); give --sharpes to measure it"
    elif "var_sr" not in basis:
        basis["var_sr"] = "given"
    out = {"check": "dsr", "sharpe": round(sr, 6), "n": n, "trials": trials, "var_sr": round(var_sr, 8),
           "skew": round(skew, 4), "kurt": round(kurt, 4), "threshold": args.threshold, "basis": basis}
    if abs(sr) > 1:
        out.update(verdict="INCONCLUSIVE", reason=f"A per-period Sharpe of {sr:.3g} is implausible: it looks annualised. "
                   "Divide by sqrt(periods per year), or pass --returns.")
        _emit(args, out)
        return
    sr0 = 0.0 if trials == 1 else math.sqrt(var_sr) * (
        (1 - GAMMA_EM) * _z(1 - 1 / trials) + GAMMA_EM * _z(1 - 1 / (trials * math.e)))
    denom = 1 - skew * sr + (kurt - 1) / 4 * sr * sr
    if denom <= 0:
        print("ERROR: skew/kurtosis give a non-positive variance term; check the moments.", file=sys.stderr)
        sys.exit(1)
    dsr = _phi((sr - sr0) * math.sqrt(n - 1) / math.sqrt(denom))
    min_trl = math.ceil(1 + denom * (_z(args.threshold) / (sr - sr0)) ** 2) if sr > sr0 else None
    out.update(expected_max_noise_sharpe=round(sr0, 6), dsr=round(dsr, 4), min_track_record=min_trl)
    if dsr >= args.threshold:
        out.update(verdict="PASS", reason=f"Survives selection from {trials} trials (DSR {dsr:.3f})")
    else:
        more = (f"; at this Sharpe it needs about {min_trl} periods (has {n})" if min_trl
                else "; it does not beat what the best noise trial reaches at this n")
        out.update(verdict="QUALIFY_CLAIM", reason=f"The best of {trials} noise trials would reach a Sharpe of about "
                   f"{sr0:.4f}; DSR {dsr:.3f} < {args.threshold}{more}")
    _emit(args, out, {k: v for k, v in (("returns", args.returns), ("sharpes", args.sharpes)) if v} or None)


# ---------------------------------------------------------------- referee-anchor (reviewer calibration)

REFEREE_KINDS = ("goal_swap", "weak_baseline", "unfair_comparison", "cherry_picking", "success_theater",
                 "noise", "clear_error", "not_useful", "overclaim", "slop")


def _json_block(text: str) -> Optional[dict]:
    dec = json.JSONDecoder()
    for i, ch in enumerate(text):
        if ch != "{":
            continue
        try:
            obj = dec.raw_decode(text[i:])[0]
        except ValueError:
            continue
        if isinstance(obj, dict) and "verdict" in obj:
            return obj
    return None


def _planted_kinds(spec: str) -> List[str]:
    planted = [k.strip() for k in (spec or "").split(",") if k.strip()]
    bad = [k for k in planted if k not in REFEREE_KINDS]
    if bad:
        print("ERROR: unknown kind(s): " + ", ".join(bad), file=sys.stderr)
        sys.exit(1)
    return planted


def _score_anchor(text: str, planted: List[str]) -> dict:
    res = {"anchor": "planted" if planted else "sound", "planted": planted}
    data = _json_block(text)
    if data is None:
        res.update(verdict="INCONCLUSIVE", reason="No JSON object with a verdict in the reply")
        return res
    verdict = str(data.get("verdict", "")).upper()
    caught = sorted({str(w.get("kind")) for w in data.get("weaknesses") or [] if isinstance(w, dict)
                     and w.get("severity") in ("fatal", "major") and w.get("kind") in planted})
    res.update(referee_verdict=verdict, caught=caught)
    if planted and verdict == "ACCEPT":
        res.update(verdict="KILL", reason="Rubber stamp: ACCEPTed a document with a planted flaw")
    elif planted and not caught:
        res.update(verdict="KILL", reason="Missed the planted flaw: no fatal or major weakness of a planted kind")
    elif not planted and verdict == "REJECT":
        res.update(verdict="KILL", reason="Reflexive kill: REJECTed a sound document")
    elif not planted and verdict == "INCONCLUSIVE":
        res.update(verdict="INCONCLUSIVE", reason="Undecided on a sound document that holds its evidence")
    else:
        res.update(verdict="PASS", reason="Calibrated on this anchor")
    return res


def _wilson(k: int, n: int, z: float = 1.96) -> Tuple[float, float]:
    """95% Wilson score interval for a rate of k in n: honest at small n, where k/n alone overstates certainty."""
    if n == 0:
        return 0.0, 1.0
    p = k / n
    mid = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return max(0.0, mid - half), min(1.0, mid + half)


def cmd_referee_anchor(args: argparse.Namespace) -> None:
    """Score Referee replies on ANCHORS: documents with a known answer (references/anchors/).

    A planted anchor must not be ACCEPTed and must carry a fatal or major weakness of one of the planted kinds. A sound
    anchor must not be REJECTed. One reply (--reply, --planted) or a batch (--batch: JSON lines of {"reply", "planted"}).
    A batch passes only with planted and sound anchors both and no failure, and reports the 95% interval of the pass
    rate: passing 3 of 3 still allows a true failure rate near 56%, so more anchors buy more trust."""
    if not args.batch:
        if not args.reply:
            print("ERROR: give --reply (with --planted) or --batch.", file=sys.stderr)
            sys.exit(1)
        res = _score_anchor(Path(args.reply).read_text(encoding="utf-8", errors="replace"), _planted_kinds(args.planted))
        _emit(args, {"check": "referee_anchor", **res}, {"reply": args.reply})
        return
    base = Path(args.batch).parent
    results = []
    for line in text_lines(args.batch):
        if not line.strip():
            continue
        item = json.loads(line)
        p = Path(item["reply"])
        p = p if p.is_absolute() else base / p
        res = _score_anchor(p.read_text(encoding="utf-8", errors="replace"), _planted_kinds(item.get("planted", "")))
        results.append({"reply": str(item["reply"]), **res})
    n, passed = len(results), sum(r["verdict"] == "PASS" for r in results)
    lo, hi = _wilson(passed, n)
    out = {"check": "referee_anchor", "anchors": n, "passed": passed, "pass_rate_95ci": [round(lo, 3), round(hi, 3)],
           "results": results}
    failed = [r for r in results if r["verdict"] == "KILL"]
    if failed:
        out.update(verdict="KILL", reason=f"Failed {len(failed)} of {n} anchors: "
                   + "; ".join(f"{r['reply']}: {r['reason']}" for r in failed))
    elif passed < n or {r["anchor"] for r in results} != {"planted", "sound"}:
        out.update(verdict="INCONCLUSIVE", reason="Need at least one planted and one sound anchor, each with a parseable reply")
    else:
        out.update(verdict="PASS", reason=f"Passed {n} of {n}; with {n} anchors its true failure rate could still be up "
                   f"to {1 - lo:.0%} (95%). Add fresh anchors to narrow it.")
    _emit(args, out, {"batch": args.batch})


# ---------------------------------------------------------------- custom (agent-made tools)

def _run_tool(cmd: str, timeout: int) -> dict:
    try:
        code, printed, errors = run_bounded(cmd, timeout)
    except subprocess.TimeoutExpired:
        return {"verdict": "INCONCLUSIVE", "reason": f"timed out after {timeout}s"}
    lines = [ln for ln in printed.strip().splitlines() if ln.strip()]
    for ln in reversed(lines):
        try:
            res = json.loads(ln)
        except Exception:
            continue
        if isinstance(res, dict) and res.get("verdict") in CUSTOM_VERDICTS:
            if res["verdict"] == "PASS" and code != 0:
                return {"verdict": "INCONCLUSIVE", "reason": f"the tool said PASS and then failed (exit code {code})", "stderr": errors[-400:]}
            return res
    return {"verdict": "INCONCLUSIVE", "reason": "tool printed no JSON line with a PASS/WARN/KILL/INCONCLUSIVE verdict",
            "exit_code": code, "stderr": errors[-400:]}


INTERPRETER = re.compile(r"^(python[\d.]*|py|node|deno|bun|ruby|perl|rscript|julia|bash|sh|pwsh|powershell|cmd)(\.exe)?$", re.I)
SHELL_CHARS = re.compile(r"[;|&<>`$^\n]")


def _tokens(cmd: str) -> List[str]:
    """The words of one plain command. Pipes, redirects and substitutions could run something else, so they are refused."""
    if SHELL_CHARS.search(cmd):
        raise ValueError("use one plain command: no pipes, redirects, variables or chained commands")
    try:
        toks = shlex.split(cmd, posix=os.name != "nt")
    except ValueError as e:
        raise ValueError(f"can't read the command: {e}")
    return [t.strip("\"'") for t in toks]


def _tool_files(fixed: List[str]) -> dict:
    """sha256 of the files the command names (script, config) and of the script's own sibling modules."""
    files = [Path(t) for t in fixed[1:] if t and Path(t).is_file()]
    if not files and fixed and Path(fixed[0]).is_file() and not INTERPRETER.match(Path(fixed[0]).name):
        files = [Path(fixed[0])]  # the tool is the program itself
    for f in list(files):
        if f.suffix == ".py":
            for mod in re.findall(r"^\s*(?:from|import)\s+(\w+)", f.read_text(encoding="utf-8", errors="replace"), re.M):
                sib = f.with_name(mod + ".py")
                if sib.is_file() and sib not in files:
                    files.append(sib)
    return {str(f): hashlib.sha256(f.read_bytes()).hexdigest() for f in files}


def _template(bad: str, good: str) -> List[str]:
    """The command both fixtures share, with {} where the input goes. They may differ in the input only."""
    b, g = _tokens(bad), _tokens(good)
    if len(b) != len(g):
        raise ValueError("--bad and --good must be the same command on two different inputs")
    tmpl = [x if x == y else "{}" for x, y in zip(b, g)]
    if any(t == "{}" and (x.startswith("-") or y.startswith("-")) for t, x, y in zip(tmpl, b, g)):
        raise ValueError("--bad and --good may differ in their input, not in their flags")
    if not _tool_files(tmpl):
        raise ValueError("the command names no tool file that both fixtures share: put the tool in .mnm/tools/ and run that file")
    return tmpl


def _validations(audit_log: Optional[str]) -> dict:
    """The newest validation receipt of each tool."""
    out: dict = {}
    if audit_log and Path(audit_log).exists():
        for line in Path(audit_log).read_text(encoding="utf-8").splitlines():
            try:
                rec = json.loads(line)
            except Exception:
                continue
            if str(rec.get("check", "")).startswith("tool_validation_"):
                out[rec["check"][len("tool_validation_"):]] = rec
    return out


def _stale(rec: Optional[dict]) -> str:
    """Why a tool's validation doesn't count now, or ''."""
    if not rec or rec.get("verdict") != "PASS":
        return "not validated"
    val = rec.get("result") or {}
    if not val.get("template"):
        return "validated before trust was tied to the command and files"
    changed = [Path(f).name for f, h in (val.get("tool_files") or {}).items()
               if not Path(f).is_file() or hashlib.sha256(Path(f).read_bytes()).hexdigest() != h]
    return f"changed since validation: {', '.join(changed)}" if changed else ""


def _untrusted(rec: Optional[dict], cmd: str) -> str:
    """Why this run of the tool can't gate, or ''. Trust covers the validated command and files, not the tool's name."""
    why = _stale(rec)
    if why:
        return why
    val = rec["result"]
    try:
        toks = _tokens(cmd)
    except ValueError as e:
        return str(e)
    tmpl = val["template"]
    same = len(toks) == len(tmpl) and all(t == x or (t == "{}" and not x.startswith("-")) for t, x in zip(tmpl, toks))
    if not same:
        return f"not the validated command: {' '.join(tmpl)}"
    return "" if _tool_files(tmpl) == val["tool_files"] else "it would load other files than the ones validated"


def list_tools(audit_log) -> List[dict]:
    out = []
    for name, rec in sorted(_validations(str(audit_log)).items()):
        val = rec.get("result") or {}
        out.append({"name": name, "purpose": val.get("purpose") or "(no purpose recorded)",
                    "cmd": " ".join(val.get("template") or []), "status": _stale(rec) or "validated"})
    return out


def cmd_tools(args: argparse.Namespace) -> None:
    print(json.dumps(list_tools(args.audit_log), indent=2))


def cmd_custom(args: argparse.Namespace) -> None:
    if not re.fullmatch(r"[a-z0-9_]+", args.name):
        print("ERROR: --name must be lowercase letters, digits and _", file=sys.stderr)
        sys.exit(1)
    if args.validate:
        try:
            if not (args.bad and args.good and args.purpose):
                raise ValueError("--validate needs --bad and --good commands and a --purpose (one line: what it catches).")
            tmpl = _template(args.bad, args.good)
        except ValueError as e:
            print(f"ERROR: {e}", file=sys.stderr)
            sys.exit(1)
        files = _tool_files(tmpl)
        bad, good = _run_tool(args.bad, args.timeout), _run_tool(args.good, args.timeout)
        ok = bad["verdict"] in ("KILL", "WARN") and good["verdict"] == "PASS"
        out = {"check": f"tool_validation_{args.name}", "purpose": args.purpose.strip(), "template": tmpl, "tool_files": files,
               "bad_case": bad, "good_case": good, "verdict": "PASS" if ok else "KILL",
               "reason": "Tool flags the planted error and passes the clean case" if ok else
               "Tool cannot be trusted: it must flag the planted error (KILL/WARN) and pass the clean case"}
        _emit(args, out)
        return
    if not args.cmd:
        print("ERROR: --cmd is required unless --validate.", file=sys.stderr)
        sys.exit(1)
    why = _untrusted(_validations(args.audit_log).get(args.name), args.cmd)
    res = _run_tool(args.cmd, args.timeout)
    # Only a validated tool can gate the ledger; an unvalidated one still leaves a record.
    out = {"check": f"unvalidated_{args.name}" if why else f"custom_{args.name}", "tool": args.name,
           "trusted": not why, "cmd": args.cmd, "verdict": res.get("verdict"), "result": res}
    if why:
        out["reason"] = (f"Not gating ({why}): run `checks.py custom --name {args.name} --validate --purpose ... "
                         "--bad ... --good ...` with this same command first")
    _emit(args, out)


# ---------------------------------------------------------------- main

def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description="MnM checks for math, performance, science and agent-made tools")
    sub = p.add_subparsers(dest="cmd_name", required=True)

    pl = sub.add_parser("lean-check", help="Kernel-check Lean 4 theorems: no sorry, no new axioms, standard axioms only")
    pl.add_argument("--project", default=".", help="Lake project root")
    pl.add_argument("--file", required=True, help="Lean file holding the theorems (relative to --project)")
    pl.add_argument("--theorems", required=True, help="Comma-separated theorem names to check")
    pl.add_argument("--expect", action="append", help="'main_thm := <statement>': what the theorem must say, written by someone who did not write the proof. Repeatable")
    pl.add_argument("--allow-axioms", default="", help="Extra axioms to accept, e.g. Lean.ofReduceBool for native_decide")
    pl.add_argument("--lean-cmd", default="lake env lean")
    pl.add_argument("--timeout", type=int, default=900)
    pl.add_argument("--audit-log", default=None)
    pl.set_defaults(func=cmd_lean_check)

    px = sub.add_parser("counterexample", help="Solve for an input that breaks a Python contract, with CrossHair")
    px.add_argument("--file", required=True, help="Python file whose functions have `pre:` and `post:` lines in their docstring")
    px.add_argument("--target", default=None, help="One function or class in that file")
    px.add_argument("--seconds", type=int, default=20, help="Time for each condition")
    px.add_argument("--crosshair-cmd", default="uvx --from crosshair-tool crosshair")
    px.add_argument("--timeout", type=int, default=900)
    px.add_argument("--audit-log", default=None)
    px.set_defaults(func=cmd_counterexample)

    pb = sub.add_parser("bench-compare", help="Is the candidate really faster? Bootstrap CI on hyperfine JSON or raw samples")
    pb.add_argument("--base", required=True)
    pb.add_argument("--cand", required=True)
    pb.add_argument("--base-name", default=None, help="Command name inside a multi-result hyperfine JSON")
    pb.add_argument("--cand-name", default=None)
    pb.add_argument("--goal", choices=["min", "max"], default="min", help="min for time, max for throughput")
    pb.add_argument("--min-effect", type=float, default=0.02, help="Smallest improvement worth claiming (0.02 = 2%%)")
    pb.add_argument("--boot", type=int, default=2000)
    pb.add_argument("--seed", type=int, default=0)
    pb.add_argument("--audit-log", default=None)
    pb.set_defaults(func=cmd_bench_compare)

    pe = sub.add_parser("equivalence", help="Do two versions produce the same outputs (numbers within tolerance)?")
    pe.add_argument("--base", required=True, help=".jsonl, .txt (one per line) or a directory (one per file)")
    pe.add_argument("--cand", required=True)
    pe.add_argument("--field", default=None)
    pe.add_argument("--rtol", type=float, default=1e-9)
    pe.add_argument("--atol", type=float, default=0.0)
    pe.add_argument("--audit-log", default=None)
    pe.set_defaults(func=cmd_equivalence)

    pw = sub.add_parser("power", help="Samples needed to detect an effect, or the power of a planned n")
    pw.add_argument("--effect", type=float, required=True, help="Standardized effect size (Cohen's d)")
    pw.add_argument("--n", type=int, default=None, help="Planned or actual n per group")
    pw.add_argument("--alpha", type=float, default=0.05)
    pw.add_argument("--power", type=float, default=0.8)
    pw.add_argument("--design", choices=["two-sample", "paired"], default="two-sample")
    pw.add_argument("--audit-log", default=None)
    pw.set_defaults(func=cmd_power)

    pm = sub.add_parser("multitest", help="Holm or Benjamini-Hochberg correction across many tests")
    pm.add_argument("--pvals", required=True)
    pm.add_argument("--method", choices=["holm", "bh"], default="holm")
    pm.add_argument("--alpha", type=float, default=0.05)
    pm.add_argument("--audit-log", default=None)
    pm.set_defaults(func=cmd_multitest)

    pg = sub.add_parser("cluster-ci", help="Confidence interval when items are not independent (several per patient, prompt, machine)")
    pg.add_argument("--data", required=True, help="CSV with a header, one row per item")
    pg.add_argument("--value", required=True, help="Column with the number, e.g. the difference candidate - baseline")
    pg.add_argument("--group", required=True, help="Column naming what the item belongs to")
    pg.add_argument("--goal", choices=["min", "max"], default="max", help="Is a higher or a lower value better?")
    pg.add_argument("--null", type=float, default=0.0, help="The value that means no effect")
    pg.add_argument("--boot", type=int, default=10000)
    pg.add_argument("--seed", type=int, default=0)
    pg.add_argument("--audit-log", default=None)
    pg.set_defaults(func=cmd_cluster_ci)

    pn = sub.add_parser("neff", help="Effective sample of a pooled time-series statistic (overlap, correlated series)")
    pn.add_argument("--data", default=None, help="CSV, one column per series: autocorrelation, correlation and t are measured")
    pn.add_argument("--n", type=int, default=None, help="Time steps per series (without --data)")
    pn.add_argument("--horizon", type=int, default=1, help="Steps each outcome spans (overlap when sampled every step)")
    pn.add_argument("--series", type=int, default=1, help="Number of series pooled (without --data)")
    pn.add_argument("--rho", type=float, default=0.0, help="Assumed mean pairwise correlation (without --data)")
    pn.add_argument("--t", type=float, default=None, help="A t-statistic computed as if every row were independent")
    pn.add_argument("--alpha", type=float, default=0.05)
    pn.add_argument("--audit-log", default=None)
    pn.set_defaults(func=cmd_neff)

    pd = sub.add_parser("dsr", help="Deflated Sharpe: does the best of N trials beat what noise would give?")
    pd.add_argument("--returns", default=None, help="Per-period returns of the chosen strategy (measures Sharpe, n, skew, kurtosis)")
    pd.add_argument("--sharpes", default=None, help="Per-period Sharpe of every trial (measures trials and their spread)")
    pd.add_argument("--sharpe", type=float, default=None, help="Per-period Sharpe of the selected strategy")
    pd.add_argument("--n", type=int, default=None, help="Number of return periods")
    pd.add_argument("--trials", type=int, default=None, help="Strategies/variants tried before picking this one")
    pd.add_argument("--var-sr", type=float, default=None, help="Variance of per-period Sharpe across the trials (default 1/(n-1))")
    pd.add_argument("--skew", type=float, default=0.0)
    pd.add_argument("--kurt", type=float, default=3.0, help="Raw kurtosis (3 = normal)")
    pd.add_argument("--threshold", type=float, default=0.95)
    pd.add_argument("--audit-log", default=None)
    pd.set_defaults(func=cmd_dsr)

    pr = sub.add_parser("referee-anchor", help="Score Referee replies on known-answer anchors (reviewer calibration)")
    pr.add_argument("--reply", default=None, help="File holding the Referee's reply (its JSON block)")
    pr.add_argument("--planted", default="", help="Comma-separated planted kinds; empty for a sound anchor")
    pr.add_argument("--batch", default=None, help='JSON lines of {"reply": path, "planted": "kinds"}; reports a pass-rate interval')
    pr.add_argument("--audit-log", default=None)
    pr.set_defaults(func=cmd_referee_anchor)

    pc = sub.add_parser("custom", help="Run or validate an agent-made check from .mnm/tools/")
    pc.add_argument("--name", required=True)
    pc.add_argument("--cmd", default=None, help="Command whose last stdout line is JSON with a verdict")
    pc.add_argument("--validate", action="store_true")
    pc.add_argument("--purpose", default=None, help="One line: what the tool catches, so later agents find it")
    pc.add_argument("--bad", default=None, help="Command running the tool on a planted error")
    pc.add_argument("--good", default=None, help="Command running the tool on a clean case")
    pc.add_argument("--timeout", type=int, default=600)
    pc.add_argument("--audit-log", default=None)
    pc.set_defaults(func=cmd_custom)

    po = sub.add_parser("tools", help="List the project's agent-made tools, what they are for and whether they are still trusted")
    po.add_argument("--audit-log", default=".mnm/audits.jsonl")
    po.set_defaults(func=cmd_tools)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
