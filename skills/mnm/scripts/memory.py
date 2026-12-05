#!/usr/bin/env python3
"""MnM (Make No Mistake) collective research memory & role-specific context packet builder.

Stores append-only, Git-diffable JSONL knowledge in `.mnm/memory.jsonl` so every
discovery, falsified hypothesis, prior-art source, and unresolved disagreement
accumulates intelligence across iterations without forcing critics to inherit
coordinator bias.

Zero external dependencies (Python 3.9+ stdlib only).

Commands:
  memory.py add     --dir .mnm --kind discovery|error_slice|regime|proof|hypothesis|assumption|disagreement|falsified|source --who questioner --text "..." [--exp-id exp04] [--url ...]
  memory.py resolve --dir .mnm --id mem_... --by-exp exp06 --outcome "..."
  memory.py list    --dir .mnm [--kind ...] [--status open|resolved|all]
  memory.py search  --dir .mnm --query "kernel residual"
  memory.py packet  --dir .mnm --role scout|reviewer|questioner [--ledger experiments.tsv] [--audit-log .mnm/audits.jsonl] [--since-exp exp02] [--files a.py,b.py]
"""

import argparse
import hashlib
import json
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from ledger import detect_git_sha, load_meta_and_rows, select_champions

# What an entry rests on. Measured: discovery, error_slice, regime. Derived: proof.
# Not yet established (open until an experiment resolves it): hypothesis, assumption, disagreement.
MEMORY_KINDS = (
    "discovery", "error_slice", "regime", "proof",
    "hypothesis", "assumption", "disagreement", "falsified", "source",
)
OPEN_KINDS = ("hypothesis", "assumption", "disagreement")
VALID_ROLES = ("scout", "reviewer", "questioner")


def memory_file(state_dir: Path) -> Path:
    return state_dir / "memory.jsonl"


def load_entries(state_dir: Path) -> List[dict]:
    mf = memory_file(state_dir)
    if not mf.exists():
        return []
    items: Dict[str, dict] = {}
    order: List[str] = []
    for line in mf.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            rec = json.loads(line)
        except Exception:
            continue
        op = rec.get("op", "add")
        rid = rec.get("id")
        if not rid:
            continue
        if op == "add":
            items[rid] = rec
            order.append(rid)
        elif op == "resolve" and rid in items:
            items[rid]["status"] = "resolved"
            items[rid]["resolved_by_exp"] = rec.get("by_exp", "")
            items[rid]["resolution"] = rec.get("outcome", "")
            items[rid]["resolved_at"] = rec.get("timestamp_utc", "")
    return [items[rid] for rid in order if rid in items]


def cmd_add(args: argparse.Namespace) -> None:
    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    git_sha = args.git_sha or detect_git_sha()
    raw = f"{ts}|{args.kind}|{args.who}|{args.text}"
    rid = f"mem_{hashlib.blake2b(raw.encode('utf-8'), digest_size=5).hexdigest()}"
    rec = {
        "op": "add",
        "id": rid,
        "timestamp_utc": ts,
        "kind": args.kind,
        "who": args.who,
        "exp_id": args.exp_id or "",
        "git_sha": git_sha,
        "status": "open" if args.kind in OPEN_KINDS else "active",
        "text": args.text.strip(),
    }
    if args.url:
        rec["url"] = args.url.strip()
    if args.tags:
        rec["tags"] = [t.strip() for t in args.tags.split(",") if t.strip()]
    with open(memory_file(state_dir), "a", encoding="utf-8") as f:
        f.write(json.dumps(rec) + "\n")
    print(json.dumps({"id": rid, "kind": args.kind, "status": rec["status"]}))


def cmd_resolve(args: argparse.Namespace) -> None:
    state_dir = Path(args.dir).resolve()
    entries = load_entries(state_dir)
    if not any(e["id"] == args.id for e in entries):
        print(f"ERROR: Memory entry '{args.id}' not found in {memory_file(state_dir)}", file=sys.stderr)
        sys.exit(1)
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rec = {
        "op": "resolve",
        "id": args.id,
        "timestamp_utc": ts,
        "by_exp": args.by_exp or "",
        "outcome": args.outcome.strip(),
    }
    with open(memory_file(state_dir), "a", encoding="utf-8") as f:
        f.write(json.dumps(rec) + "\n")
    print(json.dumps({"id": args.id, "status": "resolved", "by_exp": rec["by_exp"]}))


def cmd_list(args: argparse.Namespace) -> None:
    entries = load_entries(Path(args.dir).resolve())
    if args.kind:
        entries = [e for e in entries if e.get("kind") == args.kind]
    if args.status and args.status != "all":
        entries = [e for e in entries if e.get("status") == args.status]
    entries = entries[-args.limit :]
    if args.json:
        print(json.dumps(entries, indent=2))
        return
    if not entries:
        print("(no memory entries)")
        return
    for e in entries:
        exp = f" @{e['exp_id']}" if e.get("exp_id") else ""
        url = f" ({e['url']})" if e.get("url") else ""
        res = f" -> RESOLVED({e.get('resolved_by_exp','')}): {e.get('resolution','')}" if e.get("status") == "resolved" else ""
        print(f"- [{e['id']}] ({e['kind']}/{e['status']} by {e['who']}{exp} git:{e.get('git_sha','?')}): {e['text']}{url}{res}")


def cmd_search(args: argparse.Namespace) -> None:
    entries = load_entries(Path(args.dir).resolve())
    tokens = [t.lower() for t in re.findall(r"[a-zA-Z0-9_]+", args.query) if len(t) >= 2]
    if not tokens:
        print("(empty query)")
        return
    scored: List[Tuple[int, dict]] = []
    for e in entries:
        hay = " ".join(
            [
                e.get("text", ""),
                e.get("kind", ""),
                e.get("who", ""),
                e.get("url", ""),
                e.get("resolution", ""),
                " ".join(e.get("tags", [])),
            ]
        ).lower()
        hits = sum(1 for tok in tokens if tok in hay)
        if hits > 0:
            scored.append((hits, e))
    scored.sort(key=lambda t: t[0], reverse=True)
    top = [e for _, e in scored[: args.limit]]
    if args.json:
        print(json.dumps(top, indent=2))
        return
    if not top:
        print("(no matches)")
        return
    for e in top:
        print(f"- [{e['id']}] ({e['kind']} by {e['who']} @{e.get('exp_id','')}): {e['text']}")


def _slice_after_exp(items: List[dict], since_exp: Optional[str], key: str = "exp_id") -> List[dict]:
    if not since_exp:
        return items
    idx = -1
    for i, r in enumerate(items):
        if r.get(key) == since_exp:
            idx = i
    return items[idx + 1 :] if idx >= 0 else items


def _load_audits(audit_log: Optional[str]) -> List[dict]:
    if not audit_log:
        return []
    p = Path(audit_log)
    if not p.exists():
        return []
    out = []
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except Exception:
            continue
    return out


def _git_diff_stat() -> str:
    try:
        out = subprocess.check_output(
            ["git", "diff", "--stat", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        return out or "(working tree clean)"
    except Exception:
        return "(git unavailable)"


def _format_entry(e: dict) -> str:
    exp = f" @{e['exp_id']}" if e.get("exp_id") else ""
    sha = f" git:{e['git_sha']}" if e.get("git_sha") else ""
    url = f" | {e['url']}" if e.get("url") else ""
    return f"- [{e['id']}] ({e['who']}{exp}{sha}): {e['text']}{url}"


def _format_settled(e: dict) -> str:
    if e.get("kind") == "proof":
        return f"- [{e['id']}] proof: {e['text']}"
    by = f" ({e['resolved_by_exp']})" if e.get("resolved_by_exp") else ""
    return f"- [{e['id']}] {e['kind']}: {e['text']} -> {e.get('resolution', '')}{by}"


def cmd_packet(args: argparse.Namespace) -> None:
    role = args.role
    state_dir = Path(args.dir).resolve()
    entries = load_entries(state_dir)
    git_sha = detect_git_sha()

    meta: dict = {}
    rows: List[dict] = []
    if args.ledger and Path(args.ledger).exists():
        meta, rows = load_meta_and_rows(args.ledger)

    latest_exp = rows[-1]["exp_id"] if rows else "none"
    recent_rows = _slice_after_exp(rows, args.since_exp, key="exp_id") if args.since_exp else rows[-args.tail :]

    audit_path = args.audit_log or meta.get("audit_log") or str(state_dir / "audits.jsonl")
    audits = _load_audits(audit_path)
    latest_audits: Dict[str, dict] = {}
    for a in audits:
        if a.get("check"):
            latest_audits[a["check"]] = a

    lines: List[str] = []
    lines.append(f"[MNM CONTEXT PACKET | role={role} | latest_exp={latest_exp} | git_sha={git_sha}]")
    if args.since_exp:
        lines.append(f"(Incremental update since {args.since_exp})")

    if meta:
        goal = meta["goal"]
        by_scale, headline = select_champions(rows, goal)
        total_wall = sum(float(r.get("wall_s") or 0.0) for r in rows)
        lines.append("\n## VERIFIED METRICS & LEDGER (RAW FACTS)")
        lines.append(
            f"Metric: {meta['metric']} ({goal}) | Secondary: {meta.get('secondary_metric') or 'none'} "
            f"| Split: {meta.get('split_type', 'unspecified')} | Budget/run: {meta['budget_s']}s "
            f"| Runs: {len(rows)} | Total compute: {total_wall:.2f}s"
        )
        if headline:
            lines.append(
                f"Verified Champion ({headline.get('scale','full')}): {headline['exp_id']} = "
                f"{float(headline['metric_val']):.4f} [{headline.get('secondary','')}] ({headline['hypothesis']})"
            )
        for sc in ("full", "mid", "tiny"):
            if sc in by_scale and by_scale[sc] is not headline:
                b = by_scale[sc]
                lines.append(f"Best ({sc}): {b['exp_id']} = {float(b['metric_val']):.4f} ({b['hypothesis']})")

        if recent_rows:
            lines.append("Recent Runs:")
            for r in recent_rows:
                tr = f" tr={float(r['train_val']):.4f}" if r.get("train_val") else ""
                std = f"±{float(r['metric_std']):.4f}" if r.get("metric_std") else ""
                sec = f" [{r['secondary']}]" if r.get("secondary") else ""
                pv = f" p={float(r['p_value']):.4f}" if r.get("p_value") else ""
                lines.append(
                    f"  - {r['exp_id']} ({r.get('scale','full')}/{r.get('kind','optimize')}, {r.get('n_seeds','1')}s, git:{r.get('git_sha','?')}): "
                    f"{float(r['metric_val']):.4f}{std}{tr}{sec}{pv} gain={float(r['delta_vs_best']):+.4f} "
                    f"wall={float(r['wall_s']):.2f}s [{r['decision']}] alarm={r.get('alarms','OK')} | {r['hypothesis']}"
                )

    discoveries = [e for e in entries if e.get("kind") == "discovery"]
    error_slices = [e for e in entries if e.get("kind") == "error_slice"]
    assumptions = [e for e in entries if e.get("kind") == "assumption" and e.get("status") == "open"]
    disagreements = [e for e in entries if e.get("kind") == "disagreement" and e.get("status") == "open"]
    falsified = [e for e in entries if e.get("kind") == "falsified"]
    sources = [e for e in entries if e.get("kind") == "source"]
    proofs = [e for e in entries if e.get("kind") == "proof"]
    regimes = [e for e in entries if e.get("kind") == "regime"]
    hypotheses = [e for e in entries if e.get("kind") == "hypothesis" and e.get("status") == "open"]
    # Settled answers: derivations plus anything an experiment resolved. Shown so nobody re-asks them.
    settled = proofs + [e for e in entries if e.get("kind") in OPEN_KINDS and e.get("status") == "resolved"]

    if role == "reviewer":
        lines.append("\n## AUDIT RECEIPTS (DETERMINISTIC)")
        if latest_audits:
            for chk, rec in sorted(latest_audits.items()):
                lines.append(f"- {chk}: verdict={rec.get('verdict')} (id={rec.get('audit_id')}, ts={rec.get('timestamp_utc')})")
        else:
            lines.append("- NONE (Phase-0 audit.py receipts missing)")

        lines.append("\n## CODE REVISION & DIFF STAT")
        lines.append(_git_diff_stat())
        if args.files:
            lines.append(f"Files to inspect: {args.files}")

        if proofs:
            lines.append("\n## DERIVATIONS (CHECK THE MATH)")
            for pr in proofs[-5:]:
                lines.append(_format_entry(pr))
        if assumptions:
            lines.append("\n## COORDINATOR ASSUMPTIONS (UNVERIFIED — AUDIT THESE)")
            for a in assumptions[-6:]:
                lines.append(_format_entry(a))
        if disagreements:
            lines.append("\n## OPEN DISAGREEMENTS")
            for d in disagreements[-5:]:
                lines.append(_format_entry(d))

    elif role == "questioner":
        if error_slices:
            lines.append("\n## EMPIRICAL ERROR SLICES (RAW FACTS)")
            for s in error_slices[-5:]:
                lines.append(_format_entry(s))
        if discoveries:
            lines.append("\n## VERIFIED DISCOVERIES (VERBATIM)")
            for d in discoveries[-8:]:
                lines.append(_format_entry(d))
        if assumptions:
            lines.append("\n## UNVERIFIED ASSUMPTIONS & INTERPRETATIONS (QUESTION THESE)")
            for a in assumptions[-6:]:
                lines.append(_format_entry(a))
        if disagreements:
            lines.append("\n## OPEN UNRESOLVED DISAGREEMENTS")
            for d in disagreements[-6:]:
                lines.append(_format_entry(d))
        if regimes:
            lines.append("\n## WHERE IT HELPS / WHERE IT FAILS (MEASURED)")
            for rg in regimes[-6:]:
                lines.append(_format_entry(rg))
        if hypotheses:
            lines.append("\n## OPEN HYPOTHESES (NOT YET TESTED)")
            for h in hypotheses[-6:]:
                lines.append(_format_entry(h))
        if falsified:
            lines.append("\n## FALSIFIED HYPOTHESES (ALREADY ELIMINATED)")
            for f_item in falsified[-6:]:
                lines.append(_format_entry(f_item))
        if settled:
            lines.append("\n## SETTLED (DO NOT RE-ASK; ASK WHAT THEY IMPLY)")
            for st in settled[-8:]:
                lines.append(_format_settled(st))

    elif role == "scout":
        if error_slices:
            lines.append("\n## EMPIRICAL PROBLEM GEOMETRY & ERROR SLICES")
            for s in error_slices[-5:]:
                lines.append(_format_entry(s))
        if discoveries:
            lines.append("\n## VERIFIED DISCOVERIES")
            for d in discoveries[-6:]:
                lines.append(_format_entry(d))
        if regimes:
            lines.append("\n## WHERE IT HELPS / FAILS (FIND WHO STUDIED THESE CONDITIONS)")
            for rg in regimes[-5:]:
                lines.append(_format_entry(rg))
        if hypotheses:
            lines.append("\n## OPEN HYPOTHESES (FIND PRIOR EVIDENCE)")
            for h in hypotheses[-5:]:
                lines.append(_format_entry(h))
        if disagreements:
            lines.append("\n## OPEN TECHNICAL QUESTIONS / DISAGREEMENTS")
            for d in disagreements[-5:]:
                lines.append(_format_entry(d))
        if falsified:
            lines.append("\n## ALREADY ELIMINATED APPROACHES")
            for f_item in falsified[-6:]:
                lines.append(_format_entry(f_item))
        if sources:
            lines.append("\n## PREVIOUSLY CHECKED PRIOR ART (DO NOT RE-SEARCH)")
            for src in sources[-12:]:
                lines.append(_format_entry(src))
        if args.files:
            lines.append(f"\nFiles relevant to problem: {args.files}")

    packet = "\n".join(lines)
    est_tokens = max(1, len(packet) // 4)
    if args.with_stats:
        packet += f"\n\n[packet_chars={len(packet)}, est_tokens~{est_tokens}]"
    print(packet)


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to cp1252 and mangle "±"
    p = argparse.ArgumentParser(description="MnM Collective Research Memory & Role Context Packet Builder")
    sub = p.add_subparsers(dest="cmd", required=True)

    pa = sub.add_parser("add", help="Record a measured fact, derivation, regime, hypothesis, assumption, disagreement, falsified idea, or source")
    pa.add_argument("--dir", default=".mnm")
    pa.add_argument("--kind", choices=MEMORY_KINDS, required=True)
    pa.add_argument("--who", required=True)
    pa.add_argument("--text", required=True)
    pa.add_argument("--exp-id", default="")
    pa.add_argument("--git-sha", default=None)
    pa.add_argument("--url", default="")
    pa.add_argument("--tags", default="")
    pa.set_defaults(func=cmd_add)

    pr = sub.add_parser("resolve", help="Mark an open hypothesis, assumption or disagreement resolved by an experiment")
    pr.add_argument("--dir", default=".mnm")
    pr.add_argument("--id", required=True)
    pr.add_argument("--by-exp", default="")
    pr.add_argument("--outcome", required=True)
    pr.set_defaults(func=cmd_resolve)

    pl = sub.add_parser("list", help="List memory entries")
    pl.add_argument("--dir", default=".mnm")
    pl.add_argument("--kind", choices=MEMORY_KINDS, default=None)
    pl.add_argument("--status", choices=["open", "active", "resolved", "all"], default="all")
    pl.add_argument("--limit", type=int, default=30)
    pl.add_argument("--json", action="store_true")
    pl.set_defaults(func=cmd_list)

    ps = sub.add_parser("search", help="Keyword search across collective memory")
    ps.add_argument("--dir", default=".mnm")
    ps.add_argument("--query", required=True)
    ps.add_argument("--limit", type=int, default=10)
    ps.add_argument("--json", action="store_true")
    ps.set_defaults(func=cmd_search)

    pp = sub.add_parser("packet", help="Assemble a bias-separated, role-specific context packet")
    pp.add_argument("--dir", default=".mnm")
    pp.add_argument("--role", choices=VALID_ROLES, required=True)
    pp.add_argument("--ledger", default="experiments.tsv")
    pp.add_argument("--audit-log", default=None)
    pp.add_argument("--since-exp", default=None, help="Only include runs after this exp_id (incremental update)")
    pp.add_argument("--tail", type=int, default=8)
    pp.add_argument("--files", default="")
    pp.add_argument("--with-stats", action="store_true")
    pp.set_defaults(func=cmd_packet)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
