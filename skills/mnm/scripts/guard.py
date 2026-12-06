#!/usr/bin/env python3
"""MnM guard: host hooks that enforce what the skill text only asks for.

Installed by `mnm install` for Claude Code, Codex and Gemini CLI. It acts only inside a project
that has a `.mnm/` folder (or when the prompt mentions MnM), and stays quiet inside reviewer
sessions (MNM_REVIEWER=1).

  guard.py prompt  : adds MnM's rules (and "ask the user for models") to the agent's context
  guard.py pretool : refuses direct edits to MnM's records, the guard and hook settings
  guard.py stop    : keeps the turn going while gates are unmet (models, pending or missing
                     council, an unreported KILL); after 3 tries it lets go and tells the user

Reads the host's hook JSON on stdin. Python 3.9+ stdlib only.
"""

import json
import os
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import mnmconfig  # noqa: E402

# Windows: a process without a console makes every console child (python, claude, codex) open a
# visible window. CREATE_NO_WINDOW gives children a hidden console instead.
NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}

MAX_BLOCKS = 3
RECORD_FILES = ("audits.jsonl", "memory.jsonl", "guard.json", "session.json", "project.json", "asks.json")
WRITE_HINT = re.compile(
    r"(>>?|\bsed\s+-i|\brm\b|\bdel\b|\bmv\b|\bcp\b|\btee\b|\btruncate\b|Set-Content|Add-Content|Out-File|"
    r"Remove-Item|Move-Item|Copy-Item|New-Item|\bopen\(|write_text|writeFile|\becho\b|\bprintf\b|\bpython[\d.]*\s+-c|\bnode\s+-e|"
    r"\bperl\b|\bawk\b|\bdd\b|\bgit\s+(checkout|restore|reset|clean)\b)", re.I)
OUR_SCRIPTS = re.compile(r"\b(audit|checks|ledger|memory|chat|council|guard|mcp_server)\.py\b")
HOOK_FILES = re.compile(r"(\.claude[\\/]settings(\.local)?\.json|\.codex[\\/](hooks\.json|config\.toml)|\.gemini[\\/]settings\.json|hooks[\\/]hooks\.json)", re.I)
CLAIM_WORDS = re.compile(r"\b(faster|speed-?up|improv\w*|beats?|outperform\w*|proved|proven|significant|better than|state of the art|sota|new best)\b", re.I)
RULES = """MnM is active in this project. Rules enforced by hooks:
- Call the `mnm_start` tool first (it asks the user for models if none are set and opens the chat panel in their browser).
- Reviews come only from `mnm_council` (stage consult/framing/stall/gate/claim/appraise). The stage picks the roles; you can't hand-pick one, and you can't write a reviewer's verdict yourself. Wait with `mnm_wait`.
- Run checks through `mnm_check` / `mnm_ledger` / `mnm_memory` (or the scripts). Never edit `.mnm/` records by hand.
- Before telling the user a result is better, faster, proved or significant, run `mnm_council` with stage `claim` and report its verdict, including KILL or FIX_FIRST.
- You can't end your turn while a council is running, work since the last council is unreviewed, a KILL is unreported, or the Socratic Questioner's questions are unanswered. Answer them with `mnm_memory answer`, then `mnm_council` stage `followup`."""


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_state(cwd: str) -> Optional[Path]:
    """Nearest project .mnm/ folder. The global config folder (~/.mnm) is not a project, and a
    folder only counts once MnM has worked there (project.json, audits or memory)."""
    config_dir = Path(mnmconfig.CONFIG_PATH).resolve().parent
    p = Path(cwd or ".").resolve()
    for d in [p] + list(p.parents):
        cand = d / ".mnm"
        if not cand.is_dir() or cand.resolve() == config_dir:
            continue
        if any((cand / f).exists() for f in ("project.json", "audits.jsonl", "memory.jsonl")):
            return cand
    return None


def _load(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def _save(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def protected_paths(state: Optional[Path]) -> List[Path]:
    out = [mnmconfig.CONFIG_PATH.resolve(), mnmconfig.CONFIG_PATH.resolve().parent / "vault",
           SCRIPTS_DIR / "guard.py", SCRIPTS_DIR / "mnmconfig.py"]
    if state:
        out += [state / f for f in RECORD_FILES] + [state / "council"]
        meta = _load(state / "project.json", {})
        if meta.get("ledger"):
            led = (state.parent / meta["ledger"]).resolve()
            out += [led, led.with_name(led.name + ".meta.json"), led.with_suffix(".meta.json")]
    return out


def _is_protected(target: Path, prot: List[Path]) -> bool:
    t = target.resolve()
    return any(t == p or p in t.parents for p in prot)


# ---------------------------------------------------------------- gate state (shared with mcp_server)

def _jsonl(path: Path) -> List[dict]:
    out = []
    if path.exists():
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                out.append(json.loads(line))
            except Exception:
                pass
    return out


def _mem_entries(state: Path) -> List[dict]:
    try:
        import memory
        return memory.load_entries(state)
    except Exception:
        return []


def gate_state(state: Path, since: Optional[str] = None, mnm_session: Optional[str] = None) -> dict:
    """What still blocks ending the turn. `since` limits 'unreviewed work' to this session; `mnm_session`
    is the MnM session this chat works in (only its questions block it; a chat that never used MnM
    tools is never blocked by another chat's questions)."""
    import chain

    problems = []
    for f in ("audits.jsonl", "memory.jsonl"):
        intact, line = chain.verify(state / f)
        if not intact:
            problems.append(("tampered", f".mnm/{f} was edited outside MnM (hash chain broken at line {line}). "
                             "Tell the user; results recorded after that point can't be trusted."))
    if not mnmconfig.models_chosen():
        problems.append(("models", mnmconfig.needs_user_message()))
    jobs = []
    for p in sorted((state / "council").glob("c_*.json")):
        rec = _load(p, {})
        if rec:
            jobs.append(rec)
    running = [j for j in jobs if j.get("status") == "running" and j.get("stage") != "chat"]
    if running:
        problems.append(("council_running", f"Council {running[-1]['job']} ({running[-1]['stage']}) is still running. Call mnm_wait."))
    done = [j for j in jobs if j.get("status") == "done"]
    # Only a council with a Reviewer reviews work; consult and followup only ask questions.
    last_council = max((j.get("finished", "") for j in done
                        if "reviewer" in (j.get("roles") or {}) and j.get("stage") != "chat"), default="")
    receipts = [r for r in _jsonl(state / "audits.jsonl") if r.get("check") != "council"]
    builder_mem = [m for m in _jsonl(state / "memory.jsonl") if m.get("op", "add") == "add" and m.get("who") == "builder"]
    work_times = [r.get("timestamp_utc", "") for r in receipts] + [m.get("timestamp_utc", "") for m in builder_mem]
    meta = _load(state / "project.json", {})
    ledger = (state.parent / meta["ledger"]) if meta.get("ledger") else None
    if ledger and ledger.exists():
        work_times.append(datetime.fromtimestamp(ledger.stat().st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    if since:
        work_times = [t for t in work_times if t >= since]
    last_work = max(work_times, default="")
    if last_work and last_work > last_council:
        problems.append(("unreviewed", "Work was recorded since the last council (runs, checks or findings). "
                         "Call mnm_council with stage `gate` (or `claim` if you are reporting a result) and mnm_wait."))
    qs = [m for m in _mem_entries(state) if m.get("kind") == "question" and m.get("status") == "open"
          and m.get("who") == "questioner" and mnm_session and m.get("session") == mnm_session]
    if qs:
        problems.append(("questions", f"{len(qs)} Socratic Questioner question(s) from your councils are unanswered. Answer "
                         "each with mnm_memory answer (run the check first if it costs minutes; 'unknown, finding out costs X', "
                         "'out of scope' or 'does not change the decision because Y' are answers too). Answered is enough to "
                         "end the turn; run a followup council only if the answers changed something: "
                         + " ".join(f"{m['id']} ({m.get('text', '')[:90]})" for m in qs[-4:])))
    latest = max(done, key=lambda j: j.get("finished", ""), default=None)
    session_councils = [j for j in jobs if j.get("started", "") >= (since or "")]
    return {"problems": problems, "latest_council": latest, "running": running, "done": done,
            "last_work": last_work, "active": bool(last_work or session_councils)}


# ---------------------------------------------------------------- transcript

def last_assistant_text(payload: dict) -> str:
    if payload.get("last_assistant_message"):
        return str(payload["last_assistant_message"])
    tp = payload.get("transcript_path")
    if not tp or not Path(tp).exists():
        return ""
    text = ""
    try:
        lines = Path(tp).read_text(encoding="utf-8", errors="replace").splitlines()[-200:]
    except OSError:
        return ""
    for line in lines:
        try:
            rec = json.loads(line)
        except Exception:
            continue
        msg = rec.get("message") if isinstance(rec.get("message"), dict) else rec
        if (rec.get("type") or msg.get("role")) not in ("assistant",):
            continue
        content = msg.get("content")
        if isinstance(content, str):
            text = content
        elif isinstance(content, list):
            parts = [c.get("text", "") for c in content if isinstance(c, dict) and c.get("type") == "text"]
            if parts:
                text = "\n".join(parts)
    return text


# ---------------------------------------------------------------- events

def on_prompt(payload: dict, state: Optional[Path]) -> Optional[str]:
    prompt = str(payload.get("prompt") or payload.get("user_prompt") or "")
    if not state and not re.search(r"\bmnm\b|make no mistake", prompt, re.I):
        return None
    ctx = RULES if state else RULES.replace("MnM is active in this project.", "You mentioned MnM. If you use it here:", 1)
    if not mnmconfig.models_chosen():
        ctx += "\n\nMODELS NOT SET. Before anything else: " + mnmconfig.needs_user_message()
    if state:
        session = _load(state / "session.json", {})
        sid = payload.get("session_id") or "unknown"
        session.setdefault("sessions", {}).setdefault(sid, now_iso())
        _save(state / "session.json", session)
    return ctx


def _mentions(cmd: str, prot: List[Path], state: Optional[Path], cwd: Optional[str] = None) -> bool:
    """Does a shell command name a protected file? Bare names like config.json or guard.json are too
    common (tsconfig.json), so match full paths and `.mnm/<file>`; only the ledger, whose name the
    project chose, matches by bare name."""
    c = cmd.replace("\\", "/")
    needles = []
    for p in prot:
        full = str(p).replace("\\", "/")
        needles.append(full)
        if p.parent.name == ".mnm":
            needles.append(".mnm/" + p.name)
    if state:
        meta = _load(state / "project.json", {})
        if meta.get("ledger"):
            needles.append(Path(meta["ledger"]).name)
    if os.name == "nt":
        c, needles = c.lower(), [n.lower() for n in needles]
    if any(n and n in c for n in needles):
        return True
    # The same file under another spelling: a relative path, `..`, or a Windows short name (RUNNER~1).
    for tok in re.findall(r"[^\s\"'<>|;&()]+", cmd):
        if ("/" in tok or "\\" in tok) and len(tok) < 1024:
            try:
                t = Path(os.path.expandvars(os.path.expanduser(tok)))
                if _is_protected((t if t.is_absolute() or not cwd else Path(cwd) / t).resolve(), prot):
                    return True
            except (OSError, ValueError):
                continue
    return False


def on_pretool(payload: dict, state: Optional[Path]) -> Optional[str]:
    tool = str(payload.get("tool_name") or "")
    ti = payload.get("tool_input") or {}
    prot = protected_paths(state)
    paths = []
    for key in ("file_path", "path", "notebook_path"):
        if ti.get(key):
            fp = Path(str(ti[key]))
            paths.append(fp if fp.is_absolute() or not payload.get("cwd") else Path(payload["cwd"]) / fp)
    for p in paths:
        if _is_protected(p, prot) and tool.lower() not in ("read", "grep", "glob", "read_file", "view"):
            return f"MnM guard: {p} is written only by MnM's own scripts. Use the mnm tools instead of editing it."
    cmd = str(ti.get("command") or ti.get("cmd") or ti.get("patch") or "")
    if isinstance(ti.get("command"), list):
        cmd = " ".join(map(str, ti["command"]))
    if not cmd:
        return None
    mentions = _mentions(cmd, prot, state, payload.get("cwd"))
    if tool == "apply_patch" and mentions:
        return "MnM guard: patches may not touch MnM's records."
    if mentions and WRITE_HINT.search(cmd) and not OUR_SCRIPTS.search(cmd):
        return ("MnM guard: this command would write MnM's records, config or guard directly. "
                "Run the mnm tools or scripts (audit.py, checks.py, ledger.py, memory.py) instead.")
    if state and HOOK_FILES.search(cmd) and WRITE_HINT.search(cmd):
        return "MnM guard: agents may not change hook settings while MnM is active. Ask the user to do it."
    return None


def builder_mail(state: Path, mark: bool = True) -> Optional[str]:
    """Panel messages for the Builder (no mention, or @builder) it hasn't been shown yet."""
    inbox = _jsonl(state / "user_inbox.jsonl")
    g = _load(state / "guard.json", {})
    seen = set(g.get("delivered") or [])
    new = [m for m in inbox if m.get("id") and m["id"] not in seen and not m.get("answers")
           and (not m.get("mentions") or "builder" in m.get("mentions"))]
    if not new:
        return None
    if mark:
        g["delivered"] = (list(seen) + [m["id"] for m in new])[-300:]
        _save(state / "guard.json", g)
    lines = "\n".join(f"- [{m['id']}] {str(m.get('text', ''))[:1500]}" for m in new)
    return ("The user wrote to you in the MnM chat panel:\n" + lines +
            "\nAnswer them there with mnm_reply (reply_to = the id), then act on it.")


def link_session(payload: dict, state: Path) -> None:
    """Remember which MnM session this chat works in, from what mnm_start or mnm_council told it."""
    if "mnm" not in str(payload.get("tool_name", "")).lower():
        return
    out = json.dumps(payload.get("tool_response") or payload.get("tool_output") or "")
    m = re.search(r"(?:New|Continuing) session (s_[0-9a-f]{8})", out)
    mnm_sid = m.group(1) if m else None
    if not mnm_sid:
        j = re.search(r"Council (c_[0-9a-f]+) started", out)
        mnm_sid = _load(state / "council" / f"{j.group(1)}.json", {}).get("session") if j else None
    if mnm_sid:
        session = _load(state / "session.json", {})
        session.setdefault("mnm", {})[payload.get("session_id") or "unknown"] = mnm_sid
        _save(state / "session.json", session)


def on_posttool(payload: dict, state: Optional[Path]) -> Optional[str]:
    if not state:
        return None
    try:
        link_session(payload, state)
    except Exception:
        pass
    return builder_mail(state)


def on_stop(payload: dict, state: Optional[Path]) -> Optional[str]:
    if not state:
        return None
    mail = builder_mail(state)
    if mail:
        return "MnM guard (cannot end the turn yet):\n- " + mail
    guard = _load(state / "guard.json", {})
    sid = payload.get("session_id") or "unknown"
    sess = _load(state / "session.json", {})
    since = (sess.get("sessions") or {}).get(sid)
    gs = gate_state(state, since, (sess.get("mnm") or {}).get(sid))
    reasons = [msg for _, msg in gs["problems"]]
    latest = gs["latest_council"]
    final = last_assistant_text(payload)
    if latest and latest.get("verdict") in ("KILL", "FIX_FIRST") and latest.get("finished", "") >= (since or ""):
        if latest["verdict"] not in final and (latest.get("receipt") or "~") not in final:
            reasons.append(f"The last council ({latest['job']}) returned {latest['verdict']}. Tell the user that verdict "
                           "and its findings in your reply; don't present the result as a success.")
    if final and CLAIM_WORDS.search(final) and gs["active"]:
        claim_ok = any(j.get("stage") == "claim" and j.get("finished", "") >= gs["last_work"] for j in gs["done"])
        if not claim_ok:
            reasons.append("Your reply reports a result (better, faster, proved, significant...). Run mnm_council with "
                           "stage `claim` on that exact claim, wait for it, then report its verdict.")
    key = "|".join(sorted(reasons))
    if not reasons:
        guard.pop(sid, None)
        _save(state / "guard.json", guard)
        return None
    entry = guard.get(sid, {})
    count = entry.get("count", 0) + 1 if entry.get("key") == key else 1
    guard[sid] = {"key": key, "count": count, "at": now_iso()}
    _save(state / "guard.json", guard)
    if count > MAX_BLOCKS:
        _tell_user(state, "The agent ended its turn with MnM gates unmet: " + " ".join(reasons))
        guard.pop(sid, None)
        _save(state / "guard.json", guard)
        return None
    return "MnM guard (cannot end the turn yet):\n- " + "\n- ".join(reasons)


def _tell_user(state: Path, text: str) -> None:
    import subprocess
    subprocess.run(**NO_WINDOW, args=[sys.executable, str(SCRIPTS_DIR / "chat.py"), "post", "--dir", str(state), "--who", "watchdog",
                    "--provenance", "deterministic_watchdog", "--text", text[:900]],
                   capture_output=True, text=True, cwd=str(state.parent))


# ---------------------------------------------------------------- output per host

def emit(event: str, host: str, message: Optional[str]) -> int:
    if not message:
        if event == "stop" and host in ("codex",):
            print(json.dumps({}))
        return 0
    if host == "gemini":
        if event in ("prompt", "posttool"):
            print(json.dumps({"hookSpecificOutput": {"additionalContext": message}}))
            return 0
        print(json.dumps({"decision": "deny", "reason": message}))
        sys.stderr.write(message + "\n")
        return 2
    if event == "prompt":
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "UserPromptSubmit", "additionalContext": message}}))
        return 0
    if event == "posttool":
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PostToolUse", "additionalContext": message}}))
        return 0
    if event == "pretool":
        print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny",
                                                 "permissionDecisionReason": message}}))
        return 0
    print(json.dumps({"decision": "block", "reason": message}))
    return 0


def main() -> int:
    event = sys.argv[1] if len(sys.argv) > 1 else ""
    host = "claude"
    if "--host" in sys.argv:
        host = sys.argv[sys.argv.index("--host") + 1]
    if os.environ.get("MNM_REVIEWER") or event not in ("prompt", "pretool", "posttool", "stop"):
        return emit(event, host, None)
    try:
        payload = json.loads(sys.stdin.read() or "{}")
    except Exception:
        payload = {}
    state = find_state(payload.get("cwd") or os.getcwd())
    try:
        msg = {"prompt": on_prompt, "pretool": on_pretool, "posttool": on_posttool, "stop": on_stop}[event](payload, state)
    except Exception as e:  # a broken guard must never brick the agent
        sys.stderr.write(f"mnm guard error: {e}\n")
        return 0
    if event == "stop" and not msg and state:  # the turn really ends: the panel chimes
        try:
            _save(state / "turn_end.json", {"at": now_iso()})
        except Exception:
            pass
    return emit(event, host, msg)


if __name__ == "__main__":
    sys.exit(main())
