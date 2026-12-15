#!/usr/bin/env python3
"""MnM (Make No Mistake) collective research memory & role-specific context packet builder.

Stores append-only, Git-diffable JSONL knowledge in `.mnm/memory.jsonl` so every
discovery, falsified hypothesis, prior-art source, and unresolved disagreement
accumulates intelligence across iterations without forcing critics to inherit
coordinator bias.

Zero external dependencies (Python 3.9+ stdlib only).

Authors are checked, not taken on trust. This command line records as the Builder. "The user said" needs a
source MnM recorded itself (a prompt from the hook, a panel answer or message); "the Reviewer checked" needs
the council job or the receipt that shows it. What can't be shown is kept, labelled "claimed by the Builder".

Commands:
  memory.py add     --dir .mnm --kind <kind> --text "..." [--why "..."] [--files a.py,b.py] [--exp-id exp04] [--url ...]
                    [--parent mem_...] [--contradicts mem_...] [--reopen-if "..."] [--next "..."] [--who user --from p_...|a_...|u_...] [--global]
     kinds: goal state decision rule | discovery error_slice regime proof | hypothesis assumption disagreement question
            deadend falsified gotcha source
  memory.py retire  --dir .mnm --id mem_... [--global] --why "..." [--from p_...]   (a rule or decision the user withdrew)
  memory.py resolve --dir .mnm --id mem_... --by-exp exp06 --outcome "..."
  memory.py check   --dir .mnm --id mem_... --by reviewer --evidence council:c_...  |  --by lean-check --evidence aud_...
  memory.py reopen  --dir .mnm --id mem_... --evidence "what contradicts it"
  memory.py list    --dir .mnm [--kind ...] [--status open|resolved|all]
  memory.py search  --dir .mnm --query "kernel residual"
  memory.py packet  --dir .mnm --role builder|scout|reviewer|questioner|referee [--task "..."] [--files a.py,b.py] [--ledger experiments.tsv] [--since-exp exp02]
"""

import argparse
import hashlib
import json
import os
import re
import sys
from pathlib import Path
from typing import Dict, List, Optional, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import chain
import jsonl
from jsonl import now
from ledger import detect_git_sha

# What an entry rests on. Measured: discovery, error_slice, regime. Derived: proof.
# Not yet established (open until resolved): hypothesis, assumption, disagreement, question.
# A proof starts "claimed" and only counts as settled once checked (by the Reviewer or a checker
# receipt such as lean-check). Anything settled can be reopened by new evidence.
# From the user: decision (their answer to an intent question for this project: settled, never re-asked) and
# rule (a standing correction or preference: "always X", "never Y"). A rule added with --global applies to every
# project and lives next to the config (~/.mnm/rules.jsonl, or $MNM_RULES). Every council packet shows both.
# goal: what the user wants and why. state: where the work stands and the next step (the newest one counts).
# deadend: an approach that was tried and dropped (falsified is the same thing for a hypothesis).
# gotcha: a trap that costs time again if forgotten; name its files.
MEMORY_KINDS = (
    "goal", "state", "deadend", "gotcha",
    "discovery", "error_slice", "regime", "proof",
    "hypothesis", "assumption", "disagreement", "question", "falsified", "source",
    "decision", "rule",
)
USER_KINDS = ("decision", "rule")
DEAD_KINDS = ("falsified", "deadend")
COUNCIL_ROLES = ("scout", "reviewer", "questioner", "referee")
RESERVED = COUNCIL_ROLES + ("user", "watchdog", "council")  # authors the command line can't just claim
OPEN_KINDS = ("hypothesis", "assumption", "disagreement", "question")
VALID_ROLES = ("builder",) + COUNCIL_ROLES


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
    # Read-only imports: other tools can drop rules in rules.d/*.jsonl ({"id", "text"} per line) next to the config.
    here = str(Path(state_dir).resolve().parent)
    for f in sorted((global_rules_file().parent / "rules.d").glob("*.jsonl")):
        for r in jsonl.read(f):
            scoped = r.get("paths") or []  # optional: only for projects under one of these folders
            if scoped and not any(here == p.rstrip("/") or here.startswith(p.rstrip("/") + os.sep) for p in map(str, scoped)):
                continue
            if r.get("text") and r.get("status", "active") == "active":
                out.append({"id": str(r.get("id") or f"imp_{f.stem}"), "kind": "rule", "status": "active", "who": "user",
                            "text": str(r["text"])[:600], "imported_from": f.name})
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
            items[rid]["resolved_by"] = rec.get("by", "")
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
            items[rid]["check_proven"] = bool(rec.get("proven"))  # False on records from before checks needed proof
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


# ---------------------------------------------------------------- who said it

def norm(text) -> str:
    return re.sub(r"\s+", " ", str(text or "")).strip().lower()


def words(text) -> set:
    return {w for w in re.findall(r"\w{3,}", str(text or "").lower()) if w not in STOPWORDS}


STOPWORDS = {"the", "and", "for", "with", "that", "this", "from", "are", "was", "not", "but", "you", "can", "has", "have",
             "its", "use", "all", "when", "what", "how", "why", "into", "than", "then", "will", "should", "does"}


def user_sources(state_dir: Path) -> List[dict]:
    """What the user really said, oldest first per channel: prompts (recorded by the hook), panel messages, panel answers."""
    out = [{"id": r.get("id"), "text": r.get("text", "")} for r in jsonl.read(state_dir / "prompts.jsonl") if r.get("by") != "agent"]
    out += [{"id": r.get("id"), "text": r.get("text", "")} for r in jsonl.read(state_dir / "user_inbox.jsonl")]
    try:
        asked = json.loads((state_dir / "asks.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        asked = {}
    for a in asked.values():
        if a.get("status") == "answered" and a.get("kind") in ("confirm", "choice", "multi", "text"):
            ans = a.get("answer") or {}
            note = f" ({ans['note']})" if ans.get("note") and a["kind"] != "multi" else ""
            out.append({"id": a.get("id"), "text": f"{a.get('question', '')}: {ans.get('value', '')}{note}"})
    return [r for r in out if r["id"] and r["text"]]


def find_user_source(state_dir: Path, text: str, ref: str = "") -> Optional[dict]:
    """The user's message behind `text`: the one named by `ref`, or the newest that contains these words."""
    found = user_sources(state_dir)
    if ref:
        hit = next((r for r in found if r["id"] == ref), None)
        if not hit:
            raise LookupError(f"--from {ref}: MnM has no prompt, panel message or panel answer with that id")
        return hit
    t = norm(text)
    return next((r for r in reversed(found) if len(t) >= 12 and t in norm(r["text"])), None)


def closest_prompt(state_dir: Path, text: str) -> Optional[dict]:
    """The recent user message a summary most likely came from (mnm_start: the Builder words the goal itself)."""
    want = words(text)
    best = max(user_sources(state_dir)[-10:], key=lambda r: len(want & words(r["text"])), default=None)
    return best if best and len(want & words(best["text"])) >= min(2, len(want) or 1) else None


# ---------------------------------------------------------------- files an entry is about

def file_hash(path: Path) -> Optional[str]:
    try:
        if path.is_file() and path.stat().st_size <= 5_000_000:
            return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()[:12]
    except OSError:
        pass
    return None


def _file_hashes(project: Path, text: str, files: str = "") -> Dict[str, str]:
    """The files named with --files, plus project files the text mentions, with their content hash now."""
    named = [f.strip() for f in files.split(",") if f.strip()]
    seen = [f for f in re.findall(r"[\w./\\-]+\.\w{1,8}", text) if not f.endswith((".tsv", ".csv", ".jsonl", ".log"))]
    out: Dict[str, str] = {}
    for f in dict.fromkeys(named + seen):
        h = file_hash(project / f)
        if h or f in named:
            out[f.replace("\\", "/")] = h or ""
    return dict(list(out.items())[:12])


def changed_files(e: dict, project: Path) -> List[str]:
    files = e.get("files") if isinstance(e.get("files"), dict) else {}
    return [f for f, h in files.items() if h and file_hash(project / f) != h]


# ---------------------------------------------------------------- writing

def add_entry(state_dir: Path, kind: str, who: str, text: str, *, source: Optional[dict] = None, claims_who: str = "",
              files: str = "", tags: str = "", is_global: bool = False, git_sha: Optional[str] = None, **extra) -> dict:
    """Append one entry. Only MnM's own code may name a council role here; the command line goes through cmd_add."""
    ts, text = now(), text.strip()
    rid = f"mem_{hashlib.blake2b(f'{ts}|{kind}|{who}|{text}'.encode('utf-8'), digest_size=5).hexdigest()}"
    rec = {
        "op": "add",
        "id": rid,
        "timestamp_utc": ts,
        **({"session": os.environ["MNM_SESSION"]} if os.environ.get("MNM_SESSION") else {}),
        "kind": kind,
        "who": who,
        "exp_id": extra.pop("exp_id", "") or "",
        "git_sha": "" if is_global else (git_sha or detect_git_sha(state_dir.parent if state_dir.parent.is_dir() else None)),
        "status": "open" if kind in OPEN_KINDS else ("claimed" if kind == "proof" else "active"),
        "text": text,
    }
    if claims_who:
        rec["claims_who"] = claims_who
    if source:
        rec["source"] = source["id"]
        if norm(text) not in norm(source["text"]) or kind == "goal":
            rec["said"] = source["text"][:800]  # the user's own words, beside the Builder's wording
    if tags:
        rec["tags"] = [t.strip() for t in tags.split(",") if t.strip()]
    hashes = {} if is_global else _file_hashes(state_dir.parent, text, files)
    if hashes:
        rec["files"] = hashes
    rec.update({k: str(v).strip() for k, v in extra.items() if v})
    recs = [rec]
    if rec.get("contradicts"):
        if not any(e["id"] == rec["contradicts"] for e in load_entries(state_dir)):
            raise LookupError(f"--contradicts target '{rec['contradicts']}' not found")
        recs.append({"op": "reopen", "id": rec["contradicts"], "timestamp_utc": ts,
                     "evidence": f"contradicted by {rid}: {text}", "by_id": rid})
    chain.append(_target(state_dir, is_global), recs)
    if kind in DEAD_KINDS:  # every project's dead ends, searchable from the next one (research.py deadends)
        try:
            import research
            research.deadend_record(state_dir.resolve().parent.name, kind, text, str(extra.get("why", "")))
        except Exception:
            pass
    return rec


def append_op(state_dir: Path, rec: dict) -> None:
    if not any(e["id"] == rec["id"] for e in load_entries(state_dir)):
        raise LookupError(f"Memory entry '{rec['id']}' not found in {memory_file(state_dir)}")
    chain.append(memory_file(state_dir), [dict(rec, timestamp_utc=now())])


def check_proof(state_dir: Path, mid: str, by: str, evidence: str) -> str:
    """Who really checked entry `mid`, from MnM's own records. Raises ValueError when they don't show it."""
    job = re.search(r"\bc_[0-9a-f]{6,}\b", evidence)
    if re.search(r"\breviewer\b", by, re.I):
        try:
            rec = json.loads((state_dir / "council" / f"{job.group(0)}.json").read_text(encoding="utf-8")) if job else {}
        except (OSError, ValueError):
            rec = {}
        slot = (rec.get("roles") or {}).get("reviewer") or {}
        if slot.get("status") == "OK" and mid in ((slot.get("parsed") or {}).get("verified") or []):
            return f"reviewer ({slot.get('model', '?')})"
        raise ValueError(f"only a council's Reviewer can check {mid}: cite --evidence council:c_... of a job whose Reviewer "
                         "listed it under `verified`. Run mnm_council stage=gate to get one.")
    aud = re.search(r"\baud_[0-9a-f]{6,}\b", evidence)
    rec = next((r for r in jsonl.read(state_dir / "audits.jsonl") if aud and r.get("audit_id") == aud.group(0)), None)
    check = str((rec or {}).get("check") or "")
    if not rec or rec.get("verdict") != "PASS" or check == "council" or check.startswith(("unvalidated_", "tool_validation_")):
        raise ValueError("a check needs a PASS receipt from a checker: --evidence aud_... (see mnm_check), "
                         "or a council job with --by reviewer.")
    if check.replace("-", "_").lower() != by.strip().replace("-", "_").lower():
        raise ValueError(f"receipt {aud.group(0)} is from {check}, not {by}.")
    return f"{by}, receipt {aud.group(0)} (the Builder says it covers this)"


def check_entry(state_dir: Path, mid: str, by: str, evidence: str) -> str:
    who = check_proof(state_dir, mid, by, evidence)
    append_op(state_dir, {"op": "check", "id": mid, "by": who, "evidence": evidence.strip(), "proven": True})
    return who


# ---------------------------------------------------------------- commands

def cmd_add(args: argparse.Namespace) -> None:
    state_dir = Path(args.dir).resolve()
    if args.is_global and args.kind != "rule":
        raise LookupError("only --kind rule can be --global (a decision belongs to its project).")
    who = args.who.strip() or "builder"
    claims, source, note = "", None, None
    if who.lower() == "user" or args.source:
        source = find_user_source(state_dir, args.text, args.source)
        who, claims = ("user", "") if source else ("builder", "user")
        if not source:
            note = ("Saved as claimed by the Builder: MnM has no record of the user saying this. Quote their words, or pass "
                    "--from with the id of their prompt, panel message or mnm_ask answer.")
    elif any(r in words(who) for r in RESERVED):
        who, claims = "builder", who
        note = f"Saved as claimed by the Builder: only a council records as {claims}."
    rec = add_entry(state_dir, args.kind, who, args.text, source=source, claims_who=claims, files=args.files, tags=args.tags,
                    is_global=args.is_global, git_sha=args.git_sha, exp_id=args.exp_id, parent=args.parent, url=args.url,
                    reopen_if=args.reopen_if, contradicts=args.contradicts, why=args.why, next=args.next)
    out = {"id": rec["id"], "kind": args.kind, "status": rec["status"], "who": who}
    if note:
        out["note"] = note
    if args.is_global:
        out["global"] = str(global_rules_file())
    if args.contradicts:
        out["reopened"] = args.contradicts
    print(json.dumps(out))


def cmd_retire(args: argparse.Namespace) -> None:
    state_dir = Path(args.dir).resolve()
    target = _target(state_dir, args.is_global)
    e = next((e for e in load_entries(state_dir, target) if e["id"] == args.id), None)
    if not e or e.get("kind") not in USER_KINDS:
        raise LookupError(f"no rule or decision '{args.id}' in {target}")
    source = find_user_source(state_dir, args.why, args.source)
    if e.get("source") and not source:  # the user set it, so only the user takes it back
        raise LookupError(f"{args.id} is the user's own. Quote their words in --why, or pass --from with the id of the "
                          "prompt or answer where they withdrew it.")
    chain.append(target, [{"op": "retire", "id": args.id, "timestamp_utc": now(), "why": args.why.strip(),
                           "source": source["id"] if source else ""}])
    print(json.dumps({"id": args.id, "status": "retired"}))


def cmd_check(args: argparse.Namespace) -> None:
    by = check_entry(Path(args.dir).resolve(), args.id, args.by, args.evidence)
    print(json.dumps({"id": args.id, "status": "checked", "by": by}))


def cmd_reopen(args: argparse.Namespace) -> None:
    append_op(Path(args.dir).resolve(), {"op": "reopen", "id": args.id, "evidence": args.evidence.strip()})
    print(json.dumps({"id": args.id, "status": "reopened"}))


def cmd_resolve(args: argparse.Namespace) -> None:
    append_op(Path(args.dir).resolve(), {"op": "resolve", "id": args.id, "by_exp": args.by_exp or "",
                                         "outcome": args.outcome.strip(), "by": "builder"})
    print(json.dumps({"id": args.id, "status": "resolved", "by_exp": args.by_exp or ""}))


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
                e.get("id", ""),
                e.get("text", ""),
                e.get("why", ""),
                " ".join(e.get("files") or {}),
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


def cmd_answer(args: argparse.Namespace) -> None:
    """The Builder's answer to one question. The Socratic Questioner examines it next (council stage followup)."""
    state_dir = Path(args.dir).resolve()
    q = next((e for e in load_entries(state_dir) if e["id"] == args.id), None)
    if q and q.get("kind") != "question":
        raise LookupError(f"{args.id} is a {q.get('kind')}, not a question.")
    append_op(state_dir, {"op": "answer", "id": args.id, "text": args.text.strip(),
                          "evidence": (args.evidence or "").strip(), "by": "builder"})
    print(json.dumps({"id": args.id, "status": "answered",
                      "next": "Run mnm_council stage=followup: the Socratic Questioner examines the answer."}))


def cmd_packet(args: argparse.Namespace) -> None:
    import packet

    text = packet.build(Path(args.dir).resolve(), args.role, ledger=args.ledger, audit_log=args.audit_log,
                        since_exp=args.since_exp, tail=args.tail, files=args.files, task=args.task)
    if args.with_stats:
        text += f"\n\n[packet_chars={len(text)}, est_tokens~{max(1, len(text) // 4)}]"
    print(text)


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # Windows consoles default to cp1252 and mangle "±"
    p = argparse.ArgumentParser(description="MnM Collective Research Memory & Role Context Packet Builder")
    sub = p.add_subparsers(dest="cmd", required=True)

    pa = sub.add_parser("add", help="Record a measured fact, derivation, regime, hypothesis, assumption, disagreement, falsified idea, or source")
    pa.add_argument("--dir", default=".mnm")
    pa.add_argument("--kind", choices=MEMORY_KINDS, required=True)
    pa.add_argument("--who", default="builder", help="user, when these are the user's words (checked against what MnM recorded)")
    pa.add_argument("--from", dest="source", default="", help="Id of the user's prompt (p_), panel message (u_) or answer (a_)")
    pa.add_argument("--why", default="", help="The reason: for a goal, decision, dead end or gotcha")
    pa.add_argument("--files", default="", help="Files this is about; packets flag the entry once they change")
    pa.add_argument("--next", default="", help="With --kind state: the next step")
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
    pt.add_argument("--from", dest="source", default="", help="Id of the prompt or answer where the user withdrew it")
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
    pw.add_argument("--who", default="builder", help=argparse.SUPPRESS)  # ignored: this door is the Builder's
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
    pp.add_argument("--task", default="", help="What is being worked on: entries about it come first")
    pp.add_argument("--with-stats", action="store_true")
    pp.set_defaults(func=cmd_packet)

    args = p.parse_args()
    try:
        args.func(args)
    except (LookupError, ValueError) as e:
        print(f"ERROR: {e}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
