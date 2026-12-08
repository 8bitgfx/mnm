#!/usr/bin/env python3
"""MnM (Make No Mistake) checks for math, software performance, science and agent-made tools.

audit.py covers ML data. These checks wrap the community tools each field already trusts
(Lean 4 + lake, hyperfine, your own test harness) and turn their output into the same
JSONL receipts, so ledger.py can gate on them. Python 3.9+ stdlib only.

Subcommands:
  checks.py lean-check    --project DIR --file Proofs.lean --theorems main_thm,lemma2 [--allow-axioms Lean.ofReduceBool] [--lean-cmd "lake env lean"] [--audit-log ...]
  checks.py bench-compare --base base.json|txt --cand cand.json|txt [--goal min|max] [--min-effect 0.02] [--audit-log ...]
  checks.py equivalence   --base out_a --cand out_b [--field out] [--rtol 1e-9] [--atol 0] [--audit-log ...]
  checks.py power         --effect 0.3 [--n 40] [--alpha 0.05] [--power 0.8] [--design two-sample|paired] [--audit-log ...]
  checks.py multitest     --pvals p.txt [--method holm|bh] [--alpha 0.05] [--audit-log ...]
  checks.py neff          --n 500 [--horizon 5] [--series 10 --rho 0.5] [--t 3.2] [--audit-log ...]
  checks.py dsr           --sharpe 0.08 --n 750 --trials 40 [--var-sr V] [--skew 0] [--kurt 3] [--audit-log ...]
  checks.py referee-anchor --reply referee.json --planted noise,overclaim [--audit-log ...]   (empty --planted = sound anchor)
  checks.py custom        --name NAME --cmd "python .mnm/tools/x.py ..." [--audit-log ...]
  checks.py custom        --name NAME --validate --bad "cmd on a planted error" --good "cmd on a clean case" [--audit-log ...]
"""

import argparse
import json
import math
import os
import random
import re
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

from audit import load_items, read_floats, write_receipt  # noqa: E402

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


def cmd_lean_check(args: argparse.Namespace) -> None:
    project = Path(args.project).resolve()
    src_path = (project / args.file) if not Path(args.file).is_absolute() else Path(args.file)
    theorems = [t.strip() for t in args.theorems.split(",") if t.strip()]
    out = {"check": "lean_check", "file": str(src_path), "theorems": theorems}
    if not src_path.exists():
        print(f"ERROR: {src_path} not found", file=sys.stderr)
        sys.exit(1)
    src = src_path.read_text(encoding="utf-8")
    out["statements"] = _theorem_statements(src, theorems)

    m = re.match(r'\s*"([^"]+)"|\s*(\S+)', args.lean_cmd)
    exe = (m.group(1) or m.group(2)) if m else ""
    if not (shutil.which(exe) or Path(exe).is_file()):
        out.update(verdict="INCONCLUSIVE", reason=f"'{exe}' not found. Install Lean with elan (https://lean-lang.org/install) and run from a lake project.")
        _emit(args, out)
        return

    # Escape hatches that make a proof check pass without proving anything.
    loopholes = []
    code = re.sub(r"--[^\n]*|/-.*?-/", "", src, flags=re.S)
    for pat, why in ((r"\bsorry\b", "sorry"), (r"\badmit\b", "admit"),
                     (r"^\s*axiom\s+\w+", "new axiom declared"),
                     (r"debug\.skipKernelTC", "kernel type check disabled"),
                     (r"@\[implemented_by", "implemented_by swaps the checked definition")):
        if re.search(pat, code, re.M):
            loopholes.append(why)

    probe = src.rstrip() + "\n\n" + "\n".join(f"#print axioms {t}" for t in theorems) + "\n"
    fd, tmp = tempfile.mkstemp(suffix=".lean", prefix="_mnm_check_", dir=str(src_path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(probe)
        proc = subprocess.run(f'{args.lean_cmd} "{tmp}"', shell=True, cwd=str(project), **NO_WINDOW,
                              capture_output=True, text=True, timeout=args.timeout)
        log = (proc.stdout or "") + (proc.stderr or "")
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
    if "declaration uses 'sorry'" in log:
        loopholes.append("sorry (reported by Lean)")
    allowed = STANDARD_AXIOMS | {a.strip() for a in args.allow_axioms.split(",") if a.strip()}
    axioms, extra = {}, {}
    for t in theorems:
        short = re.escape(t)
        m = re.search(rf"'{short}' depends on axioms: \[(.*?)\]", log, re.S)
        if m:
            used = [a.strip() for a in m.group(1).replace("\n", " ").split(",") if a.strip()]
            axioms[t] = used
            bad = [a for a in used if a not in allowed]
            if bad:
                extra[t] = bad
        elif re.search(rf"'{short}' does not depend on any axioms", log):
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


# ---------------------------------------------------------------- bench-compare

def _load_samples(path: str, name: Optional[str]) -> Tuple[List[float], str]:
    p = Path(path)
    text = p.read_text(encoding="utf-8")
    if p.suffix.lower() == ".json":
        data = json.loads(text)
        results = data.get("results", [])  # hyperfine --export-json
        if name:
            results = [r for r in results if r.get("command") == name] or results
        if not results or "times" not in results[0]:
            raise ValueError(f"{path}: expected hyperfine JSON with results[].times")
        return [float(x) for x in results[0]["times"]], results[0].get("command", p.stem)
    return read_floats(path), p.stem


def _bootstrap_ratio(base: List[float], cand: List[float], higher_better: bool, n_boot: int, seed: int) -> Tuple[float, float, float]:
    rng = random.Random(seed)

    def ratio(b: Sequence[float], c: Sequence[float]) -> float:
        mb, mc = statistics.median(b), statistics.median(c)
        return (mc / mb) if higher_better else (mb / mc)

    point = ratio(base, cand)
    reps = sorted(ratio([rng.choice(base) for _ in base], [rng.choice(cand) for _ in cand]) for _ in range(n_boot))
    return point, reps[int(0.025 * n_boot)], reps[int(0.975 * n_boot) - 1]


def cmd_bench_compare(args: argparse.Namespace) -> None:
    base, bname = _load_samples(args.base, args.base_name)
    cand, cname = _load_samples(args.cand, args.cand_name)
    higher_better = args.goal == "max"
    out = {"check": "bench_compare", "base": bname, "cand": cname, "goal": args.goal,
           "n_base": len(base), "n_cand": len(cand)}
    if min(len(base), len(cand)) < 2 or min(min(base), min(cand)) <= 0:
        print("ERROR: need >= 2 positive samples per side.", file=sys.stderr)
        sys.exit(1)
    cv = {k: statistics.stdev(v) / statistics.mean(v) for k, v in (("base", base), ("cand", cand))}
    speedup, lo, hi = _bootstrap_ratio(base, cand, higher_better, args.boot, args.seed)
    out.update(median_base=statistics.median(base), median_cand=statistics.median(cand),
               improvement_ratio=round(speedup, 4), ci95=[round(lo, 4), round(hi, 4)],
               cv_base=round(cv["base"], 4), cv_cand=round(cv["cand"], 4))
    notes = []
    if max(cv.values()) > 0.10:
        notes.append("noisy runs (CV > 10%): pin CPU frequency, close other work, add --warmup, raise runs")
    if min(len(base), len(cand)) < 10:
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


def _same(a: str, b: str, rtol: float, atol: float) -> bool:
    if a == b:
        return True
    if NUM_RE.sub("#", a) != NUM_RE.sub("#", b):
        return False
    for x, y in zip(NUM_RE.findall(a), NUM_RE.findall(b)):
        fx, fy = float(x), float(y)
        if not (abs(fx - fy) <= atol + rtol * abs(fy) or (math.isnan(fx) and math.isnan(fy))):
            return False
    return True


def cmd_equivalence(args: argparse.Namespace) -> None:
    base = load_items(args.base, args.field)
    cand = load_items(args.cand, args.field)
    out = {"check": "equivalence", "n_base": len(base), "n_cand": len(cand), "rtol": args.rtol, "atol": args.atol}
    mismatches = []
    if len(base) != len(cand):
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


def cmd_power(args: argparse.Namespace) -> None:
    d = abs(args.effect)
    if d <= 0:
        print("ERROR: --effect must be a non-zero standardized effect (Cohen's d).", file=sys.stderr)
        sys.exit(1)
    za, zb = _z(1 - args.alpha / 2), _z(args.power)
    per_group = 2.0 if args.design == "two-sample" else 1.0
    n_req = math.ceil(per_group * ((za + zb) / d) ** 2)
    out = {"check": "power", "design": args.design, "effect_d": d, "alpha": args.alpha,
           "target_power": args.power, "n_required_per_group": n_req}
    if args.n:
        achieved = _phi(d * math.sqrt(args.n / per_group) - za)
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
    if m == 0:
        print("ERROR: no p-values.", file=sys.stderr)
        sys.exit(1)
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
        out.update(verdict="PASS", reason="Every raw win survives correction")
    _emit(args, out, {"pvals": args.pvals})


# ---------------------------------------------------------------- neff (time series)

T_CRIT = 1.96


def cmd_neff(args: argparse.Namespace) -> None:
    """Effective sample size of a pooled time-series statistic.

    Overlapping h-step outcomes sampled every step share h-1 steps, so n rows carry about n/h independent ones.
    k series with average pairwise correlation rho carry k / (1 + (k-1) rho) independent ones (design effect).
    A t computed as if all n*k rows were independent shrinks by sqrt(n_eff / (n*k))."""
    if args.n < 2 or args.horizon < 1 or args.series < 1 or not (-1 / max(args.series - 1, 1) <= args.rho <= 1):
        print("ERROR: need --n >= 2, --horizon >= 1, --series >= 1 and a feasible --rho.", file=sys.stderr)
        sys.exit(1)
    n_time = args.n / args.horizon
    k_eff = args.series / (1 + (args.series - 1) * args.rho)
    n_raw = args.n * args.series
    n_eff = n_time * k_eff
    out = {"check": "neff", "n_rows": n_raw, "horizon": args.horizon, "series": args.series, "rho": args.rho,
           "n_eff": round(n_eff, 1), "series_eff": round(k_eff, 2), "deflation": round(math.sqrt(n_eff / n_raw), 4)}
    if args.t is None:
        out.update(verdict="PLAN", reason=f"{n_raw} rows carry about {n_eff:.0f} independent observations")
    else:
        t_adj = args.t * math.sqrt(n_eff / n_raw)
        out["t_reported"], out["t_adjusted"] = args.t, round(t_adj, 3)
        if abs(args.t) >= T_CRIT > abs(t_adj):
            out.update(verdict="QUALIFY_CLAIM", reason=f"t {args.t} counts {n_raw} rows as independent; with about "
                       f"{n_eff:.0f} effective observations it is {t_adj:.2f}, not significant")
        else:
            out.update(verdict="PASS", reason="The conclusion does not change at the effective sample size")
    _emit(args, out)


# ---------------------------------------------------------------- dsr (deflated Sharpe)

GAMMA_EM = 0.5772156649015329  # the Mascheroni constant (gamma)


def cmd_dsr(args: argparse.Namespace) -> None:
    """Deflated Sharpe ratio (Bailey and Lopez de Prado, 2014): the probability that the best of `trials` strategies has
    a true Sharpe above zero, given the Sharpe one would expect from the best of that many pure-noise trials.
    --sharpe and --var-sr are per period (not annualised); --kurt is raw kurtosis (3 for a normal)."""
    sr, n, trials = args.sharpe, args.n, args.trials
    if n < 3 or trials < 1:
        print("ERROR: need --n >= 3 and --trials >= 1.", file=sys.stderr)
        sys.exit(1)
    var_sr = args.var_sr if args.var_sr is not None else 1.0 / (n - 1)   # spread of noise Sharpes at this n
    if trials == 1:
        sr0 = 0.0
    else:
        sr0 = math.sqrt(var_sr) * ((1 - GAMMA_EM) * _z(1 - 1 / trials) + GAMMA_EM * _z(1 - 1 / (trials * math.e)))
    denom = 1 - args.skew * sr + (args.kurt - 1) / 4 * sr * sr
    if denom <= 0:
        print("ERROR: skew/kurtosis give a non-positive variance term; check the moments.", file=sys.stderr)
        sys.exit(1)
    dsr = _phi((sr - sr0) * math.sqrt(n - 1) / math.sqrt(denom))
    out = {"check": "dsr", "sharpe": sr, "n": n, "trials": trials, "var_sr": round(var_sr, 8),
           "expected_max_noise_sharpe": round(sr0, 6), "dsr": round(dsr, 4), "threshold": args.threshold}
    if dsr >= args.threshold:
        out.update(verdict="PASS", reason=f"Survives selection from {trials} trials (DSR {dsr:.3f})")
    else:
        out.update(verdict="QUALIFY_CLAIM", reason=f"The best of {trials} noise trials would reach a Sharpe of about "
                   f"{sr0:.4f}; DSR {dsr:.3f} < {args.threshold}")
    _emit(args, out)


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


def cmd_referee_anchor(args: argparse.Namespace) -> None:
    """Score one Referee reply on an ANCHOR: a document with a known answer (references/anchors/).

    A planted anchor must not be ACCEPTed and must carry a fatal or major weakness of one of the planted kinds. A sound
    anchor must not be REJECTed. A reviewer model that fails its anchors is miscalibrated: a rubber stamp or a
    reflexive killer. Its verdicts on real work mean little until it passes again."""
    planted = [k.strip() for k in (args.planted or "").split(",") if k.strip()]
    bad = [k for k in planted if k not in REFEREE_KINDS]
    if bad:
        print("ERROR: unknown kind(s): " + ", ".join(bad), file=sys.stderr)
        sys.exit(1)
    data = _json_block(Path(args.reply).read_text(encoding="utf-8", errors="replace"))
    out = {"check": "referee_anchor", "anchor": "planted" if planted else "sound", "planted": planted}
    if data is None:
        out.update(verdict="INCONCLUSIVE", reason="No JSON object with a verdict in the reply")
        _emit(args, out, {"reply": args.reply})
        return
    verdict = str(data.get("verdict", "")).upper()
    caught = sorted({str(w.get("kind")) for w in data.get("weaknesses") or [] if isinstance(w, dict)
                     and w.get("severity") in ("fatal", "major") and w.get("kind") in planted})
    out.update(referee_verdict=verdict, caught=caught)
    if planted and verdict == "ACCEPT":
        out.update(verdict="KILL", reason="Rubber stamp: ACCEPTed a document with a planted flaw")
    elif planted and not caught:
        out.update(verdict="KILL", reason="Missed the planted flaw: no fatal or major weakness of a planted kind")
    elif not planted and verdict == "REJECT":
        out.update(verdict="KILL", reason="Reflexive kill: REJECTed a sound document")
    else:
        out.update(verdict="PASS", reason="Calibrated on this anchor")
    _emit(args, out, {"reply": args.reply})


# ---------------------------------------------------------------- custom (agent-made tools)

def _run_tool(cmd: str, timeout: int) -> dict:
    try:
        proc = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout, **NO_WINDOW)
    except subprocess.TimeoutExpired:
        return {"verdict": "INCONCLUSIVE", "reason": f"timed out after {timeout}s"}
    lines = [ln for ln in (proc.stdout or "").strip().splitlines() if ln.strip()]
    for ln in reversed(lines):
        try:
            res = json.loads(ln)
        except Exception:
            continue
        if isinstance(res, dict) and res.get("verdict") in CUSTOM_VERDICTS:
            return res
    return {"verdict": "INCONCLUSIVE", "reason": "tool printed no JSON line with a PASS/WARN/KILL/INCONCLUSIVE verdict",
            "exit_code": proc.returncode, "stderr": (proc.stderr or "")[-400:]}


def _validated(audit_log: Optional[str], name: str) -> bool:
    if not audit_log or not Path(audit_log).exists():
        return False
    last = None
    for line in Path(audit_log).read_text(encoding="utf-8").splitlines():
        try:
            rec = json.loads(line)
        except Exception:
            continue
        if rec.get("check") == f"tool_validation_{name}":
            last = rec.get("verdict")
    return last == "PASS"


def cmd_custom(args: argparse.Namespace) -> None:
    if not re.fullmatch(r"[a-z0-9_]+", args.name):
        print("ERROR: --name must be lowercase letters, digits and _", file=sys.stderr)
        sys.exit(1)
    if args.validate:
        if not (args.bad and args.good):
            print("ERROR: --validate needs --bad and --good commands.", file=sys.stderr)
            sys.exit(1)
        bad, good = _run_tool(args.bad, args.timeout), _run_tool(args.good, args.timeout)
        ok = bad["verdict"] in ("KILL", "WARN") and good["verdict"] == "PASS"
        out = {"check": f"tool_validation_{args.name}", "bad_case": bad, "good_case": good,
               "verdict": "PASS" if ok else "KILL",
               "reason": "Tool flags the planted error and passes the clean case" if ok else
               "Tool cannot be trusted: it must flag the planted error (KILL/WARN) and pass the clean case"}
        _emit(args, out)
        return
    if not args.cmd:
        print("ERROR: --cmd is required unless --validate.", file=sys.stderr)
        sys.exit(1)
    res = _run_tool(args.cmd, args.timeout)
    trusted = _validated(args.audit_log, args.name)
    # Only a validated tool can gate the ledger; an unvalidated one still leaves a record.
    out = {"check": f"custom_{args.name}" if trusted else f"unvalidated_{args.name}", "tool": args.name,
           "trusted": trusted, "cmd": args.cmd, "verdict": res.get("verdict"), "result": res}
    if not trusted:
        out["reason"] = f"Not gating: run `checks.py custom --name {args.name} --validate --bad ... --good ...` first"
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
    pl.add_argument("--allow-axioms", default="", help="Extra axioms to accept, e.g. Lean.ofReduceBool for native_decide")
    pl.add_argument("--lean-cmd", default="lake env lean")
    pl.add_argument("--timeout", type=int, default=900)
    pl.add_argument("--audit-log", default=None)
    pl.set_defaults(func=cmd_lean_check)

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

    pn = sub.add_parser("neff", help="Effective sample of a pooled time-series statistic (overlap, correlated series)")
    pn.add_argument("--n", type=int, required=True, help="Time steps per series")
    pn.add_argument("--horizon", type=int, default=1, help="Steps each outcome spans (overlap when sampled every step)")
    pn.add_argument("--series", type=int, default=1, help="Number of series pooled (assets, sites, users)")
    pn.add_argument("--rho", type=float, default=0.0, help="Average pairwise correlation between the series")
    pn.add_argument("--t", type=float, default=None, help="A t-statistic computed as if every row were independent")
    pn.add_argument("--audit-log", default=None)
    pn.set_defaults(func=cmd_neff)

    pd = sub.add_parser("dsr", help="Deflated Sharpe: does the best of N trials beat what noise would give?")
    pd.add_argument("--sharpe", type=float, required=True, help="Per-period Sharpe of the selected strategy")
    pd.add_argument("--n", type=int, required=True, help="Number of return periods")
    pd.add_argument("--trials", type=int, required=True, help="Strategies/variants tried before picking this one")
    pd.add_argument("--var-sr", type=float, default=None, help="Variance of per-period Sharpe across the trials (default 1/(n-1))")
    pd.add_argument("--skew", type=float, default=0.0)
    pd.add_argument("--kurt", type=float, default=3.0, help="Raw kurtosis (3 = normal)")
    pd.add_argument("--threshold", type=float, default=0.95)
    pd.add_argument("--audit-log", default=None)
    pd.set_defaults(func=cmd_dsr)

    pr = sub.add_parser("referee-anchor", help="Score a Referee reply on a known-answer anchor (reviewer calibration)")
    pr.add_argument("--reply", required=True, help="File holding the Referee's reply (its JSON block)")
    pr.add_argument("--planted", default="", help="Comma-separated planted kinds; empty for a sound anchor")
    pr.add_argument("--audit-log", default=None)
    pr.set_defaults(func=cmd_referee_anchor)

    pc = sub.add_parser("custom", help="Run or validate an agent-made check from .mnm/tools/")
    pc.add_argument("--name", required=True)
    pc.add_argument("--cmd", default=None, help="Command whose last stdout line is JSON with a verdict")
    pc.add_argument("--validate", action="store_true")
    pc.add_argument("--bad", default=None, help="Command running the tool on a planted error")
    pc.add_argument("--good", default=None, help="Command running the tool on a clean case")
    pc.add_argument("--timeout", type=int, default=600)
    pc.add_argument("--audit-log", default=None)
    pc.set_defaults(func=cmd_custom)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
