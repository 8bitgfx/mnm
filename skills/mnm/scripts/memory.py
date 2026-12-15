#!/usr/bin/env python3
"""MnM (Make No Mistake) collective research memory & role-specific context packet builder.

Stores append-only, Git-diffable JSONL knowledge in `.mnm/memory.jsonl` so every
discovery, falsified hypothesis, prior-art source, and unresolved disagreement
accumulates intelligence across iterations without forcing critics to inherit
coordinator bias.

Zero external dependencies (Python 3.9+ stdlib only).

Commands:
  memory.py add     --dir .mnm --kind discovery|error_slice|regime|proof|hypothesis|assumption|disagreement|question|falsified|source|decision|rule --who questioner --text "..." [--exp-id exp04] [--url ...] [--parent mem_...] [--contradicts mem_...] [--reopen-if "..."] [--global]
  memory.py retire  --dir .mnm --id mem_... [--global] --why "..."     (a rule or decision the user withdrew)
  memory.py resolve --dir .mnm --id mem_... --by-exp exp06 --outcome "..."
  memory.py check   --dir .mnm --id mem_... --by reviewer|<tool> --evidence "audit_id or argument"
  memory.py reopen  --dir .mnm --id mem_... --evidence "what contradicts it"
  memory.py list    --dir .mnm [--kind ...] [--status open|resolved|all]
  memory.py search  --dir .mnm --query "kernel residual"
  memory.py packet  --dir .mnm --role scout|reviewer|questioner [--ledger experiments.tsv] [--audit-log .mnm/audits.jsonl] [--since-exp exp02] [--files a.py,b.py]
"""

import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import chain
from ledger import detect_git_sha, load_meta_and_rows, select_champions

# What an entry rests on. Measured: discovery, error_slice, regime. Derived: proof.
# Not yet established (open until resolved): hypothesis, assumption, disagreement, question.
# A proof starts "claimed" and only counts as settled once checked (by the Reviewer or a checker
# receipt such as lean-check). Anything settled can be reopened by new evidence.
# From the user: decision (their answer to an intent question for this project: settled, never re-asked) and
# rule (a standing correction or preference: "always X", "never Y"). A rule added with --global applies to every
# project and lives next to the config (~/.mnm/rules.jsonl, or $MNM_RULES). Every council packet shows both.
MEMORY_KINDS = (
    "discovery", "error_slice", "regime", "proof",
    "hypothesis", "assumption", "disagreement", "question", "falsified", "source",
    "decision", "rule",
)
USER_KINDS = ("decision", "rule")
OPEN_KINDS = ("hypothesis", "assumption", "disagreement", "question")
VALID_ROLES = ("scout", "reviewer", "questioner")


def memory_file(state_dir: Path) -> Path:
    return state_dir / "memory.jsonl"


def global_rules_file() -> Path:
    if os.environ.get("MNM_RULES"):
        return Path(os.environ["MNM_RULES"])
    return Path(os.environ.get("MNM_CONFIG") or Path.home() / ".mnm" / "config.json").parent / "rules.jsonl"


def _target(state_dir: Path, is_global: bool) -> Path:
    return global_rules_file() if is_global else memory_file(state_dir)


def user_rules(state_dir: Path) -> List[dict]:
    """Active standing rules: the user's global ones, then this project's."""
    out = []
    for e in load_entries(state_dir, global_rules_file()) + load_entries(state_dir):
        if e.get("kind") == "rule" and e.get("status") == "active":
            out.append(e)
    return out


def load_entries(state_dir: Path, path: Optional[Path] = None) -> List[dict]:
    mf = path or memory_file(state_dir)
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
        elif op == "answer" and rid in items:
            items[rid]["status"] = "answered"
            items[rid]["answer"] = rec.get("text", "")
            items[rid]["answer_evidence"] = rec.get("evidence", "")
            items[rid]["answered_by"] = rec.get("by", "")
            items[rid]["answered_at"] = rec.get("timestamp_utc", "")
        elif op == "check" and rid in items:
            items[rid]["status"] = "checked"
            items[rid]["checked_by"] = rec.get("by", "")
            items[rid]["check_evidence"] = rec.get("evidence", "")
        elif op == "retire" and rid in items:
            items[rid]["status"] = "retired"
            items[rid]["retired_why"] = rec.get("why", "")
        elif op == "reopen" and rid in items:
            items[rid]["status"] = "reopened"
            items[rid]["reopen_evidence"] = rec.get("evidence", "")
            items[rid]["reopened_by"] = rec.get("by_id", "")
    return [items[rid] for rid in order if rid in items]


def topic_of(e: dict) -> str:
    """The council topic a record belongs to ("main" unless the council named one)."""
    return next((t[6:] for t in e.get("tags") or [] if str(t).startswith("topic:")), "main")


def session_questions(entries: List[dict], status: str, sid: Optional[str] = None,
                      topic: Optional[str] = None) -> List[dict]:
    """This chat's questions with that status, in one topic when a council runs on a topic
    (every question when no session is set)."""
    sid = sid if sid is not None else os.environ.get("MNM_SESSION")
    topic = topic if topic is not None else os.environ.get("MNM_TOPIC")
    return [e for e in entries if e.get("kind") == "question" and e.get("status") == status
            and (not sid or e.get("session") == sid) and (not topic or topic_of(e) == topic)]


def cmd_add(args: argparse.Namespace) -> None:
    state_dir = Path(args.dir).resolve()
    if args.is_global and args.kind != "rule":
        print("ERROR: only --kind rule can be --global (a decision belongs to its project).", file=sys.stderr)
        sys.exit(1)
    target = _target(state_dir, args.is_global)
    target.parent.mkdir(parents=True, exist_ok=True)
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    git_sha = "" if args.is_global else (args.git_sha or detect_git_sha())
    raw = f"{ts}|{args.kind}|{args.who}|{args.text}"
    rid = f"mem_{hashlib.blake2b(raw.encode('utf-8'), digest_size=5).hexdigest()}"
    rec = {
        "op": "add",
        "id": rid,
        "timestamp_utc": ts,
        **({"session": os.environ["MNM_SESSION"]} if os.environ.get("MNM_SESSION") else {}),
        "kind": args.kind,
        "who": args.who,
        "exp_id": args.exp_id or "",
        "git_sha": git_sha,
        "status": "open" if args.kind in OPEN_KINDS else ("claimed" if args.kind == "proof" else "active"),
        "text": args.text.strip(),
    }
    if args.parent:
        rec["parent"] = args.parent.strip()
    if args.reopen_if:
        rec["reopen_if"] = args.reopen_if.strip()
    if args.contradicts:
        rec["contradicts"] = args.contradicts.strip()
    if args.url:
        rec["url"] = args.url.strip()
    if args.tags:
        rec["tags"] = [t.strip() for t in args.tags.split(",") if t.strip()]
    recs = [rec]
    if args.contradicts:
        if not any(e["id"] == args.contradicts for e in load_entries(state_dir)):
            print(f"ERROR: --contradicts target '{args.contradicts}' not found", file=sys.stderr)
            sys.exit(1)
        recs.append({
            "op": "reopen", "id": args.contradicts, "timestamp_utc": ts,
            "evidence": f"contradicted by {rid}: {rec['text']}", "by_id": rid,
        })
    chain.append(target, recs)
    out = {"id": rid, "kind": args.kind, "status": rec["status"]}
    if args.is_global:
        out["global"] = str(target)
    if args.contradicts:
        out["reopened"] = args.contradicts
    print(json.dumps(out))


def _append_op(state_dir: Path, rec: dict) -> None:
    if not any(e["id"] == rec["id"] for e in load_entries(state_dir)):
        print(f"ERROR: Memory entry '{rec['id']}' not found in {memory_file(state_dir)}", file=sys.stderr)
        sys.exit(1)
    rec["timestamp_utc"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    chain.append(memory_file(state_dir), [rec])


def cmd_retire(args: argparse.Namespace) -> None:
    state_dir = Path(args.dir).resolve()
    target = _target(state_dir, args.is_global)
    e = next((e for e in load_entries(state_dir, target) if e["id"] == args.id), None)
    if not e or e.get("kind") not in USER_KINDS:
        print(f"ERROR: no rule or decision '{args.id}' in {target}", file=sys.stderr)
        sys.exit(1)
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    chain.append(target, [{"op": "retire", "id": args.id, "timestamp_utc": ts, "why": args.why.strip()}])
    print(json.dumps({"id": args.id, "status": "retired"}))


def cmd_check(args: argparse.Namespace) -> None:
    _append_op(Path(args.dir).resolve(), {"op": "check", "id": args.id, "by": args.by, "evidence": args.evidence.strip()})
    print(json.dumps({"id": args.id, "status": "checked", "by": args.by}))


def cmd_reopen(args: argparse.Namespace) -> None:
    _append_op(Path(args.dir).resolve(), {"op": "reopen", "id": args.id, "evidence": args.evidence.strip()})
    print(json.dumps({"id": args.id, "status": "reopened"}))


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
    chain.append(memory_file(state_dir), [rec])
    print(json.dumps({"id": args.id, "status": "resolved", "by_exp": rec["by_exp"]}))


def cmd_list(args: argparse.Namespace) -> None:
    state_dir = Path(args.dir).resolve()
    entries = load_entries(state_dir)
    if args.kind == "rule":
        entries = load_entries(state_dir, global_rules_file()) + entries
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
    reopen = f" [reopen if: {e['reopen_if']}]" if e.get("reopen_if") else ""
    if e.get("kind") == "proof":
        return f"- [{e['id']}] proof (checked by {e.get('checked_by', '?')}): {e['text']}{reopen}"
    by = f" ({e['resolved_by_exp']})" if e.get("resolved_by_exp") else ""
    return f"- [{e['id']}] {e['kind']}: {e['text']} -> {e.get('resolution', '')}{by}{reopen}"


def _format_reopened(e: dict) -> str:
    return f"- [{e['id']}] {e['kind']}: {e['text']} | REOPENED: {e.get('reopen_evidence', '')}"


def _format_question(e: dict) -> str:
    parent = f" (follows {e['parent']})" if e.get("parent") else ""
    return f"- [{e['id']}]{parent} {e['text']}"


def cmd_answer(args: argparse.Namespace) -> None:
    """The Builder's answer to one question. The Socratic Questioner examines it next (council stage followup)."""
    state_dir = Path(args.dir).resolve()
    entries = {e["id"]: e for e in load_entries(state_dir)}
    q = entries.get(args.id)
    if not q:
        print(f"ERROR: Memory entry '{args.id}' not found in {memory_file(state_dir)}", file=sys.stderr)
        sys.exit(1)
    if q.get("kind") != "question":
        print(f"ERROR: {args.id} is a {q.get('kind')}, not a question.", file=sys.stderr)
        sys.exit(1)
    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    rec = {"op": "answer", "id": args.id, "timestamp_utc": ts, "text": args.text.strip(),
           "evidence": (args.evidence or "").strip(), "by": args.who}
    chain.append(memory_file(state_dir), [rec])
    print(json.dumps({"id": args.id, "status": "answered",
                      "next": "Run mnm_council stage=followup: the Socratic Questioner examines the answer."}))


def _format_answered(e: dict) -> str:
    ev = f" [evidence: {e['answer_evidence']}]" if e.get("answer_evidence") else ""
    return f"- [{e['id']}] Q: {e['text']}\n  A ({e.get('answered_by') or 'builder'}): {e.get('answer', '')}{ev}"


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

    rules = user_rules(state_dir)
    decisions = [e for e in entries if e.get("kind") == "decision" and e.get("status") == "active"]
    if rules:
        lines.append("\n## USER RULES (STANDING CORRECTIONS; WORK THAT BREAKS ONE IS A FINDING)")
        for r in rules[-12:]:
            lines.append(f"- [{r['id']}] {r['text']}")
    if decisions:
        lines.append("\n## USER DECISIONS (THE USER SETTLED THESE; DO NOT ASK AGAIN, CHECK THE WORK FOLLOWS THEM)")
        for d in decisions[-10:]:
            lines.append(f"- [{d['id']}] {d['text']}")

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
    unchecked_proofs = [e for e in proofs if e.get("status") == "claimed"]
    regimes = [e for e in entries if e.get("kind") == "regime"]
    hypotheses = [e for e in entries if e.get("kind") == "hypothesis" and e.get("status") == "open"]
    questions = session_questions(entries, "open")  # other chats' questions stay in their own sessions
    answered = session_questions(entries, "answered")
    reopened = [e for e in entries if e.get("status") == "reopened"]
    # Settled answers: checked proofs plus anything resolved. Shown so nobody re-asks them,
    # each with the evidence that would reopen it. Reopened items drop out of this list.
    settled = [e for e in proofs if e.get("status") == "checked"] + [
        e for e in entries if e.get("kind") in OPEN_KINDS and e.get("status") == "resolved"
    ]

    if role in ("reviewer", "referee"):
        lines.append("\n## AUDIT RECEIPTS (DETERMINISTIC)")
        if latest_audits:
            for chk, rec in sorted(latest_audits.items()):
                lines.append(f"- {chk}: verdict={rec.get('verdict')} (id={rec.get('audit_id')}, ts={rec.get('timestamp_utc')})")
        else:
            lines.append("- NONE (no audit.py / checks.py receipts yet)")

        lines.append("\n## CODE REVISION & DIFF STAT")
        lines.append(_git_diff_stat())
        if args.files:
            lines.append(f"Files to inspect: {args.files}")

        if unchecked_proofs:
            lines.append("\n## CLAIMED DERIVATIONS (UNCHECKED: CHECK THE MATH, THEN memory.py check)")
            for pr in unchecked_proofs[-5:]:
                lines.append(_format_entry(pr))
        if reopened:
            lines.append("\n## REOPENED BY NEW EVIDENCE")
            for ro in reopened[-5:]:
                lines.append(_format_reopened(ro))
        if assumptions:
            lines.append("\n## COORDINATOR ASSUMPTIONS (UNVERIFIED: AUDIT THESE)")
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
        if answered:
            lines.append("\n## ANSWERS TO EXAMINE (FOR EACH: ASK ABOUT THE ANSWER, OR SETTLE IT AND SAY WHY)")
            for q in answered[-8:]:
                lines.append(_format_answered(q))
        if questions:
            lines.append("\n## OPEN QUESTION CHAINS (CONTINUE THE DEEPEST ONE)")
            for q in questions[-8:]:
                lines.append(_format_question(q))
        if unchecked_proofs:
            lines.append("\n## CLAIMED, NOT YET CHECKED")
            for pr in unchecked_proofs[-5:]:
                lines.append(_format_entry(pr))
        if reopened:
            lines.append("\n## REOPENED BY NEW EVIDENCE (ASK AGAIN)")
            for ro in reopened[-5:]:
                lines.append(_format_reopened(ro))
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
        if questions:
            lines.append("\n## OPEN QUESTIONS (FIND WHO ALREADY ANSWERED THEM)")
            for q in questions[-5:]:
                lines.append(_format_question(q))
        if reopened:
            lines.append("\n## REOPENED FINDINGS (LOOK FOR EVIDENCE EITHER WAY)")
            for ro in reopened[-4:]:
                lines.append(_format_reopened(ro))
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
    pa.add_argument("--parent", default="", help="Entry this one follows from (question chains)")
    pa.add_argument("--contradicts", default="", help="Entry this evidence contradicts; reopens it")
    pa.add_argument("--reopen-if", default="", help="Evidence that would reopen this finding")
    pa.add_argument("--global", dest="is_global", action="store_true", help="A rule for every project (saved next to the config)")
    pa.set_defaults(func=cmd_add)

    pt = sub.add_parser("retire", help="Withdraw a rule or decision the user no longer holds")
    pt.add_argument("--dir", default=".mnm")
    pt.add_argument("--id", required=True)
    pt.add_argument("--why", required=True)
    pt.add_argument("--global", dest="is_global", action="store_true")
    pt.set_defaults(func=cmd_retire)

    pc = sub.add_parser("check", help="Mark a claimed proof (or any entry) checked by the Reviewer or a checker receipt")
    pc.add_argument("--dir", default=".mnm")
    pc.add_argument("--id", required=True)
    pc.add_argument("--by", required=True)
    pc.add_argument("--evidence", required=True)
    pc.set_defaults(func=cmd_check)

    po = sub.add_parser("reopen", help="Reopen a settled, checked or resolved entry because of new evidence")
    po.add_argument("--dir", default=".mnm")
    po.add_argument("--id", required=True)
    po.add_argument("--evidence", required=True)
    po.set_defaults(func=cmd_reopen)

    pr = sub.add_parser("resolve", help="Mark an open hypothesis, assumption, question or disagreement resolved (by an experiment, derivation or source)")
    pr.add_argument("--dir", default=".mnm")
    pr.add_argument("--id", required=True)
    pr.add_argument("--by-exp", default="")
    pr.add_argument("--outcome", required=True)
    pr.set_defaults(func=cmd_resolve)

    pw = sub.add_parser("answer", help="Answer a question (Builder). The Socratic Questioner examines the answer next: council stage followup")
    pw.add_argument("--dir", default=".mnm")
    pw.add_argument("--id", required=True)
    pw.add_argument("--text", required=True)
    pw.add_argument("--evidence", default="", help="exp id, receipt id, file:line, URL or derivation behind the answer")
    pw.add_argument("--who", default="builder")
    pw.set_defaults(func=cmd_answer)

    pl = sub.add_parser("list", help="List memory entries")
    pl.add_argument("--dir", default=".mnm")
    pl.add_argument("--kind", choices=MEMORY_KINDS, default=None)
    pl.add_argument("--status", choices=["open", "active", "claimed", "checked", "resolved", "reopened", "retired", "all"], default="all")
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
