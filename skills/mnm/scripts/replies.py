"""What each council role must send back, and the checks its reply has to pass.

The contracts are the text a role is given; the validators below them check the reply against it and return what is
wrong in words the role can act on. council.py runs the models, sends a bad reply back once, and records the rest.
Python 3.9+ stdlib only.
"""

import json
import re
from pathlib import Path
from typing import Dict, List, Optional

import jsonl
import memory
from quoting import fence

# ---------------------------------------------------------------- contracts

CONTRACTS = {
    "reviewer": """End your reply with one fenced ```json block:
{"verdict": "KILL" | "FIX_FIRST" | "PASS" | "INCONCLUSIVE",
 "missing": "INCONCLUSIVE only: the evidence you would need to decide",
 "findings": [{"issue": "...", "evidence": "path/file.py:123 | aud_xxxx | mem_xxxx | derivation: <the steps>",
               "severity": "critical" | "major" | "minor", "falsification_test": "..."}],
 (evidence may also be "ran: <read-only command> -> <the output that matters>")
 "verified": ["mem_... ids of derivations you checked and found correct"],
 "chat": ["1 to 3 short messages for the user, exact numbers and references"]}
Every finding needs evidence that exists: a real file:line in this project, a receipt id from the
packet, a memory id, or a written derivation. No evidence, no finding. PASS with no findings is fine. When the evidence to decide is missing, say
INCONCLUSIVE: never guess a PASS or a KILL.""",
    "questioner": """End your reply with one fenced ```json block:
{"examined": [{"id": "mem_... of an answer under ANSWERS TO EXAMINE", "action": "follow_up" | "settled",
               "why": "what the answer established, or what it left open"}],
 "questions": [{"q": "a question ending with ?", "targets": "the claim, exp_id, theorem or plan section",
                "level": "approach" | "cost" | "feasibility" | "detail",
                "parent": "mem_... id of the question this continues, or null"}],
 "disagreements": ["contradictions between claims and evidence, as statements"],
 "chat": ["1 to 3 of the questions, verbatim"]}
Questions only: never suggest a method, fix or next step. Examine every answer you were given: either ask
about the answer itself (a question whose parent is that id: the assumption it rests on, what it implies,
the test that would tell) or settle it when more questions would not change the next decision. Then go
deep where the answers exposed the most. 1 to 4 questions, ranked by how much the answer could change.
Outside a followup, at least one zooms out (level approach, cost or feasibility): why this approach and not
the obvious other one; where the time or compute goes and what the floor is (a step took 129 s: what
dominates it, could it be 10x less?); whether the target is possible at all (what bound or proof says so).""",
    "referee": """End your reply with one fenced ```json block:
{"verdict": "ACCEPT" | "MAJOR_REVISION" | "REJECT" | "INCONCLUSIVE",
 "missing": "INCONCLUSIVE only: the evidence you would need to decide",
 "shown": "one plain sentence: what the evidence actually shows, no adjectives",
 "checked": [{"kind": "goal_swap", "status": "ok" | "problem" | "n/a", "how": "what you looked at"}, ...one per checklist item],
 "weaknesses": [{"kind": "a checklist item", "issue": "...", "severity": "fatal" | "major" | "minor",
                 "evidence": "path/file.py:123 | aud_xxxx | mem_xxxx | derivation: <steps> | ran: <command> -> <output> | quote: \"exact words from the claim, goal or a file under review\"",
                 "needed": "what would settle it"}],
 "would_change_mind": "the evidence that would flip your verdict",
 "chat": ["1 to 3 short messages for the user, blunt, with exact numbers"]}
`checked` covers all ten checklist items. Every "problem" has a weakness of that kind with evidence that
exists. REJECT needs a fatal weakness, MAJOR_REVISION a major or fatal one; ACCEPT has neither.
INCONCLUSIVE is for evidence that is missing, not for a flaw you found.""",
    "scout": """End your reply with one fenced ```json block:
{"findings": [{"title": "...", "url": "https://...", "mechanism": "why it works / what it states",
               "status": "EXISTS" | "PARTIAL" | "UNEXPLORED", "limits": "where it breaks here"}],
 "best_known": "the current best known result or tool for this problem, with its source",
 "chat": ["1 to 3 short messages"]}
Only cite sources you actually found and read. No URL, no finding.""",
}

CHART_NOTE = """Optional: when numbers compare better as a picture, add
 "chart": {"title": "...", "type": "bar" | "line", "unit": "ms | % | ...",
           "points": [{"label": "...", "value": 1.23, "evidence": "file:line | aud_/mem_ id | ran: <cmd> -> <out> | https://..."}]}
2 to 12 points, one unit, every value traced to its evidence. The panel draws it."""

DEBATE_CONTRACT = """# Debate round
The other roles answered the same subject; their replies are below, after yours. Answer only points that
change the verdict. Don't repeat round 1. Restating another role's point is fine when you add evidence or a
number; otherwise agree with it in one response. Agreeing is fine when it is earned; do not invent disputes.
If nothing you could say changes the verdict, return {"responses": [], "chat": []} and stay silent.
End your reply with one fenced ```json block:
{"responses": [{"to": "%(others)s", "about": "the point you answer, quoted briefly",
                "stance": "agree" | "dispute" | "refine", "point": "your answer",
                "evidence": "file:line | aud_/mem_ id | https://source | derivation: <steps>"}],
 %(verdict)s"chat": ["1 to 3 short messages for the user: where you agree, where you don't, and why"]}
A dispute or refine needs evidence that exists. Each chat message is one or two sentences.%(extra)s"""
CHAT_CONTRACT = """# The user wrote to you in the MnM chat panel (their message is above)

# Recent conversation (oldest first)
%(history)s

Answer the user directly, as the %(Role)s, from what you can read and check. Cite file:line, memory or
receipt ids, or URLs for any factual claim; say plainly what you don't know.%(extra)s
End your reply with one fenced ```json block:
{"chat": ["1 to 3 short messages to the user"]}"""

ANSWERS_NOTE = """

# The Socratic Questioner's questions
Answer the ones you can settle with evidence, so the team discusses instead of collecting questions: add
"answers": [{"q": <question number>, "answer": "...", "evidence": "https://source | file:line | aud_/mem_ id |
ran: <command> -> <output> | derivation: <steps>"}] to the json block. Skip any you can't settle; the Builder
answers the rest."""

DEBATE_VERDICT = '"verdict": "KILL" | "FIX_FIRST" | "PASS" | "INCONCLUSIVE" (after reading the others; may be unchanged),\n '
REFEREE_DEBATE_VERDICT = '"verdict": "ACCEPT" | "MAJOR_REVISION" | "REJECT" | "INCONCLUSIVE" (after reading the others; may be unchanged),\n '
STANCES = ("agree", "dispute", "refine")

GARBAGE = ("goal_swap", "weak_baseline", "unfair_comparison", "cherry_picking", "success_theater",
           "noise", "clear_error", "not_useful", "overclaim", "slop")
REVIEWER_VERDICTS = ("KILL", "FIX_FIRST", "PASS", "INCONCLUSIVE")
REFEREE_VERDICTS = ("ACCEPT", "MAJOR_REVISION", "REJECT", "INCONCLUSIVE")
AS_VERDICT = {"ACCEPT": "PASS", "MAJOR_REVISION": "FIX_FIRST", "REJECT": "KILL", "INCONCLUSIVE": "INCONCLUSIVE"}
# The worst stands. INCONCLUSIVE: a reviewer lacked evidence. INCOMPLETE: a reviewer gave no valid reply.
SEVERITY_ORDER = {"PASS": 0, "DONE": 0, "INCONCLUSIVE": 1, "INCOMPLETE": 2, "FIX_FIRST": 3, "KILL": 4}

LEVELS = ("approach", "cost", "feasibility", "detail")
SUGGESTION_RE = re.compile(r"^\s*(try|use|switch|add|replace|consider|you should|we should|i suggest|i recommend|recommend|instead)\b", re.I)
NO_JSON = "No parsable ```json block at the end of the reply."


def chat_contract(state_dir: Path, rec: dict, role: str) -> str:
    hist = []
    try:
        lines = (state_dir / "messages.jsonl").read_text(encoding="utf-8").splitlines()[-24:]
        for ln in lines:
            m = json.loads(ln)
            if m.get("id") != rec.get("reply_to"):
                hist.append(f"{m.get('who')}: {str(m.get('text', ''))[:600]}")
    except (OSError, ValueError):
        pass
    extra = (" As the Socratic Questioner, answer what they asked, then ask the one question that matters most."
             if role == "questioner" else "")
    return CHAT_CONTRACT % {"history": fence("\n".join(hist[-20:]) or "(none)", "the panel's chat log"),
                            "Role": role.capitalize(), "extra": extra}


# ---------------------------------------------------------------- what a reply is checked against

def _goals(state_dir: Path, rec: Optional[dict] = None) -> str:
    if rec and rec.get("goals"):  # the session's own goal, fixed when the council started
        return "\n".join(f"{i}. {g}" for i, g in enumerate(rec["goals"], 1))
    try:
        meta = json.loads((state_dir / "project.json").read_text(encoding="utf-8"))
    except Exception:
        return "(no goal recorded)"
    goals = meta.get("goals") or ([meta["title"]] if meta.get("title") else [])
    return "\n".join(f"{i}. {g}" for i, g in enumerate(goals, 1)) or "(no goal recorded)"


def _answered_ids(state_dir: Path) -> List[str]:
    """Questions the Builder answered that nobody has examined yet (newest 8, as in the packet)."""
    try:
        return [e["id"] for e in memory.session_questions(memory.load_entries(state_dir), "answered")][-8:]
    except Exception:
        return []


MAX_CHAIN = 3  # a question, its follow-up, and one more: then the Questioner settles it


def _chain_depth(state_dir: Path):
    """id -> how many questions deep its chain is (a root question is 1)."""
    try:
        parent = {e["id"]: e.get("parent") for e in memory.load_entries(state_dir) if e.get("kind") == "question"}
    except Exception:
        parent = {}

    def depth(mid: str) -> int:
        n, seen = 0, set()
        while mid and mid in parent and mid not in seen:
            seen.add(mid)
            n += 1
            mid = parent[mid]
        return n
    return depth


def _asked(rec: dict) -> List[str]:
    """The Socratic Questioner's round-1 questions, in order (the debate numbers them from 1)."""
    q = (rec.get("roles") or {}).get("questioner") or {}
    if q.get("status") != "OK":
        return []
    return [str(x.get("q", "")) if isinstance(x, dict) else str(x) for x in (q.get("parsed") or {}).get("questions") or []]


# ---------------------------------------------------------------- evidence

def parse_contract(text: str) -> Optional[dict]:
    blocks = re.findall(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    for b in reversed(blocks):
        try:
            return json.loads(b)
        except Exception:
            continue
    # No fence around it: the last whole JSON object still is the reply. Sending it back would cost a second full answer.
    dec, last, i = json.JSONDecoder(), None, text.find("{")
    while i != -1:
        try:
            obj, i = dec.raw_decode(text, i)
            last = obj if isinstance(obj, dict) and obj else last
        except ValueError:
            i += 1
        i = text.find("{", i)
    return last


def _evidence_ok(ev: str, project: Path, state_dir: Path) -> bool:
    ev = (ev or "").strip()
    if not ev:
        return False
    if ev.lower().startswith("derivation:"):
        return len(ev) > 40
    known = ""
    for f in ("audits.jsonl", "memory.jsonl"):
        p = state_dir / f
        if p.exists():
            known += p.read_text(encoding="utf-8", errors="replace")
    for ref in re.findall(r"\b(?:aud|mem)_[0-9a-f]{6,}\b", ev):
        if ref in known:
            return True
    for path, line in re.findall(r"([\w./\\-]+\.\w+):(\d+)", ev):
        p = (project / path)
        if p.is_file():
            try:
                n = sum(1 for _ in p.open(encoding="utf-8", errors="replace"))
            except OSError:
                continue
            if 1 <= int(line) <= n:
                return True
    return False


def _norm(t: str) -> str:
    return re.sub(r"\s+", " ", t or "").strip().lower()


def _ran_ok(ev: str) -> bool:
    m = re.match(r"\s*ran:\s*(.+?)\s*(?:->|=>|\u2192)\s*(.+)$", ev or "", re.S | re.I)
    return bool(m and len(m.group(1).strip()) >= 3 and len(m.group(2).strip()) >= 3)


def _ran_status(ev: str, state_dir: Path) -> str:
    """'' unless `ev` says a command was run. MnM can't see inside a reviewer's session, so only a receipt of the
    same command with the same output proves it; anything else stands as the reviewer's word."""
    if not _ran_ok(ev):
        return ""
    cmd, out = (_norm(x) for x in re.match(r"\s*ran:\s*(.+?)\s*(?:->|=>|\u2192)\s*(.+)$", ev, re.S | re.I).groups())
    for r in jsonl.read(state_dir / "audits.jsonl"):
        res = r.get("result") or {}
        if cmd and cmd.strip("`") == _norm(res.get("cmd")) and out.strip("`") in _norm(json.dumps(res, ensure_ascii=False)):
            return f"matches receipt {r.get('audit_id')}"
    return "unproven: the role says it ran this, MnM has no receipt of it"


def mark_evidence(data: Optional[dict], state_dir: Path) -> None:
    """Write next to every `ran:` evidence whether MnM can show it."""
    data = data if isinstance(data, dict) else {}
    chart = data.get("chart") if isinstance(data.get("chart"), dict) else {}
    for items in (data.get("findings"), data.get("weaknesses"), data.get("answers"), data.get("responses"), chart.get("points")):
        for x in items if isinstance(items, list) else []:
            status = _ran_status(str(x.get("evidence", "")), state_dir) if isinstance(x, dict) else ""
            if status:
                x["evidence_status"] = status


def _ev(x: dict) -> str:
    """Evidence as memory keeps it, with its status when it is only the role's word."""
    return str(x.get("evidence", "")) + (f" [{x['evidence_status']}]" if x.get("evidence_status") else "")


def _missing_errs(data: dict) -> List[str]:
    if data.get("verdict") == "INCONCLUSIVE" and len(str(data.get("missing", "")).strip()) < 10:
        return ["INCONCLUSIVE needs `missing`: the evidence you would need to decide, and where it could come from."]
    return []


def _quote_ok(ev: str, rec: Optional[dict], state_dir: Path) -> bool:
    m = re.match(r"\s*quote:\s*[\"'\u201c]?(.+?)[\"'\u201d]?\s*$", ev or "", re.S | re.I)
    if not m or len(m.group(1).strip()) < 8:
        return False
    q = _norm(m.group(1))
    if q in _norm((rec or {}).get("subject", "")) + " " + _norm(_goals(state_dir, rec)):
        return True
    for f in (rec or {}).get("files") or []:  # the files under review: a reviewer may quote the evidence itself
        try:
            if q in _norm((state_dir.parent / f).read_text(encoding="utf-8", errors="replace")[:2_000_000]):
                return True
        except OSError:
            continue
    return False


# ---------------------------------------------------------------- one validator per part or role

def _validate_referee(data: dict, project: Path, state_dir: Path, rec: Optional[dict] = None) -> List[str]:
    errs = []
    verdict = data.get("verdict")
    if verdict not in REFEREE_VERDICTS:
        errs.append("`verdict` must be ACCEPT, MAJOR_REVISION, REJECT or INCONCLUSIVE.")
    errs += _missing_errs(data)
    if len(str(data.get("shown", "")).strip()) < 15:
        errs.append("`shown` must say in one plain sentence what the evidence actually shows.")
    checked = {str(c.get("kind")): c for c in (data.get("checked") or []) if isinstance(c, dict)}
    missing = [k for k in GARBAGE if k not in checked]
    if missing:
        errs.append("`checked` skips " + ", ".join(missing) + ": look at every checklist item and say what you looked at.")
    for k, c in checked.items():
        need = 10 if c.get("status") == "problem" else 3  # a passed check needs only a short note
        if k in GARBAGE and (c.get("status") not in ("ok", "problem", "n/a") or len(str(c.get("how", "")).strip()) < need):
            errs.append(f"checked {k}: status must be ok, problem or n/a, and `how` must say what you looked at.")
    weak = [w for w in (data.get("weaknesses") or []) if isinstance(w, dict)]
    kinds = {str(w.get("kind")) for w in weak}
    for k, c in checked.items():
        if c.get("status") == "problem" and k not in kinds:
            errs.append(f"checked {k} is a problem but no weakness of that kind says what and where.")
    for i, w in enumerate(weak):
        ev = str(w.get("evidence", ""))
        if w.get("kind") not in GARBAGE:
            errs.append(f"weakness {i + 1}: kind must be one of {', '.join(GARBAGE)}.")
        if w.get("severity") not in ("fatal", "major", "minor"):
            errs.append(f"weakness {i + 1}: severity must be fatal, major or minor.")
        if not (_evidence_ok(ev, project, state_dir) or _quote_ok(ev, rec, state_dir) or _ran_ok(ev)):
            errs.append(f"weakness {i + 1} ('{str(w.get('issue', ''))[:60]}') has no checkable evidence: cite an existing "
                        "file:line, a receipt or memory id, 'derivation: <steps>', 'ran: <command> -> <output>', or quote: \"exact words from the claim, goal or a file under review\".")
    sev = {w.get("severity") for w in weak}
    if verdict == "REJECT" and "fatal" not in sev:
        errs.append("REJECT needs a fatal weakness with evidence.")
    if verdict == "MAJOR_REVISION" and not sev & {"fatal", "major"}:
        errs.append("MAJOR_REVISION needs a major or fatal weakness with evidence.")
    if verdict == "ACCEPT" and sev & {"fatal", "major"}:
        errs.append("ACCEPT with a fatal or major weakness is a contradiction: change the verdict or the severity.")
    if verdict == "INCONCLUSIVE" and "fatal" in sev:
        errs.append("INCONCLUSIVE with a fatal weakness is a contradiction: a fatal flaw you can show is a REJECT.")
    if verdict in ("REJECT", "MAJOR_REVISION") and len(str(data.get("would_change_mind", "")).strip()) < 10:
        errs.append("`would_change_mind` must name the evidence that would flip the verdict.")
    return errs


CHAT_MAX = 600  # characters of prose per chat message; numbers, references and links don't count


def _prose_len(text: str) -> int:
    """Length without the substance: links, `code`, file:line refs, ids and numbers are free."""
    t = re.sub(r"https?://\S+|`[^`]*`|[\w./\-]+\.\w+:\d+|\b(?:aud|mem|exp|c)_\w+|[-+]?\d[\d.,:%x×eE^/±-]*", "", text)
    return len(re.sub(r"\s+", " ", t).strip())


def _chat_errs(role: str, chat, allow_empty: bool = False) -> List[str]:
    if allow_empty and chat == []:
        return []
    if not isinstance(chat, list) or not chat or not all(isinstance(c, str) and c.strip() for c in chat):
        return ["`chat` must be a list of 1 to 3 non-empty strings."]
    errs = []
    if len(chat) > 3:
        errs.append("`chat` has more than 3 messages.")
    for i, c in enumerate(chat[:3]):
        if _prose_len(c) > CHAT_MAX:
            errs.append(f"chat message {i + 1} has {_prose_len(c)} characters of prose; keep it under {CHAT_MAX} (numbers, links and references don't count). Details belong in the JSON fields.")
        if role == "questioner" and not c.strip().endswith("?"):
            errs.append(f"chat message {i + 1} is not a question: '{c[:60]}'. The Socratic Questioner only asks.")
    return errs


def _not_objects(items, what: str) -> List[str]:
    """A list with plain strings in it goes back to the role with a reason; reading it used to end the whole review."""
    if items is None or isinstance(items, list) and all(isinstance(x, dict) for x in items):
        return []
    return [f"`{what}` must be a list of JSON objects with the fields of the contract."]


def _validate_chart(chart, project: Path, state_dir: Path, rec: Optional[dict]) -> List[str]:
    if chart is None:
        return []
    if not isinstance(chart, dict) or chart.get("type") not in ("bar", "line") or not str(chart.get("title", "")).strip():
        return ["`chart` needs a title and type bar or line (or leave it out)."]
    pts = chart.get("points")
    if not isinstance(pts, list) or not 2 <= len(pts) <= 12:
        return ["`chart.points` needs 2 to 12 points."]
    errs = []
    for i, pt in enumerate(pts):
        if not isinstance(pt, dict) or not str(pt.get("label", "")).strip() or not isinstance(pt.get("value"), (int, float)) \
                or isinstance(pt.get("value"), bool):
            errs.append(f"chart point {i + 1} needs a label and a numeric value.")
            continue
        ev = str(pt.get("evidence", ""))
        if not (ev.startswith(("http://", "https://")) or _evidence_ok(ev, project, state_dir) or _ran_ok(ev) or _quote_ok(ev, rec, state_dir)):
            errs.append(f"chart point {i + 1} ('{pt.get('label')}') has no checkable evidence: a chart only shows traced numbers.")
    return errs


def _validate_reviewer(data: dict, project: Path, state_dir: Path) -> List[str]:
    errs = []
    if data.get("verdict") not in REVIEWER_VERDICTS:
        errs.append("`verdict` must be KILL, FIX_FIRST, PASS or INCONCLUSIVE.")
    errs += _missing_errs(data)
    if _not_objects(data.get("findings"), "findings"):
        return errs + _not_objects(data.get("findings"), "findings")
    if data.get("verdict") == "PASS" and any(f.get("severity") == "critical" for f in data.get("findings") or []):
        errs.append("PASS with a critical finding is a contradiction: change the verdict or the severity.")
    for i, f in enumerate(data.get("findings") or []):
        if not (_evidence_ok(str(f.get("evidence", "")), project, state_dir) or _ran_ok(str(f.get("evidence", "")))):
            errs.append(f"finding {i + 1} ('{str(f.get('issue', ''))[:60]}') has no checkable evidence: "
                        "cite an existing file:line, a receipt or memory id from the packet, or 'derivation: <steps>'.")
    if data.get("verdict") in ("KILL", "FIX_FIRST") and not data.get("findings"):
        errs.append("A KILL or FIX_FIRST verdict needs at least one finding with evidence.")
    return errs


def _validate_questioner(data: dict, state_dir: Path, rec: Optional[dict] = None) -> List[str]:
    errs = []
    qs = data.get("questions") or []
    # The answers its prompt showed, not ones the Builder added while it was thinking.
    to_examine = (rec or {}).get("to_examine") if (rec or {}).get("to_examine") is not None else _answered_ids(state_dir)
    examined = {str(x.get("id")): x for x in (data.get("examined") or []) if isinstance(x, dict)}
    parents = {str(q.get("parent")) for q in qs if isinstance(q, dict) and q.get("parent")}
    for mid in to_examine:
        x = examined.get(mid)
        if not x:
            errs.append(f"answer {mid} was not examined: follow it up or settle it.")
        elif x.get("action") == "follow_up" and mid not in parents:
            errs.append(f"answer {mid} is marked follow_up but no question has parent {mid}.")
        elif x.get("action") == "settled" and not str(x.get("why", "")).strip():
            errs.append(f"answer {mid} is settled without saying why.")
        elif x.get("action") not in ("follow_up", "settled"):
            errs.append(f"answer {mid}: action must be follow_up or settled.")
    if len(qs) > 4:
        errs.append(f"{len(qs)} questions: keep the 1 to 4 that would change a decision. Nobody answers a long batch.")
    if not qs and not (to_examine and all((examined.get(m) or {}).get("action") == "settled" for m in to_examine)):
        errs.append("No questions.")
    for i, q in enumerate(qs):
        text = str(q.get("q", "")).strip() if isinstance(q, dict) else str(q)
        if not text.endswith("?"):
            errs.append(f"question {i + 1} is not a question: '{text[:80]}'")
        elif SUGGESTION_RE.search(text):
            errs.append(f"question {i + 1} is a suggestion in disguise: '{text[:80]}'")
        if isinstance(q, dict) and q.get("level", "detail") not in LEVELS:
            errs.append(f"question {i + 1}: level must be one of {', '.join(LEVELS)}.")
    stage = (rec or {}).get("stage")
    if qs and stage not in ("followup", None) and all(isinstance(q, dict) and q.get("level", "detail") == "detail" for q in qs):
        errs.append("Every question is a detail. Zoom out in at least one: approach (why this way and not the obvious "
                    "other one?), cost (where does the time go, what is the floor, could it be 10x less?) or "
                    "feasibility (is the target possible at all, and what bound or proof says so?).")
    if stage == "followup":
        errs += _followup_errs(qs, examined, to_examine, state_dir)
    return errs


def _followup_errs(qs: list, examined: Dict[str, dict], to_examine: List[str], state_dir: Path) -> List[str]:
    """A followup only narrows: each round can shrink the pile, never grow it."""
    errs = []
    follow = {m for m, x in examined.items() if x.get("action") == "follow_up" and m in to_examine}
    depth = _chain_depth(state_dir)
    for i, q in enumerate(qs):
        par = str(q.get("parent") or "") if isinstance(q, dict) else ""
        if par not in follow:
            errs.append(f"question {i + 1} starts a new line of questioning. In a followup every question continues "
                        "an answer you marked follow_up (parent = its id); new lines wait for the next gate or claim.")
        elif depth(par) >= MAX_CHAIN:
            errs.append(f"question {i + 1} would be the {depth(par) + 1}th question in one chain. Settle {par}: "
                        "say what is still unknown and what the Builder should do about it.")
    if len(qs) > max(1, len(follow)):
        errs.append(f"{len(qs)} questions for {len(follow)} followed-up answer(s): one question per answer.")
    return errs


def _validate_scout(data: dict) -> List[str]:
    errs = _not_objects(data.get("findings"), "findings")
    if errs:
        return errs
    for i, f in enumerate(data.get("findings") or []):
        if not str(f.get("url", "")).startswith(("http://", "https://")):
            errs.append(f"finding {i + 1} ('{str(f.get('title', ''))[:60]}') has no URL.")
        if f.get("status") not in ("EXISTS", "PARTIAL", "UNEXPLORED"):
            errs.append(f"finding {i + 1} needs status EXISTS, PARTIAL or UNEXPLORED.")
    return errs


def validate(role: str, data: Optional[dict], project: Path, state_dir: Path, rec: Optional[dict] = None) -> List[str]:
    """What is wrong with a role's first-round reply, in words it can act on; [] when it follows its contract."""
    if not isinstance(data, dict):
        return [NO_JSON]
    errs = _chat_errs(role, data.get("chat"))
    if role in ("reviewer", "referee", "scout"):
        errs += _validate_chart(data.get("chart"), project, state_dir, rec)
    if role == "reviewer":
        errs += _validate_reviewer(data, project, state_dir)
    elif role == "questioner":
        errs += _validate_questioner(data, state_dir, rec)
    elif role == "referee":
        errs += _validate_referee(data, project, state_dir, rec)
    elif role == "scout":
        errs += _validate_scout(data)
    return errs


def validate_chat(data: Optional[dict]) -> List[str]:
    if not isinstance(data, dict):
        return [NO_JSON]
    chat = data.get("chat")
    if not isinstance(chat, list) or not chat or not all(isinstance(c, str) and c.strip() for c in chat):
        return ["`chat` must be a list of 1 to 3 non-empty strings."]
    return []


def validate_debate(role: str, data: Optional[dict], others: List[str], project: Path, state_dir: Path, rec: Optional[dict] = None) -> List[str]:
    if not isinstance(data, dict):
        return [NO_JSON]
    resp_in = data.get("responses")
    errs = _chat_errs(role, data.get("chat"), allow_empty=resp_in == [])
    resp = data.get("responses")
    if not isinstance(resp, list):
        errs.append("`responses` must be a list.")
        resp = []
    for i, r in enumerate(resp):
        if not isinstance(r, dict):
            errs.append(f"response {i + 1} is not an object.")
            continue
        if r.get("to") not in others:
            errs.append(f"response {i + 1}: `to` must be one of {', '.join(others)}.")
        if r.get("stance") not in STANCES:
            errs.append(f"response {i + 1}: `stance` must be agree, dispute or refine.")
        point = str(r.get("point", "")).strip()
        if not point:
            errs.append(f"response {i + 1} has no point.")
        elif role == "questioner" and not point.endswith("?"):
            errs.append(f"response {i + 1} is not a question: '{point[:80]}'")
        ev = str(r.get("evidence", "")).strip()
        if r.get("stance") in ("dispute", "refine") and not (
                ev.startswith(("http://", "https://")) or _evidence_ok(ev, project, state_dir) or _quote_ok(ev, rec, state_dir)):
            errs.append(f"response {i + 1} ({r.get('stance')} to {r.get('to')}) has no checkable evidence.")
    asked = _asked(rec) if rec else []
    for i, a in enumerate(data.get("answers") or []):
        n = a.get("q") if isinstance(a, dict) else None
        if role == "questioner" or not isinstance(n, int) or not 1 <= n <= len(asked):
            errs.append(f"answer {i + 1}: `q` must be the number of one of the Socratic Questioner's questions (1 to {len(asked)}).")
            continue
        ev = str(a.get("evidence", "")).strip()
        if not str(a.get("answer", "")).strip():
            errs.append(f"answer {i + 1} is empty.")
        elif not (ev.startswith(("http://", "https://")) or _evidence_ok(ev, project, state_dir) or _ran_ok(ev)):
            errs.append(f"answer {i + 1} (to question {n}) has no checkable evidence.")
    if role == "reviewer" and "verdict" in data and data["verdict"] not in REVIEWER_VERDICTS:
        errs.append("`verdict` must be KILL, FIX_FIRST, PASS or INCONCLUSIVE.")
    if role == "referee" and "verdict" in data and data["verdict"] not in REFEREE_VERDICTS:
        errs.append("`verdict` must be ACCEPT, MAJOR_REVISION, REJECT or INCONCLUSIVE.")
    return errs
