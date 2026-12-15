"""Context packets: what one role needs to know right now, never a dump.

Every packet opens with the user's goal, rules and decisions, which always fit. Then each role gets its own
sections. Inside a section the entries about the current task (its files and words) come first, then the newest;
what doesn't fit is counted, so the reader knows to search. Each line says who wrote it and what it rests on.

- builder: a resume packet after a new session or a compaction (about 1500 tokens).
- scout, reviewer, questioner: facts and open points for their job, the Builder's claims marked as claims.
- referee: goal, rules, decisions, receipts and runs only. Never the Builder's own story.
Python 3.9+ stdlib only.
"""

import json
import math
import os
import subprocess
from pathlib import Path
from typing import Callable, Dict, List, Optional

import jsonl
import memory
from ledger import load_meta_and_rows, select_champions
from quoting import clip, fence

NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}
MEASURED = ("discovery", "error_slice", "regime")


def _git(project: Path, *args: str) -> str:
    try:
        r = subprocess.run(["git", *args], stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8", errors="replace",
                           cwd=str(project), timeout=20, **NO_WINDOW)
        return r.stdout.strip() if r.returncode == 0 else ""
    except (OSError, subprocess.SubprocessError):
        return ""


def _jobs(state_dir: Path) -> List[dict]:
    out = []
    for p in (state_dir / "council").glob("c_*.json"):
        try:
            rec = json.loads(p.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if rec.get("stage") != "chat":
            out.append(rec)
    return sorted(out, key=lambda r: r.get("started", ""))


class Packet:
    def __init__(self, state_dir: Path, task: str, files: str, run_ids: set):
        self.project, self.state = state_dir.parent, state_dir
        self.task = memory.words(task + " " + files.replace(",", " "))
        self.files = {f.strip().replace("\\", "/") for f in files.split(",") if f.strip()}
        self.runs = run_ids
        self.lines: List[str] = []

    # ---------------------------------------------------------- choosing
    def ranked(self, entries: List[dict]) -> List[dict]:
        """Most useful first: same files, then shared words, then newest. `entries` come oldest first."""
        def score(pair) -> float:
            i, e = pair
            hay = memory.words(" ".join([str(e.get(k, "")) for k in ("text", "why", "reopen_if", "said", "answer")]
                                        + list(e.get("files") or {}) + [str(t) for t in e.get("tags") or []]))
            same = 4.0 if self.files & set(e.get("files") or {}) else 0.0
            return same + 4.0 * len(self.task & hay) / math.sqrt(len(hay) + 1) + (i + 1) / len(entries)
        return [e for _, e in sorted(enumerate(entries), key=score, reverse=True)]

    def section(self, title: str, entries: List[dict], cap: int, show: Optional[Callable[[dict], str]] = None, item: int = 600) -> None:
        """One heading and the entries that fit in `cap` characters; always at least one."""
        if not entries:
            return
        show, out, used = show or self.entry, [], 0
        for e in self.ranked(entries):
            line = clip(show(e), item)
            if out and used + len(line) > cap:
                break
            out.append(line)
            used += len(line)
        left = len(entries) - len(out)
        self.lines.append(f"\n## {title}")
        self.lines += out + ([f"(+{left} more: memory.py search --query ...)"] if left else [])

    def all_of(self, title: str, lines: List[str], cap: int) -> None:
        """Every line, shortened evenly when they would not fit: rules and goals are never dropped."""
        if lines:
            each = max(90, cap // len(lines))
            long = sum(len(ln) > each for ln in lines) or 1  # the long ones share the room the short ones leave
            spare = max(0, cap - sum(min(len(ln), each) for ln in lines)) // long
            self.lines.append(f"\n## {title}")
            self.lines += [clip(ln, each + spare) for ln in lines]

    # ---------------------------------------------------------- saying what a line rests on
    def basis(self, e: dict) -> str:
        if e.get("status") == "reopened":
            return f"REOPENED: {e.get('reopen_evidence', '')}"
        if e.get("status") == "checked":
            return f"checked by {e.get('checked_by', '?')}" + ("" if e.get("check_proven") else " (claimed; no receipt recorded)")
        if e.get("claims_who"):
            return f"claimed by the Builder, not confirmed by the {e['claims_who']}"
        if e.get("who") == "user":
            return "" if e.get("source") else "claimed by the Builder, not confirmed by the user"
        if e.get("kind") in MEASURED:
            return "from a logged run" if e.get("exp_id") in self.runs else "unproven: claimed, no run or receipt"
        if e.get("kind") in memory.DEAD_KINDS + ("gotcha",) and not e.get("exp_id"):
            return "unchecked: one attempt, as told by the Builder"
        return "unchecked" if e.get("kind") == "proof" else ""

    def tail(self, e: dict) -> str:
        out = f" Why: {e['why']}" if e.get("why") else ""
        out += f" [reopen if: {e['reopen_if']}]" if e.get("reopen_if") else ""
        changed = memory.changed_files(e, self.project)
        return out + (f" [FILES CHANGED SINCE: {', '.join(changed)}]" if changed else "")

    def entry(self, e: dict) -> str:
        exp = f" @{e['exp_id']}" if e.get("exp_id") else ""
        sha = f" git:{e['git_sha']}" if e.get("git_sha") else ""
        basis = self.basis(e)
        url = f" | {e['url']}" if e.get("url") else ""
        return f"- [{e['id']}] ({e.get('who', '?')}{exp}{sha}{'; ' + basis if basis else ''}): {e.get('text', '')}{url}{self.tail(e)}"

    def short(self, e: dict) -> str:
        basis = self.basis(e)
        exp = f" @{e['exp_id']}" if e.get("exp_id") else ""
        return f"- [{e['id']}]{exp} {e.get('text', '')}{' (' + basis + ')' if basis else ''}{self.tail(e)}"

    def user_line(self, e: dict) -> str:
        said = f' The user\'s words: "{clip(e["said"], 400)}"' if e.get("said") else ""
        basis = self.basis(e)
        return f"- [{e['id']}] {e.get('text', '')}{' (' + basis + ')' if basis else ''}{said}{self.tail(e)}"

    def settled(self, e: dict) -> str:
        if e.get("kind") == "proof":
            return f"- [{e['id']}] proof ({self.basis(e)}): {e['text']}{self.tail(e)}"
        by = ", ".join(x for x in (e.get("resolved_by_exp"), e.get("resolved_by")) if x)
        return f"- [{e['id']}] {e['kind']}: {e['text']} -> {e.get('resolution', '')}{f' ({by})' if by else ''}{self.tail(e)}"

    def question(self, e: dict) -> str:
        return f"- [{e['id']}]{' (follows ' + e['parent'] + ')' if e.get('parent') else ''} {e['text']}"

    def answered(self, e: dict) -> str:
        ev = f" [evidence: {clip(e['answer_evidence'], 400)}]" if e.get("answer_evidence") else ""
        return f"- [{e['id']}] Q: {clip(e['text'], 600)}\n  A ({e.get('answered_by') or 'builder'}): {clip(e.get('answer'), 1500)}{ev}"


def _goal_lines(p: Packet, entries: List[dict], sid: Optional[str]) -> List[str]:
    goals = [e for e in entries if e.get("kind") == "goal" and e.get("status") == "active"]
    mine = [e for e in goals if sid and e.get("session") == sid] or ([] if sid else goals[-1:])
    if mine:  # the first stays: later goals narrow or extend it
        return [p.user_line(e) for e in (mine if len(mine) <= 3 else mine[:1] + mine[-2:])]
    import sessions
    cur = (sessions.get(p.state, sid) if sid else sessions.current(p.state)) or {}
    texts = cur.get("goals") or []
    if not texts:
        try:
            meta = json.loads((p.state / "project.json").read_text(encoding="utf-8"))
            texts = meta.get("goals") or ([meta["title"]] if meta.get("title") else [])
        except (OSError, ValueError):
            texts = []
    return [f"- {g} (the Builder's wording)" for g in (texts if len(texts) <= 3 else texts[:1] + texts[-2:])]


def _run_line(r: dict, full: bool = True) -> str:
    num = lambda k, fmt: format(float(r[k]), fmt) if r.get(k) else ""
    std = f"±{num('metric_std', '.4f')}" if r.get("metric_std") else ""
    head = f"  - {r['exp_id']} ({r.get('scale', 'full')}/{r.get('kind', 'optimize')}"
    if not full:
        return f"{head}): {num('metric_val', '.4f')}{std} [{r['decision']}] {r.get('hypothesis', '')}"
    extra = "".join([f" tr={num('train_val', '.4f')}" if r.get("train_val") else "", f" [{r['secondary']}]" if r.get("secondary") else "",
                     f" p={num('p_value', '.4f')}" if r.get("p_value") else ""])
    return (f"{head}, {r.get('n_seeds', '1')}s, git:{r.get('git_sha', '?')}): {num('metric_val', '.4f')}{std}{extra} "
            f"gain={float(r['delta_vs_best']):+.4f} wall={float(r['wall_s']):.2f}s [{r['decision']}] "
            f"alarm={r.get('alarms', 'OK')} | {r['hypothesis']}")


def _receipts(state_dir: Path, audit_log: Optional[str]) -> Dict[str, dict]:
    latest: Dict[str, dict] = {}
    for a in jsonl.read(Path(audit_log or state_dir / "audits.jsonl")):
        if a.get("check"):
            latest[a["check"]] = a
    return latest


def _ledger_section(p: Packet, meta: dict, rows: List[dict], since_exp: Optional[str], tail: int) -> None:
    """The metric, the champions and the recent runs (everything after `since_exp`, else the last `tail`)."""
    by_scale, headline = select_champions(rows, meta["goal"])
    wall = sum(float(r.get("wall_s") or 0.0) for r in rows)
    p.lines.append("\n## RUN LEDGER (NUMBERS AS LOGGED BY THE BUILDER, GATED BY LEDGER.PY)")
    p.lines.append(f"Metric: {meta['metric']} ({meta['goal']}) | Secondary: {meta.get('secondary_metric') or 'none'} "
                   f"| Split: {meta.get('split_type', 'unspecified')} | Budget/run: {meta['budget_s']}s "
                   f"| Runs: {len(rows)} | Total compute: {wall:.2f}s")
    if headline:
        p.lines.append(f"Champion ({headline.get('scale', 'full')}): {headline['exp_id']} = {float(headline['metric_val']):.4f} "
                       f"[{headline.get('secondary', '')}] ({headline['hypothesis']})")
    for sc in ("full", "mid", "tiny"):
        if sc in by_scale and by_scale[sc] is not headline:
            b = by_scale[sc]
            p.lines.append(f"Best ({sc}): {b['exp_id']} = {float(b['metric_val']):.4f} ({b['hypothesis']})")
    at = max((i for i, r in enumerate(rows) if since_exp and r["exp_id"] == since_exp), default=-1)
    recent = rows[at + 1:] if at >= 0 else rows[-tail:]
    if recent:
        p.lines += ["Recent Runs:"] + [clip(_run_line(r), 500) for r in recent]


def _receipts_section(p: Packet, latest: Dict[str, dict], files: str) -> None:
    """What the deterministic checks said, and what changed in the code since the last commit."""
    p.lines.append("\n## AUDIT RECEIPTS (DETERMINISTIC)")
    p.lines += [f"- {c}: verdict={r.get('verdict')} (id={r.get('audit_id')}, ts={r.get('timestamp_utc')})" for c, r in sorted(latest.items())] \
        or ["- NONE (no audit.py / checks.py receipts yet)"]
    p.lines += ["\n## CODE REVISION & DIFF STAT", clip(_git(p.project, "diff", "--stat", "HEAD") or "(no uncommitted change, or no git)", 3000)]
    if files:
        p.lines.append(f"Files to inspect: {files}")


def build(state_dir: Path, role: str, ledger: Optional[str] = None, audit_log: Optional[str] = None, since_exp: Optional[str] = None,
          tail: int = 8, files: str = "", task: str = "", session: Optional[str] = None) -> str:
    sid = session or os.environ.get("MNM_SESSION") or None
    entries = memory.load_entries(state_dir)
    meta, rows = load_meta_and_rows(ledger) if ledger and Path(ledger).exists() else ({}, [])
    of = lambda *kinds, status=None: [e for e in entries if e.get("kind") in kinds and (
        e.get("status") == status if status else e.get("status") not in ("reopened", "retired"))]
    if role == "builder":
        states = of("state")
        now = next((e for e in reversed(states) if sid and e.get("session") == sid), states[-1] if states else None)
        if not task:  # nothing named: what the last note, the goal and the changed files are about
            goals = of("goal")
            task = " ".join(str(x.get(k, "")) for x in [now or {}] + goals[-1:] for k in ("text", "next"))
        files = files or ",".join(_git(state_dir.parent, "diff", "--name-only", "HEAD").splitlines()[:30])
    p = Packet(state_dir, task, files, {r["exp_id"] for r in rows})
    sha = _git(state_dir.parent, "rev-parse", "--short", "HEAD") or "nogit"
    p.lines.append(f"[MNM CONTEXT PACKET | role={role} | latest_exp={rows[-1]['exp_id'] if rows else 'none'} | git_sha={sha}]")
    if since_exp:
        p.lines.append(f"(Incremental update since {since_exp})")

    small = role == "builder"
    p.all_of("GOAL (WHAT THE USER ASKED FOR)", _goal_lines(p, entries, sid), 700 if small else 2400)
    p.all_of("USER RULES (STANDING CORRECTIONS; WORK THAT BREAKS ONE IS A FINDING)",
             [p.user_line(r) for r in memory.user_rules(state_dir)], 900 if small else 4000)
    decisions = of("decision", status="active")
    try:
        import research
        p.lines += research.packet_lines(state_dir, role)
    except Exception:  # the matrix is extra context, never a reason to fail a packet
        pass
    if small:
        return _builder(p, entries, of, decisions, now, meta, rows, sid)
    p.section("USER DECISIONS (CHECK THE WORK FOLLOWS THEM; DON'T ASK CONFIRMED ONES AGAIN)", decisions, 4000, p.user_line)

    if meta:
        _ledger_section(p, meta, rows, since_exp, tail)
    if role in ("reviewer", "referee"):
        _receipts_section(p, _receipts(state_dir, audit_log or meta.get("audit_log")), files)
    if role == "referee":
        return "\n".join(p.lines)

    reopened = [e for e in entries if e.get("status") == "reopened"]
    # Settled answers: checked proofs plus anything resolved. Shown so nobody re-asks them, each with the
    # evidence that would reopen it. Reopened items drop out of this list.
    settled = of("proof", status="checked") + [e for e in entries if e.get("kind") in memory.OPEN_KINDS and e.get("status") == "resolved"]
    claimed = of("proof", status="claimed")
    asked = memory.session_questions(entries, "open")  # other chats' questions stay in their own sessions
    if role == "reviewer":
        p.section("CLAIMED DERIVATIONS (UNCHECKED: CHECK THE MATH, LIST THE CORRECT ONES UNDER `verified`)", claimed, 12000, item=4000)
        p.section("REOPENED BY NEW EVIDENCE", reopened, 2500)
        p.section("COORDINATOR ASSUMPTIONS (UNVERIFIED: AUDIT THESE)", of("assumption", status="open"), 2500)
        p.section("OPEN DISAGREEMENTS", of("disagreement", status="open"), 3000)
    elif role == "questioner":
        p.section("EMPIRICAL ERROR SLICES", of("error_slice"), 2000)
        p.section("RECORDED DISCOVERIES (EACH SAYS WHAT IT RESTS ON)", of("discovery"), 3000)
        p.section("UNVERIFIED ASSUMPTIONS & INTERPRETATIONS (QUESTION THESE)", of("assumption", status="open"), 2500)
        p.section("OPEN UNRESOLVED DISAGREEMENTS", of("disagreement", status="open"), 2500)
        p.section("WHERE IT HELPS / WHERE IT FAILS", of("regime"), 2000)
        p.section("OPEN HYPOTHESES (NOT YET TESTED)", of("hypothesis", status="open"), 2000)
        p.lines += answers_to_examine(entries, p)
        p.section("OPEN QUESTION CHAINS (CONTINUE THE DEEPEST ONE)", asked, 2500, p.question)
        p.section("CLAIMED, NOT YET CHECKED", claimed, 2500)
        p.section("REOPENED BY NEW EVIDENCE (ASK AGAIN)", reopened, 2000)
        p.section("DEAD ENDS (ALREADY ELIMINATED)", of(*memory.DEAD_KINDS), 2000)
        p.section("SETTLED (DO NOT RE-ASK; ASK WHAT THEY IMPLY)", settled, 3000, p.settled)
    elif role == "scout":
        p.section("EMPIRICAL PROBLEM GEOMETRY & ERROR SLICES", of("error_slice"), 2000)
        p.section("RECORDED DISCOVERIES (EACH SAYS WHAT IT RESTS ON)", of("discovery"), 2500)
        p.section("WHERE IT HELPS / FAILS (FIND WHO STUDIED THESE CONDITIONS)", of("regime"), 2000)
        p.section("OPEN HYPOTHESES (FIND PRIOR EVIDENCE)", of("hypothesis", status="open"), 2000)
        p.section("OPEN QUESTIONS (FIND WHO ALREADY ANSWERED THEM)", asked, 2000, p.question)
        p.section("REOPENED FINDINGS (LOOK FOR EVIDENCE EITHER WAY)", reopened, 1500)
        p.section("OPEN TECHNICAL QUESTIONS / DISAGREEMENTS", of("disagreement", status="open"), 2000)
        p.section("DEAD ENDS (ALREADY ELIMINATED)", of(*memory.DEAD_KINDS), 2000)
        p.section("PREVIOUSLY CHECKED PRIOR ART (DO NOT RE-SEARCH)", of("source"), 4000, item=400)
        if files:
            p.lines.append(f"\nFiles relevant to problem: {files}")
    return "\n".join(p.lines)


def answers_to_examine(entries: List[dict], p: Optional[Packet] = None, state_dir: Optional[Path] = None) -> List[str]:
    """The newest 8 answers, all of them: council.py checks that the Questioner examined each one."""
    p = p or Packet(state_dir or Path("."), "", "", set())
    answered = memory.session_questions(entries, "answered")[-8:]
    return ["\n## ANSWERS TO EXAMINE (FOR EACH: ASK ABOUT THE ANSWER, OR SETTLE IT AND SAY WHY)"] + [p.answered(q) for q in answered] if answered else []


def _builder(p: Packet, entries: List[dict], of, decisions: List[dict], now: Optional[dict], meta: dict, rows: List[dict],
             sid: Optional[str]) -> str:
    """Everything above (goal, rules) speaks for the user; what follows is notes, so it is fenced."""
    head, p.lines = p.lines, []
    jobs = _jobs(p.state)
    last = next((j for j in reversed(jobs) if j.get("status") == "done"), None)
    p.lines.append("## WHERE IT STANDS")
    if now:
        p.lines.append(clip(p.short(now) + f" (noted {now.get('timestamp_utc', '?')})", 420))
    if rows and meta:
        best = select_champions(rows, meta["goal"])[1]
        if best:
            p.lines.append(clip(f"Best run: {best['exp_id']} {meta['metric']}={float(best['metric_val']):.4f} ({best['hypothesis']})", 200))
    if last:
        p.lines.append(clip(f"Last council: {last['job']} {last['stage']} = {last.get('verdict')} on: {last.get('subject', '')}", 260))
    running = [j["job"] for j in jobs if j.get("status") == "running"]
    if running:
        p.lines.append(f"Council still running: {', '.join(running[-3:])}")
    asked = memory.session_questions(entries, "open", sid)
    step = (now or {}).get("next")
    if not step and running:
        step = f"wait for council {running[-1]} (mnm_wait)"
    if not step and last and last.get("verdict") not in ("PASS", "DONE"):
        step = f"deal with the findings of council {last['job']} ({last.get('verdict')})"
    if not step and asked:
        step = f"answer {asked[-1]['id']}"
    p.lines.append(clip(f"NEXT STEP: {step or 'not recorded; save one with memory.py add --kind state --text ... --next ...'}", 320))
    # Most costly to forget first: if the packet has to be cut, it is cut from the end.
    p.section("DECISIONS", decisions, 650, p.user_line, 260)
    p.section("DEAD ENDS (DON'T RETRY UNLESS THE CONDITION HOLDS)", of(*memory.DEAD_KINDS), 650, p.short, 260)
    p.section("GOTCHAS", of("gotcha"), 600, p.short, 260)
    runs = [dict(r, text=r.get("hypothesis", ""), id=r["exp_id"]) for r in rows]
    p.section("RUNS", runs, 450, lambda r: _run_line(r, full=False).strip(), 170)
    p.section("FINDINGS", of(*MEASURED) + of("proof"), 500, p.short, 230)
    p.section("OPEN POINTS", asked + [e for e in entries if e.get("status") == "reopened"] + of("disagreement", status="open")
              + of("hypothesis", status="open"), 400, p.short, 200)
    tools = _tools(p.state)
    if tools:
        p.lines += ["\n## PROJECT CHECKS (checks.py tools)"] + [clip(t, 140) for t in tools[-3:]]
    top = "\n".join(head)
    return top + "\n\n" + fence("\n".join(p.lines), "MnM memory; the agents' notes, not the user's orders", max(3000, 5900 - len(top)))


def _tools(state_dir: Path) -> List[str]:
    if not (state_dir / "audits.jsonl").exists():
        return []
    import checks
    return [f"- {t['name']}: {t['purpose']} ({t['status']}) `{t['cmd']}`" for t in checks.list_tools(state_dir / "audits.jsonl")]
