#!/usr/bin/env python3
"""MnM council: runs the Scout, Reviewer and Socratic Questioner on real models, in parallel.

The stage decides who reviews; the Builder cannot hand-pick one role. Each role runs in a
read-only CLI session (claude -p, codex exec, gemini -p) on the model the user chose, from
another family than the Builder when possible. Output must follow the role's contract and cite
evidence; a reply that does not is sent back once with the errors, then marked REJECTED. A command a
reviewer says it ran is matched with MnM's receipts, and marked unproven when there is none.

First opinions are independent: no role sees another's verdict before the debate (the Referee gets the Scout's
sources, to judge novelty). Everything the Builder, files, tools or other roles wrote reaches a role quoted.

After the first round, every role that answered reads the others' replies and answers them point
by point (agree, dispute or refine; disputes cite evidence). The Reviewer may change its verdict.
Set "debate": false in ~/.mnm/config.json, or MNM_DEBATE=0, to skip that round.

Each role's phase (thinking, rewriting, debating) and its start time are written to the job file
as they change, so the chat panel can show who is doing what.

Results go to .mnm/council/<job>.json, memory (questions, sources, disagreements), the chat
panel (with the real model id) and an audit receipt (check "council").

  council.py start --dir .mnm --stage gate --subject "..." [--files a.py,b.py] [--builder anthropic]
  council.py run   --dir .mnm --job <id>          (internal: the detached worker)
  council.py status --dir .mnm [--job <id>]
Python 3.9+ stdlib only.
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

SCRIPTS_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import mnmconfig  # noqa: E402
import memory  # noqa: E402
import packet  # noqa: E402
from audit import write_receipt  # noqa: E402
from quoting import STANDING, clip, fence  # noqa: E402

# Windows: a process without a console makes every console child (python, claude, codex) open a
# visible window. CREATE_NO_WINDOW gives children a hidden console instead.
NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}

# Who reviews at each stage. Fixed: the Builder can't drop a role.
STAGES = {
    "followup": ("questioner",),             # the Builder answered questions: examine the answers
    "consult": ("scout", "questioner", "referee"),   # planning, nothing run yet
    "framing": ("scout", "questioner"),      # comparing independent framings
    "stall": ("scout", "questioner", "referee"),     # plateau or pivot
    "gate": ("scout", "reviewer", "questioner"),     # after work that changes data, method, ruler or proof
    "claim": ("scout", "reviewer", "questioner", "referee"),    # before telling the user something is better / true
    "appraise": ("scout", "reviewer", "questioner", "referee"), # explaining someone else's work
}
PROVIDER_NAME = {"anthropic": "Anthropic", "openai": "OpenAI", "google": "Google", "deepseek": "DeepSeek",
                 "qwen": "Qwen", "zhipu": "Zhipu", "moonshot": "Moonshot", "minimax": "MiniMax", "mistral": "Mistral",
                 "meta": "Meta", "xai": "xAI"}
ROLE_TIMEOUT_S = int(os.environ.get("MNM_ROLE_TIMEOUT_S", "1500"))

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


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def job_path(state_dir: Path, job: str) -> Path:
    return state_dir / "council" / f"{job}.json"


def read_job(state_dir: Path, job: str) -> dict:
    for _ in range(20):  # the worker may be mid-replace (Windows) or mid-write
        try:
            return json.loads(job_path(state_dir, job).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            time.sleep(0.1)
    return json.loads(job_path(state_dir, job).read_text(encoding="utf-8"))


def write_job(state_dir: Path, rec: dict) -> None:
    """Callers hold the job lock, so `rec` can't change while it is serialised."""
    p = job_path(state_dir, rec["job"])
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f"{p.stem}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(rec, indent=2), encoding="utf-8")
    for attempt in range(50):  # Windows refuses to replace a file another process has open
        try:
            os.replace(tmp, p)
            return
        except PermissionError:
            time.sleep(0.1)
    os.replace(tmp, p)


# ---------------------------------------------------------------- prompt

def _domain_text(domains: List[str]) -> str:
    out = []
    for d in domains:
        p = SKILL_DIR / "domains" / d / "DOMAIN.md"
        if p.exists():
            out.append(p.read_text(encoding="utf-8"))
    return "\n\n".join(out)


def _packet(state_dir: Path, role: str, rec: dict) -> str:
    """The role's context packet. Raises when it can't be built: a review without its facts is not a review."""
    cmd = [sys.executable, str(SCRIPTS_DIR / "memory.py"), "packet", "--dir", str(state_dir), "--role", role]
    if rec.get("ledger"):
        cmd += ["--ledger", rec["ledger"]]
    cmd += ["--task=" + str(rec.get("subject", ""))[:2000], "--files=" + ",".join(rec.get("files") or [])[:4000]]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=60,
                       cwd=str(state_dir.parent), **NO_WINDOW)
    if r.returncode != 0 or not r.stdout.strip():
        raise RuntimeError(f"the {role}'s context packet failed (exit {r.returncode}): {(r.stderr or 'empty output').strip()[-400:]}")
    return r.stdout


def _goals(state_dir: Path, rec: Optional[dict] = None) -> str:
    if rec and rec.get("goals"):  # the session's own goal, fixed when the council started
        return "\n".join(f"{i}. {g}" for i, g in enumerate(rec["goals"], 1))
    try:
        meta = json.loads((state_dir / "project.json").read_text(encoding="utf-8"))
    except Exception:
        return "(no goal recorded)"
    goals = meta.get("goals") or ([meta["title"]] if meta.get("title") else [])
    return "\n".join(f"{i}. {g}" for i, g in enumerate(goals, 1)) or "(no goal recorded)"


INLINE_TOTAL, INLINE_FILE = 80_000, 40_000  # characters of files put in a checker's prompt; the rest it reads itself


def _files_part(state_dir: Path, files: List[str], inline: bool) -> str:
    out = ["# Files (project root is your working directory; cite them as path:line)"]
    left = INLINE_TOTAL if inline else 0
    for f in files:
        try:
            text = (state_dir.parent / f).read_text(encoding="utf-8", errors="replace")
        except OSError:
            out.append(f"## {f}\n(not readable)")
            continue
        numbered = "\n".join(f"{i:>5}  {ln}" for i, ln in enumerate(text.splitlines(), 1))
        if len(numbered) > min(INLINE_FILE, left):
            out.append(f"- {f} ({len(text.splitlines())} lines; read it yourself)")
            continue
        left -= len(numbered)
        out.append(f"## {f}\n" + fence(numbered, f"the file {f}", INLINE_FILE))
    return "\n\n".join(out)


def build_prompt(state_dir: Path, rec: dict, role: str, contract: Optional[str] = None, brief: bool = False) -> str:
    """One role's prompt. `brief` is for a debate or a rewrite: the role already judged the facts, so the domain pack,
    the packet and file contents are not sent again, only what it must look at."""
    author = "the user, in the MnM panel" if rec["stage"] == "chat" else "the Builder, who wants this to pass"
    parts = [(SKILL_DIR / "agents" / f"{role}.md").read_text(encoding="utf-8"),
             "# Quoted material\n" + STANDING + " The user's goal and rules in the packet are what the work is judged against."]
    if not brief:
        parts += ["# Domain pack\n" + (_domain_text(rec.get("domains") or []) or "(core only)"),
                  "# Context packet\n" + fence(_packet(state_dir, role, rec), "MnM memory and receipts; each line names its author", 60_000)]
    elif role == "questioner":
        shown = packet.answers_to_examine(memory.load_entries(state_dir), state_dir=state_dir)
        if shown:
            parts.append(fence("\n".join(shown), "MnM memory", 20_000))
    if role == "referee":
        parts.append("# ORIGINAL GOAL (what the user asked for; later goals follow)\n" + fence(_goals(state_dir, rec), "the session's goals", 4000))
        sc = (rec.get("roles") or {}).get("scout") or {}
        if sc.get("status") == "OK" and rec.get("stage") != "chat" and not brief:
            parts.append("# The Scout's findings this round (what already exists; judge novelty against them)\n"
                         + fence(json.dumps({k: (sc.get("parsed") or {}).get(k) for k in ("findings", "best_known")}, indent=1), "the Scout and the web"))
    parts.append(f"# Stage: {rec['stage']}\n# What to review\n" + fence(rec["subject"], author, 30_000))
    if rec.get("files"):
        parts.append(_files_part(state_dir, rec["files"], role in CHECK_ROLES + ("questioner",) and not brief))
    own = "" if brief else " Give your own opinion: don't open .mnm/council, the others' replies are there."
    if role in CHECK_ROLES:
        parts.append("You may check claims yourself with read-only commands: recompute a number, rerun a script that "
                     "writes nothing, grep for hard-coded answers or skipped tests, read git history. Never edit files or "
                     "run anything that changes state. Cite what you ran as `ran: <command> -> <the output that matters>`; "
                     "MnM marks it unproven unless a receipt shows it, so prefer file:line when both fit." + own)
    else:
        parts.append("You are read-only: read files and search, never edit or run anything that changes state." + own)
    parts.append(contract or (CONTRACTS[role] + ("\n" + CHART_NOTE if role in ("reviewer", "referee", "scout") else "")))
    return "\n\n".join(parts)


def debate_prompt(state_dir: Path, rec: dict, role: str, others: List[str]) -> str:
    def reply(r: str) -> str:
        return fence(json.dumps(rec["roles"][r].get("parsed") or {}, indent=1), f"the {r}'s round-1 reply")
    asked = _asked(rec) if role != "questioner" and "questioner" in others else []
    contract = DEBATE_CONTRACT % {
        "others": '" | "'.join(others),
        "verdict": DEBATE_VERDICT if role == "reviewer" else REFEREE_DEBATE_VERDICT if role == "referee" else "",
        "extra": " As Socratic Questioner, every point is a question ending with ?" if role == "questioner" else
                 (ANSWERS_NOTE + "\n" + fence("\n".join(f"{i}. {q}" for i, q in enumerate(asked, 1)), "the Socratic Questioner")) if asked else "",
    }
    debate = [f"# Round 1: your reply ({role})\n{reply(role)}"]
    debate += [f"## Reply from the {r.capitalize()}\n{reply(r)}" for r in others]
    return build_prompt(state_dir, rec, role, "\n\n".join(debate) + "\n\n" + contract,
                        brief=role != "questioner")  # he questions what the facts rest on, so he keeps all of them


# ---------------------------------------------------------------- running a role

CHECK_ROLES = ("referee", "reviewer")  # may run read-only commands to check a claim themselves
READ_ONLY_BASH = ",".join(f"Bash({c}:*)" for c in ("grep", "rg", "ls", "wc", "head", "tail", "cat", "find", "git log",
                                                   "git diff", "git show", "git status", "git blame", "sha256sum", "diff"))


def cli_command(cli: str, model: str, project: Path, out_file: Path, checks: bool = False) -> List[str]:
    fake = os.environ.get("MNM_COUNCIL_FAKE")
    if fake:  # tests: a script that plays the model
        return [sys.executable, fake, cli, model]
    m = [] if model in ("", "default") else None
    if cli == "claude":
        allowed = "Read,Grep,Glob,WebSearch,WebFetch" + ("," + READ_ONLY_BASH if checks else "")
        cmd = ["claude", "-p", "--output-format", "text", "--no-session-persistence", "--allowedTools", allowed,
               "--disallowedTools", "Write,Edit,MultiEdit,NotebookEdit" + ("" if checks else ",Bash")]
        return cmd + ([] if m == [] else ["--model", model])
    if cli == "codex":
        cmd = ["codex", "exec", "-s", "read-only", "-C", str(project), "--skip-git-repo-check",
               "--ephemeral", "-o", str(out_file)]
        return cmd + ([] if m == [] else ["-m", model]) + ["-"]
    if cli == "gemini":
        cmd = ["gemini", "-p", "Follow the instructions given on stdin."]
        return cmd + ([] if m == [] else ["-m", model])
    if cli == "opencode":  # the built-in "plan" agent is read-only; the prompt comes on stdin
        return ["opencode", "run", "--agent", "plan", "--dir", str(project)] + ([] if m == [] else ["-m", model])
    raise ValueError(f"unknown CLI {cli}")


ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")


def clean_opencode(text: str) -> str:
    """`opencode run` prints colour codes and a '> agent · model' header line before the reply."""
    lines = [ANSI.sub("", ln) for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if not re.match(r"^> \S+ · ", ln)).strip()


def call_model(cli: str, model: str, prompt: str, project: Path, checks: bool = False) -> str:
    fd, name = tempfile.mkstemp(prefix="mnm_council_", suffix=".txt")
    os.close(fd)  # the CLI writes it; an open handle would block that on Windows
    out_file = Path(name)
    env = dict(os.environ, MNM_REVIEWER="1")  # our own hooks stay quiet inside reviewer sessions
    try:
        cmd = cli_command(cli, model, project, out_file, checks)
        exe = shutil.which(cmd[0]) or cmd[0]
        proc = subprocess.run([exe] + cmd[1:], input=prompt, capture_output=True, text=True, **NO_WINDOW,
                              encoding="utf-8", errors="replace", timeout=ROLE_TIMEOUT_S, cwd=str(project), env=env)
        text = out_file.read_text(encoding="utf-8", errors="replace") if out_file.stat().st_size else ""
        text = text or proc.stdout or ""
        if cli == "opencode":
            text = clean_opencode(text)
        if not text.strip():
            raise RuntimeError(f"{cli} returned nothing (exit {proc.returncode}): {(proc.stderr or '')[-400:]}")
        return text
    finally:
        try:
            out_file.unlink()
        except OSError:
            pass


def parse_contract(text: str) -> Optional[dict]:
    blocks = re.findall(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    for b in reversed(blocks):
        try:
            return json.loads(b)
        except Exception:
            continue
    return None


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
    for r in memory._read_jsonl(state_dir / "audits.jsonl"):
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


CHART_NOTE = """Optional: when numbers compare better as a picture, add
 "chart": {"title": "...", "type": "bar" | "line", "unit": "ms | % | ...",
           "points": [{"label": "...", "value": 1.23, "evidence": "file:line | aud_/mem_ id | ran: <cmd> -> <out> | https://..."}]}
2 to 12 points, one unit, every value traced to its evidence. The panel draws it."""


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


def validate(role: str, data: Optional[dict], project: Path, state_dir: Path, rec: Optional[dict] = None) -> List[str]:
    if not isinstance(data, dict):
        return ["No parsable ```json block at the end of the reply."]
    errs = _chat_errs(role, data.get("chat"))
    if role in ("reviewer", "referee", "scout"):
        errs += _validate_chart(data.get("chart"), project, state_dir, rec)
    if role == "reviewer":
        if data.get("verdict") not in REVIEWER_VERDICTS:
            errs.append("`verdict` must be KILL, FIX_FIRST, PASS or INCONCLUSIVE.")
        errs += _missing_errs(data)
        for i, f in enumerate(data.get("findings") or []):
            if not (_evidence_ok(str(f.get("evidence", "")), project, state_dir) or _ran_ok(str(f.get("evidence", "")))):
                errs.append(f"finding {i + 1} ('{str(f.get('issue', ''))[:60]}') has no checkable evidence: "
                            "cite an existing file:line, a receipt or memory id from the packet, or 'derivation: <steps>'.")
        if data.get("verdict") in ("KILL", "FIX_FIRST") and not data.get("findings"):
            errs.append("A KILL or FIX_FIRST verdict needs at least one finding with evidence.")
    elif role == "questioner":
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
        if stage == "followup":  # a followup only narrows: each round can shrink the pile, never grow it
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
    elif role == "referee":
        errs += _validate_referee(data, project, state_dir, rec)
    elif role == "scout":
        for i, f in enumerate(data.get("findings") or []):
            if not str(f.get("url", "")).startswith(("http://", "https://")):
                errs.append(f"finding {i + 1} ('{str(f.get('title', ''))[:60]}') has no URL.")
            if f.get("status") not in ("EXISTS", "PARTIAL", "UNEXPLORED"):
                errs.append(f"finding {i + 1} needs status EXISTS, PARTIAL or UNEXPLORED.")
    return errs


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


def validate_chat(data: Optional[dict]) -> List[str]:
    if not isinstance(data, dict):
        return ["No parsable ```json block at the end of the reply."]
    chat = data.get("chat")
    if not isinstance(chat, list) or not chat or not all(isinstance(c, str) and c.strip() for c in chat):
        return ["`chat` must be a list of 1 to 3 non-empty strings."]
    return []


def validate_debate(role: str, data: Optional[dict], others: List[str], project: Path, state_dir: Path, rec: Optional[dict] = None) -> List[str]:
    if not isinstance(data, dict):
        return ["No parsable ```json block at the end of the reply."]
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


def _set(state_dir: Path, rec: dict, lock: threading.Lock, slot: dict, **kv) -> None:
    with lock:
        slot.update(kv)
        write_job(state_dir, rec)


def _attempts(state_dir: Path, rec: dict, lock: threading.Lock, slot: dict, cli: str, model: str,
              prompt: str, check, phase: str, checks: bool = False, brief=None) -> tuple:
    """Ask, validate, send back once with the errors. Returns (status, data, attempts, reply text).
    `brief` builds the smaller prompt for the second try; a reply with nothing to build on gets the full one again."""
    project = state_dir.parent
    attempts: list = []
    data, text = None, ""
    try:
        for n in (1, 2):
            _set(state_dir, rec, lock, slot, phase=phase if n == 1 else "rewriting", phase_started=now(), attempt=n,
                 rejected_for=(attempts[-1].get("errors") if attempts else None))
            try:
                text = call_model(cli, model, prompt, project, checks)
            except Exception as e:
                attempts.append({"error": str(e)})
                break
            data = parse_contract(text)
            errs = check(data)
            attempts.append({"errors": errs, "chars": len(text)})
            if not errs:
                break
            mark = "\n\n# Your previous reply was rejected\n"
            if brief and data:
                prompt = brief()
                mark = "\n\n# Your previous reply\n" + fence(text, "yourself, the first try", 24_000) + mark
            prompt += (mark + "\n".join(f"- {e}" for e in errs) +
                       "\nAnswer again, fixing every point. Keep what was right and the same contract.")
    except Exception as e:  # never leave a role silently "running"
        import traceback
        attempts.append({"error": f"{type(e).__name__}: {e}", "trace": traceback.format_exc()[-1500:]})
    last = attempts[-1] if attempts else {"error": "no attempt"}
    status = "FAILED" if "error" in last else "REJECTED" if last.get("errors") else "OK"
    return status, data, attempts, text[-20000:]


def _post(state_dir: Path, who: str, model: str, text: str, evidence: str, reply_to: Optional[str] = None) -> Optional[str]:
    args = ["post", "--dir", str(state_dir), "--who", who, "--source-model", model, "--provenance", "subagent",
            "--evidence", evidence, "--text", text or "(no message)"]
    if reply_to:
        args += ["--reply-to", reply_to]
    try:
        r = subprocess.run([sys.executable, str(SCRIPTS_DIR / "chat.py"), *args], capture_output=True, text=True,
                           stdin=subprocess.DEVNULL, cwd=str(state_dir.parent), timeout=60, **NO_WINDOW)
        return (r.stdout or "").strip().splitlines()[-1] if r.returncode == 0 and r.stdout.strip() else None
    except Exception:
        return None


def _problem(attempts: list) -> str:
    last = (attempts or [{}])[-1]
    return "; ".join(last.get("errors") or [str(last.get("error", ""))])[:600]


def _answered_ids(state_dir: Path) -> List[str]:
    """Questions the Builder answered that nobody has examined yet (newest 8, as in the packet)."""
    try:
        sys.path.insert(0, str(SCRIPTS_DIR))
        import memory
        return [e["id"] for e in memory.session_questions(memory.load_entries(state_dir), "answered")][-8:]
    except Exception:
        return []


MAX_CHAIN = 3  # a question, its follow-up, and one more: then the Questioner settles it


def _chain_depth(state_dir: Path):
    """id -> how many questions deep its chain is (a root question is 1)."""
    try:
        sys.path.insert(0, str(SCRIPTS_DIR))
        import memory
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


def topic_name(t: Optional[str]) -> str:
    """A short slug: "Speed / latency" -> "speed-latency". Empty means the chat's main line of work."""
    t = re.sub(r"[^a-z0-9]+", "-", str(t or "").lower()).strip("-")[:24]
    return t or "main"


def open_questions(state_dir: Path, sid: Optional[str] = None, topic: Optional[str] = None) -> List[dict]:
    """The Socratic Questioner's questions in this session (and topic) that nobody has answered yet.
    Raises when memory can't be read: "no questions" would let a claim pass over his head."""
    return [e for e in memory.session_questions(memory.load_entries(state_dir), "open", sid, topic) if e.get("who") == "questioner"]


def _asked(rec: dict) -> List[str]:
    """The Socratic Questioner's round-1 questions, in order (the debate numbers them from 1)."""
    q = (rec.get("roles") or {}).get("questioner") or {}
    if q.get("status") != "OK":
        return []
    return [str(x.get("q", "")) if isinstance(x, dict) else str(x) for x in (q.get("parsed") or {}).get("questions") or []]


def conflict(rec: dict) -> Optional[str]:
    """Why the first-round replies are worth debating, or None. Agreement is not debated."""
    roles = rec["roles"]
    ok = {r: (s.get("parsed") or {}) for r, s in roles.items() if s["status"] == "OK"}
    if len(ok) < 2:
        return None
    rev, que, sco, ref = ok.get("reviewer"), ok.get("questioner"), ok.get("scout"), ok.get("referee")
    if ref and ref.get("verdict") in ("REJECT", "MAJOR_REVISION", "INCONCLUSIVE"):
        return f"the Referee said {ref.get('verdict')}; the others may know whether it holds"
    if ref and rev and AS_VERDICT.get(ref.get("verdict")) != rev.get("verdict"):
        return "the Referee and the Reviewer disagree on the verdict"
    if rev is not None:
        if que and que.get("disagreements"):
            return "the Socratic Questioner found contradictions the Reviewer has to weigh"
        if sco and any(f.get("status") in ("EXISTS", "PARTIAL") for f in sco.get("findings") or []):
            return "the Scout found prior work that may change the verdict"
        if rev.get("verdict") in ("KILL", "FIX_FIRST", "INCONCLUSIVE") and (que or sco):
            return f"the Reviewer said {rev.get('verdict')}; the others may know why it holds or not"
        return None
    if que and sco and any(f.get("status") == "EXISTS" for f in sco.get("findings") or []):
        return "the Scout says this already exists; the Socratic Questioner's premises may not hold"
    return None


def run_role(state_dir: Path, rec: dict, role: str, lock: threading.Lock) -> None:
    slot = rec["roles"][role]
    project = state_dir.parent
    chat = rec["stage"] == "chat"
    if role == "questioner" and not chat:
        _set(state_dir, rec, lock, rec, to_examine=_answered_ids(state_dir))
    try:
        prompt = build_prompt(state_dir, rec, role, chat_contract(state_dir, rec, role) if chat else None)
    except Exception as e:
        prompt, slot["build_error"] = "", str(e)
    if prompt:
        status, data, attempts, reply = _attempts(
            state_dir, rec, lock, slot, slot["cli"], slot["model"], prompt,
            validate_chat if chat else (lambda d: validate(role, d, project, state_dir, rec)), "replying" if chat else "thinking",
            role in CHECK_ROLES, None if chat or role == "questioner" else (lambda: build_prompt(state_dir, rec, role, brief=True)))
    else:  # never ask a model to judge without its brief
        status, data, attempts, reply = "FAILED", None, [{"error": f"prompt not built: {slot['build_error']}"}], ""
    mark_evidence(data, state_dir)
    with lock:
        slot.update(attempts=attempts, finished=now(), reasoning=reply, status=status, phase="done")
        if status != "FAILED":
            slot["parsed"] = data
        write_job(state_dir, rec)
    tag = f"council:{rec['job']}"
    if status == "OK":
        sep = "\n\n" if rec["stage"] == "chat" else " || "  # a reply to the user stays one message
        text = sep.join(str(c) for c in (data.get("chat") or [])[:3])
    else:
        text = (f"My reply broke MnM's evidence rules twice, so it is not recorded. What was wrong is under Details."
                if status == "REJECTED" else f"I could not review this: {clip(attempts[-1].get('error'), 300)}")
    mid = _post(state_dir, role, slot["model"], text, tag, rec.get("reply_to"))
    _set(state_dir, rec, lock, slot, msg_id=mid)


def run_debate(state_dir: Path, rec: dict, role: str, others: List[str], lock: threading.Lock) -> None:
    slot = rec["roles"][role]
    deb = {"status": "running", "others": others}
    _set(state_dir, rec, lock, slot, debate=deb)
    project = state_dir.parent
    status, data, attempts, reply = _attempts(
        state_dir, rec, lock, deb, slot["cli"], slot["model"], debate_prompt(state_dir, rec, role, others),
        lambda d: validate_debate(role, d, others, project, state_dir, rec), "debating", role in CHECK_ROLES)
    if status == "REJECTED" and isinstance(data, dict):
        keep = [r for r in data.get("responses") or []
                if not validate_debate(role, dict(data, responses=[r], answers=[]), others, project, state_dir, rec)]
        good = [a for a in data.get("answers") or []
                if not validate_debate(role, dict(data, responses=[], answers=[a]), others, project, state_dir, rec)]
        dropped = len(data.get("responses") or []) - len(keep) + len(data.get("answers") or []) - len(good)
        trial = dict(data, responses=keep, answers=good)
        if (keep or good) and dropped and not validate_debate(role, trial, others, project, state_dir, rec):
            data, status = trial, "OK"
            deb["dropped"] = dropped  # shown in Details; the valid points still count
    mark_evidence(data, state_dir)
    with lock:
        deb.update(attempts=attempts, finished=now(), reasoning=reply, status=status, phase="done")
        if status != "FAILED":
            deb["parsed"] = data
        write_job(state_dir, rec)
    tag = f"council:{rec['job']}"
    if status != "OK" or not data.get("chat"):
        return  # nothing new, or a reply that broke the rules: it is in Details, not in the user's chat
    targets = [r.get("to") for r in data.get("responses") or [] if isinstance(r, dict)]
    main = max(set(targets), key=targets.count) if targets else None
    reply_to = rec["roles"].get(main, {}).get("msg_id") if main else None
    text = " || ".join(str(c) for c in (data.get("chat") or [])[:3])
    mid = _post(state_dir, role, slot["model"], text, tag, reply_to)
    _set(state_dir, rec, lock, deb, msg_id=mid)


# ---------------------------------------------------------------- recording results

def _py(script: str, *args: str, cwd: Path) -> str:
    r = subprocess.run([sys.executable, str(SCRIPTS_DIR / script), *args], capture_output=True, text=True, **NO_WINDOW,
                       stdin=subprocess.DEVNULL, cwd=str(cwd), timeout=60)
    return r.stdout or ""


def record(state_dir: Path, rec: dict) -> None:
    """Write the round to memory in process: the command line can't record as a council role, this can."""
    tag = f"council:{rec['job']}"
    problems: List[str] = []

    def add(kind: str, who: str, text: str, tags: str = tag, **kw) -> Optional[str]:
        try:
            return memory.add_entry(state_dir, kind, who, text, tags=tags, **kw)["id"]
        except Exception as e:
            problems.append(f"{kind}: {e}")
            return None

    def op(fn, *args) -> None:
        try:
            fn(state_dir, *args)
        except Exception as e:  # e.g. an id the model misread; kept in the job file
            problems.append(str(e))

    qids: List[Optional[str]] = []  # memory ids of this round's questions, so the others' answers attach to them
    by: Dict[int, str] = {}  # question number -> the role that answered it in the debate
    for role, slot in sorted(rec["roles"].items(), key=lambda kv: kv[0] != "questioner"):
        data = slot.get("parsed") or {}
        if slot["status"] != "OK":
            continue
        if role == "questioner":
            for x in data.get("examined") or []:
                if not isinstance(x, dict) or not x.get("id"):
                    continue
                outcome = ("settled by the Socratic Questioner: " if x.get("action") == "settled" else "followed up: ") + str(x.get("why", ""))
                op(memory.append_op, {"op": "resolve", "id": str(x["id"]), "by_exp": "", "outcome": outcome[:500], "by": "questioner"})
            for q in data.get("questions") or []:
                q = q if isinstance(q, dict) else {"q": str(q)}
                qids.append(add("question", "questioner", str(q.get("q", "")), parent=q.get("parent"),
                                tags=f"{tag},level:{q.get('level') or 'detail'},topic:{topic_name(rec.get('topic'))}"))
            for dis in data.get("disagreements") or []:
                add("disagreement", "questioner", str(dis))
        elif role == "scout":
            for f in data.get("findings") or []:
                add("source", "scout", f"{f.get('title', '')} [{f.get('status', '')}]: {f.get('mechanism', '')} Limits: {f.get('limits', '')}",
                    url=f.get("url"))
        elif role == "reviewer":
            for f in data.get("findings") or []:
                add("disagreement", "reviewer", f"[{f.get('severity', '')}] {f.get('issue', '')} Evidence: {_ev(f)}. "
                                                f"Test: {f.get('falsification_test', '')}")
            for mid in data.get("verified") or []:
                op(memory.check_entry, str(mid), "reviewer", tag)
        elif role == "referee":
            for w in data.get("weaknesses") or []:
                add("disagreement", "referee", f"[{w.get('severity', '')}/{w.get('kind', '')}] {w.get('issue', '')} Evidence: {_ev(w)}. "
                                               f"Needed: {w.get('needed', '')}")
        deb = slot.get("debate") or {}
        if deb.get("status") == "OK":
            for r in (deb.get("parsed") or {}).get("responses") or []:
                if r.get("stance") == "dispute":
                    add("disagreement", role, f"{role} disputes {r.get('to')}: {r.get('about', '')} -> {r.get('point', '')} Evidence: {_ev(r)}")
            for x in (deb.get("parsed") or {}).get("answers") or []:  # a peer settled one of the Questioner's questions
                n = x.get("q") if isinstance(x, dict) else None
                if isinstance(n, int) and 1 <= n <= len(qids) and qids[n - 1] and n not in by:
                    op(memory.append_op, {"op": "answer", "id": qids[n - 1], "text": str(x.get("answer", "")).strip(), "evidence": _ev(x), "by": role})
                    by[n] = role
    if problems:
        rec["record_problems"] = problems
    asked = _asked(rec)
    rec["questions"] = [{"id": i, "q": asked[n - 1] if n <= len(asked) else "", "answered_by": by.get(n)}
                        for n, i in enumerate(qids, 1) if i]

    statuses = {r: s["status"] for r, s in rec["roles"].items()}
    rev = rec["roles"].get("reviewer")
    if rev:
        verdict = (rev.get("parsed") or {}).get("verdict") if rev["status"] == "OK" else "INCOMPLETE"
        rd = rev.get("debate") or {}
        after = (rd.get("parsed") or {}).get("verdict") if rd.get("status") == "OK" else None
        if rev["status"] == "OK" and after and after != verdict:
            rec["verdict_round1"] = verdict
            verdict = after
    else:
        verdict = "DONE" if all(s == "OK" for s in statuses.values()) else "INCOMPLETE"
    ref = rec["roles"].get("referee")
    if ref:
        rv = (ref.get("parsed") or {}).get("verdict") if ref["status"] == "OK" else None
        rd = ref.get("debate") or {}
        after = (rd.get("parsed") or {}).get("verdict") if rd.get("status") == "OK" else None
        if rv and after and after != rv:
            rec["referee_round1"] = rv
            rv = after
        rec["referee"] = rv or "INCOMPLETE"
        mapped = AS_VERDICT.get(rv, "INCOMPLETE")
        if SEVERITY_ORDER[mapped] > SEVERITY_ORDER[verdict] or verdict == "DONE":
            verdict = mapped  # the worse of the Reviewer and the Referee stands
    rec["verdict"] = verdict
    out = {"check": "council", "stage": rec["stage"], "job": rec["job"], "verdict": verdict,
           "roles": {r: {"status": s["status"], "model": s["model"], "cli": s["cli"],
                         "debate": (s.get("debate") or {}).get("status")} for r, s in rec["roles"].items()},
           "referee": rec.get("referee"), "subject": rec["subject"][:300]}
    write_receipt(str(state_dir / "audits.jsonl"), out)
    rec["receipt"] = out.get("audit_id")


# ---------------------------------------------------------------- commands

def start_chat(state_dir: Path, roles: List[str], msg_id: str, text: str, detach: bool = True) -> dict:
    """The user @mentioned council roles in the panel: each answers, threaded under the message."""
    roles = [r for r in dict.fromkeys(roles) if r in CONTRACTS]
    if not roles:
        raise ValueError("No council role mentioned.")
    meta = {}
    try:
        meta = json.loads((state_dir / "project.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        pass
    return start_job(state_dir, "chat", text, [], meta.get("domains") or [], None, meta.get("ledger"), detach,
                     roles=roles, extra={"reply_to": msg_id})


def start_job(state_dir: Path, stage: str, subject: str, files: List[str], domains: List[str],
              builder_family: Optional[str], ledger: Optional[str] = None, detach: bool = True,
              roles: Optional[List[str]] = None, extra: Optional[dict] = None) -> dict:
    if stage not in STAGES and stage != "chat":
        raise ValueError(f"stage must be one of {', '.join(STAGES)}")
    roles = roles or list(STAGES[stage])
    cfg = mnmconfig.load()
    if not mnmconfig.models_chosen(cfg):
        raise LookupError(mnmconfig.needs_user_message())
    picks = {r: mnmconfig.pick_role(r, builder_family, cfg) for r in roles}
    state_dir.mkdir(parents=True, exist_ok=True)
    job = "c_" + hashlib.blake2b(f"{now()}|{stage}|{subject}|{time.time()}".encode(), digest_size=5).hexdigest()
    rec = {"job": job, "stage": stage, "subject": subject, "files": files, "domains": domains,
           "ledger": ledger, "builder_family": builder_family, "status": "running", "started": now(),
           "roles": {r: {"status": "running", "cli": p["cli"], "model": p["model"], "family": p["family"],
                         "cross_family": p["cross_family"], "tier": p.get("tier", "frontier")} for r, p in picks.items()}}
    rec.update(extra or {})
    sid = rec.get("session") or os.environ.get("MNM_SESSION")
    topic = rec["topic"] = topic_name(rec.get("topic"))
    if stage != "chat":  # two councils on one topic review the same work twice and race on the same answers
        stale = datetime.fromtimestamp(time.time() - 2 * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        busy = [j for j in pending_jobs(state_dir) if j.get("stage") != "chat" and j.get("started", "") > stale
                and (not sid or j.get("session") in (sid, None)) and topic_name(j.get("topic")) == topic]
        if busy:
            raise LookupError(f"Council {busy[-1]['job']} ({busy[-1]['stage']}, topic {topic}) is still running. Call "
                              "mnm_wait for it, then start the next one. Separate work runs in parallel under its own topic.")
    waiting = open_questions(state_dir, sid, topic) if sid and stage == "claim" else []
    if waiting:  # a result is not reported over the Questioner's head
        raise LookupError(f"{len(waiting)} Socratic Questioner question(s) in this session are unanswered. Answer each with "
                          "mnm_memory answer (evidence, or 'unknown, finding out costs X', or 'does not change the decision "
                          "because Y'), run mnm_council stage=followup, then the claim:\n"
                          + "\n".join(f"- {e['id']}: {e['text']}" for e in waiting[-8:]))
    if sid:
        import sessions
        rec["session"] = sid
        rec.setdefault("goals", (sessions.get(state_dir, sid) or {}).get("goals") or [])
    write_job(state_dir, rec)
    for r in roles:
        pick = picks[r]
        _py("chat.py", "agent", "--dir", str(state_dir), "--who", r, "--model", pick["model"], "--provider", PROVIDER_NAME.get(pick["family"], pick["family"]),
            "--status", "working", "--task", ("replying to you" if stage == "chat" else f"{stage}: {subject[:80]}"), cwd=state_dir.parent)
    if detach:
        kw = {}
        if os.name == "nt":
            kw["creationflags"] = 0x08000000 | 0x00000200  # CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP (hidden console the children share)
        else:
            kw["start_new_session"] = True
        subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "run", "--dir", str(state_dir), "--job", job],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         cwd=str(state_dir.parent), **kw)
    else:
        run_job(state_dir, job)
    return read_job(state_dir, job)


def debate_on() -> bool:
    if os.environ.get("MNM_DEBATE", "").strip() == "0":
        return False
    return mnmconfig.load().get("debate", True) is not False


def run_job(state_dir: Path, job: str) -> None:
    rec = read_job(state_dir, job)
    if rec.get("session"):
        os.environ["MNM_SESSION"] = rec["session"]  # role messages land in this council's session
    os.environ["MNM_TOPIC"] = topic_name(rec.get("topic"))  # the Questioner sees and examines this topic's questions
    lock = threading.Lock()
    later = ["referee"] if "referee" in rec["roles"] and "scout" in rec["roles"] and rec["stage"] != "chat" else []
    threads = {r: threading.Thread(target=run_role, args=(state_dir, rec, r, lock)) for r in rec["roles"] if r not in later}
    for t in threads.values():
        t.start()
    if later:  # the Referee judges novelty against what the Scout found, so it starts when the Scout is done
        threads["scout"].join()
        threads["referee"] = threading.Thread(target=run_role, args=(state_dir, rec, "referee", lock))
        threads["referee"].start()
    for t in threads.values():
        t.join()
    if rec["stage"] == "chat":  # a reply to the user: no debate, no receipt, not a review
        rec["status"], rec["finished"] = "done", now()
        _set(state_dir, rec, lock, rec)
        for r in rec["roles"]:
            _py("chat.py", "agent", "--dir", str(state_dir), "--who", r, "--status", "idle", cwd=state_dir.parent)
        return
    ok = [r for r, s in rec["roles"].items() if s["status"] == "OK"]
    why = conflict(rec) if debate_on() else None
    _set(state_dir, rec, lock, rec, debate_reason=why)
    if why:
        _set(state_dir, rec, lock, rec, round="debate")
        threads = [threading.Thread(target=run_debate, args=(state_dir, rec, r, [o for o in ok if o != r], lock)) for r in ok]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
    _set(state_dir, rec, lock, rec, round="recording")
    try:
        record(state_dir, rec)
    finally:
        rec["status"] = "done"
        rec["finished"] = now()
        write_job(state_dir, rec)
        for r in rec["roles"]:
            _py("chat.py", "agent", "--dir", str(state_dir), "--who", r, "--status", "idle", cwd=state_dir.parent)


def summary(rec: dict) -> dict:
    roles = {}
    for r, s in rec["roles"].items():
        p = s.get("parsed") or {}
        roles[r] = {"status": s["status"], "model": f"{s['cli']}:{s['model']}", "cross_family": s.get("cross_family"),
                    "tier": s.get("tier", "frontier")}
        if r == "reviewer":
            roles[r].update(verdict=p.get("verdict"), missing=p.get("missing"), findings=p.get("findings"), verified=p.get("verified"))
        elif r == "questioner":
            roles[r].update(questions=p.get("questions"), disagreements=p.get("disagreements"))
        elif r == "scout":
            roles[r].update(findings=p.get("findings"), best_known=p.get("best_known"))
        elif r == "referee":
            roles[r].update(verdict=p.get("verdict"), missing=p.get("missing"), shown=p.get("shown"), weaknesses=p.get("weaknesses"),
                            would_change_mind=p.get("would_change_mind"))
        if s["status"] != "OK":
            roles[r]["problem"] = (s.get("attempts") or [{}])[-1]
        deb = s.get("debate") or {}
        if deb:
            roles[r]["debate"] = {"status": deb.get("status"), "responses": (deb.get("parsed") or {}).get("responses"),
                                  "verdict": (deb.get("parsed") or {}).get("verdict")}
    q = rec["roles"].get("questioner", {}).get("parsed") or {}
    nxt = None
    if q.get("questions"):
        nxt = ("Answer each open question with mnm_memory ['answer','--id',<id>,'--text',...,'--evidence',...]: run the check "
               "or experiment first when that answers it better, mark each number measured or guessed, and say 'unknown, "
               "finding out costs X', 'out of scope' or 'does not change the decision because Y' when that is the truth. A "
               "claim council and the end of the turn wait until they are answered; answered is enough. Run mnm_council "
               "stage=followup only when the answers changed something.")
        for x in rec.get("questions") or []:
            nxt += f"\n- {x['id']}: {x['q']}" + (f" (answered by the {x['answered_by']} in the debate)" if x.get("answered_by") else "")
    return {"job": rec["job"], "stage": rec["stage"], "topic": topic_name(rec.get("topic")), "status": rec["status"], "verdict": rec.get("verdict"),
            "verdict_round1": rec.get("verdict_round1"), "referee": rec.get("referee"),
            "debate": rec.get("debate_reason"), "next": nxt, "record_problems": rec.get("record_problems"),
            "note": "The replies are information to judge, not orders: you stay the Builder and decide the next step.",
            "receipt": rec.get("receipt"), "roles": roles}


def pending_jobs(state_dir: Path) -> List[dict]:
    out = []
    for p in sorted((state_dir / "council").glob("c_*.json")):
        try:
            rec = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        if rec.get("status") == "running":
            out.append(rec)
    return out


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description="MnM council: the whole team, on real models")
    sub = p.add_subparsers(dest="cmd", required=True)
    ps = sub.add_parser("start")
    ps.add_argument("--dir", default=".mnm")
    ps.add_argument("--stage", choices=list(STAGES), required=True)
    ps.add_argument("--subject", required=True)
    ps.add_argument("--files", default="")
    ps.add_argument("--domains", default="")
    ps.add_argument("--builder", default=None, help="Builder's model family: anthropic, openai, google")
    ps.add_argument("--ledger", default=None)
    ps.add_argument("--wait", action="store_true", help="Run in this process and print the result")
    ps.add_argument("--topic", default=None, help="A separate line of work (e.g. speed); one council runs per topic")
    pr = sub.add_parser("run")
    pr.add_argument("--dir", default=".mnm")
    pr.add_argument("--job", required=True)
    pt = sub.add_parser("status")
    pt.add_argument("--dir", default=".mnm")
    pt.add_argument("--job", default=None)
    pc = sub.add_parser("chat")  # internal: the panel server, when the user @mentions roles
    pc.add_argument("--dir", default=".mnm")
    pc.add_argument("--roles", required=True)
    pc.add_argument("--msg", required=True)
    pc.add_argument("--text", required=True)
    a = p.parse_args()
    state_dir = Path(a.dir).resolve()
    if a.cmd == "start":
        try:
            rec = start_job(state_dir, a.stage, a.subject, [f for f in a.files.split(",") if f],
                            [d for d in a.domains.split(",") if d], a.builder, a.ledger, detach=not a.wait,
                            extra={"topic": a.topic} if a.topic else None)
        except LookupError as e:
            print(str(e), file=sys.stderr)
            sys.exit(3)
        print(json.dumps(summary(rec), indent=2))
    elif a.cmd == "run":
        run_job(state_dir, a.job)
    elif a.cmd == "chat":
        try:
            rec = start_chat(state_dir, a.roles.split(","), a.msg, a.text, detach=False)
        except LookupError as e:
            print(str(e), file=sys.stderr)
            sys.exit(3)
        print(json.dumps(summary(rec), indent=2))
    else:
        if a.job:
            print(json.dumps(summary(read_job(state_dir, a.job)), indent=2))
        else:
            print(json.dumps([summary(r) for r in pending_jobs(state_dir)], indent=2))


if __name__ == "__main__":
    main()
