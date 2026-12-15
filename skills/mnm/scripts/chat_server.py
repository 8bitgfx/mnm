#!/usr/bin/env python3
"""MnM (Make No Mistake) local console: the team's chat and run ledger in one side panel.

Zero external dependencies. Serves one HTML page plus a small JSON API:
- GET  /api/state         messages, members, live agent telemetry, typing, ledger
- POST /api/user-message  a message from the user (lands in user_inbox.jsonl)
- GET  /api/council?job=  one council job: every role's structured reply, debate, rejected attempts
- POST /api/answer        the user's answer to an ask card (needs the session token)
- POST /api/shutdown      stop the server (needs the session token)
Each sender is shown by role with its model provider's logo. Watchdog alarms are
posted by ledger.py and cost no tokens.
"""

import argparse
import json
import jsonl  # locked appends: council roles post in parallel
import os
import re
import secrets
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from ledger import read_rows, select_champions
import asks as asks_mod
import hashlib
import sessions

BUILD = hashlib.sha1(Path(__file__).read_bytes()).hexdigest()[:12]  # chat.py replaces a panel running older code

JOB_RE = re.compile(r"^c_[0-9a-f]{6,20}$")


def council_live(state_dir: Path, sid: Optional[str] = "*") -> list:
    """The session's last 20 councils, each as a compact summary for the panel's cards (no bulky replies)."""
    out = []
    d = state_dir / "council"
    if not d.is_dir():
        return out
    recs = []
    for f in sorted(d.glob("c_*.json"), key=lambda x: x.stat().st_mtime):
        try:
            rec = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        if sid == "*" or sessions.belongs(rec, sid):
            recs.append(rec)
    for rec in recs[-20:]:
        roles = {}
        for r, sl in (rec.get("roles") or {}).items():
            deb = sl.get("debate") or {}
            live = deb if deb and deb.get("status") == "running" else sl
            roles[r] = {"status": sl.get("status"), "phase": live.get("phase"), "since": live.get("phase_started"),
                        "attempt": live.get("attempt"), "model": sl.get("model"), "debate": deb.get("status"),
                        "rejected_for": live.get("rejected_for"), "msg_id": sl.get("msg_id"),
                        "sum": role_summary(r, sl)}
        out.append({"job": rec.get("job"), "stage": rec.get("stage"), "topic": rec.get("topic") or "main", "status": rec.get("status"),
                    "round": rec.get("round") or "first", "started": rec.get("started"), "finished": rec.get("finished"),
                    "verdict": rec.get("verdict"), "verdict_round1": rec.get("verdict_round1"),
                    "referee": rec.get("referee"), "referee_round1": rec.get("referee_round1"),
                    "debate_reason": rec.get("debate_reason"), "roles": roles,
                    "edges": [{"from": r, "to": x.get("to"), "stance": x.get("stance"), "about": str(x.get("about", ""))[:80]}
                              for r, sl in (rec.get("roles") or {}).items()
                              for x in (((sl.get("debate") or {}).get("parsed") or {}).get("responses") or [])
                              if isinstance(x, dict) and (sl.get("debate") or {}).get("status") == "OK"]})
    return out


def role_summary(role: str, sl: dict) -> dict:
    """What a card needs from one role's reply: verdicts, counts, the Referee's checklist, a chart."""
    p = sl.get("parsed") or {}
    dp = (sl.get("debate") or {}).get("parsed") or {}
    s = {"chart": p.get("chart") if isinstance(p.get("chart"), dict) else None}
    if role == "reviewer":
        f = [x for x in p.get("findings") or [] if isinstance(x, dict)]
        s.update(verdict=p.get("verdict"), after=dp.get("verdict"), findings=len(f),
                 critical=sum(1 for x in f if x.get("severity") == "critical"))
    elif role == "referee":
        s.update(verdict=p.get("verdict"), after=dp.get("verdict"), shown=p.get("shown"),
                 checked=[{"kind": c.get("kind"), "status": c.get("status")} for c in p.get("checked") or [] if isinstance(c, dict)],
                 weaknesses=len(p.get("weaknesses") or []))
    elif role == "questioner":
        s.update(questions=len(p.get("questions") or []), contradictions=len(p.get("disagreements") or []),
                 settled=sum(1 for x in p.get("examined") or [] if isinstance(x, dict) and x.get("action") == "settled"))
    elif role == "scout":
        f = [x for x in p.get("findings") or [] if isinstance(x, dict)]
        s.update(sources=len(f), exists=sum(1 for x in f if x.get("status") == "EXISTS"),
                 partial=sum(1 for x in f if x.get("status") == "PARTIAL"))
    return s


def question_tree(state_dir: Path, sid: Optional[str] = "*") -> list:
    """The Socratic loop as data: questions with parent links, answers and status (newest 80)."""
    try:
        import memory
        entries = memory.load_entries(state_dir)
    except Exception:
        return []
    qs = [e for e in entries if e.get("kind") == "question" and (sid == "*" or sessions.belongs(e, sid))][-80:]
    return [{"id": e.get("id"), "text": e.get("text", ""), "parent": e.get("parent") or None,
             "status": e.get("status") or "open", "answer": e.get("answer", ""), "evidence": e.get("answer_evidence", ""),
             "resolution": e.get("resolution", ""), "at": e.get("timestamp_utc", ""),
             "by": e.get("answered_by") or "", "level": next((t[6:] for t in e.get("tags") or [] if t.startswith("level:")), "")} for e in qs]


def start_replies(state_dir: Path, msg: dict) -> None:
    """@scout / @reviewer / @questioner / @referee answer on their own, on the user's models."""
    env = {k: v for k, v in os.environ.items() if k != "MNM_SESSION"}
    if msg.get("session"):
        env["MNM_SESSION"] = msg["session"]
    _start_replies(state_dir, msg, env)


def _start_replies(state_dir: Path, msg: dict, env: dict) -> None:
    """@scout / @reviewer / @questioner / @referee answer on their own, on the user's models."""
    roles = [r for r in (msg.get("mentions") or []) if r in ("scout", "reviewer", "questioner", "referee")]
    if not roles:
        return
    import mnmconfig
    if not mnmconfig.models_chosen():
        if not any(a.get("kind") == "models" and a.get("status") == "open" for a in asks_mod.load(state_dir).values()):
            asks_mod.create(state_dir, "models", "Pick the models the team runs on, best first, and they will answer you.")
        return
    kw = {"creationflags": 0x08000000 | 0x00000200} if os.name == "nt" else {"start_new_session": True}  # hidden console
    subprocess.Popen([sys.executable, str(SCRIPTS_DIR / "council.py"), "chat", "--dir", str(state_dir),
                      "--roles", ",".join(roles), "--msg", msg["id"], "--text", msg["text"]],
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     cwd=str(state_dir.parent), env=env, **kw)


def council_detail(state_dir: Path, job: str) -> Optional[dict]:
    if not JOB_RE.match(job or ""):
        return None
    try:
        rec = json.loads((state_dir / "council" / f"{job}.json").read_text(encoding="utf-8"))
    except Exception:
        return None
    for sl in (rec.get("roles") or {}).values():
        for a in sl.get("attempts") or []:
            a.pop("trace", None)
        for a in (sl.get("debate") or {}).get("attempts") or []:
            a.pop("trace", None)
    return rec

SKILL_DIR = SCRIPTS_DIR.parent
ROLES = ("builder", "scout", "reviewer", "questioner", "referee")

MEMBERS = {
    "builder": {
        "id": "builder",
        "name": "Builder",
        "role": "Writes the code, runs experiments, logs every run.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Running the next experiment",
    },
    "scout": {
        "id": "scout",
        "name": "Scout",
        "role": "Finds papers, repos and libraries that already solve the problem.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Searching prior art",
    },
    "reviewer": {
        "id": "reviewer",
        "name": "Reviewer",
        "role": "Reads code and math for leaks, unfair baselines and bugs.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Reviewing the latest checkpoint",
    },
    "questioner": {
        "id": "questioner",
        "name": "Socratic Questioner",
        "role": "Socratic method: draws out what a claim really commits you to, until a contradiction or a tested answer. Never proposes fixes.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Questioning the latest claim",
    },
    "referee": {
        "id": "referee",
        "name": "Referee",
        "role": "Hostile peer review: swapped goals, weak comparisons, success theater, overclaims, useless work.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Refereeing the latest claim",
    },
    "watchdog": {
        "id": "watchdog",
        "name": "Watchdog",
        "role": "Ledger alarms from ledger.py. No model, no tokens.",
        "default_model": "",
        "default_provider": "",
        "default_task": "Checking every logged run",
    },
    "user": {
        "id": "user",
        "name": "You",
        "role": "Directs the team.",
        "default_model": "",
        "default_provider": "",
        "default_task": "",
    },
}

MENTION_RE = re.compile(r"@(" + "|".join(ROLES) + r")\b", re.I)

HTML_PAGE = r"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>MnM: Make No Mistake</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css" crossorigin="anonymous" />
<script defer id="katexJs" src="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.js" crossorigin="anonymous"></script>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" />
<style>
  :root {
    --bg: #0e0f11;
    --raised: #131417;
    --overlay: #1a1b1f;
    --hover: rgba(255, 255, 255, 0.035);
    --active: rgba(255, 255, 255, 0.07);
    --text: #e8e9ec;
    --body: #cdd0d6;
    --muted: #8b8f98;
    --faint: #5f636b;
    --line: rgba(255, 255, 255, 0.07);
    --line-strong: rgba(255, 255, 255, 0.12);
    --accent: #5294ff;
    --accent-soft: rgba(82, 148, 255, 0.15);
    --good: #4cb782;
    --warn: #e2a63f;
    --bad: #eb5e55;
    --shadow: 0 10px 30px rgba(0, 0, 0, 0.45), 0 1px 2px rgba(0, 0, 0, 0.3);
    --sans: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    --mono: "JetBrains Mono", ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace;
    --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
    --side-w: 360px;
    --c-key: #6aa5ff; --c-str: #7ccf9c; --c-num: #e8b05c; --c-fn: #e8e9ec;
  }
  [data-theme="light"] {
    --bg: #ffffff;
    --raised: #f7f7f8;
    --overlay: #ffffff;
    --hover: rgba(0, 0, 0, 0.03);
    --active: rgba(0, 0, 0, 0.06);
    --text: #17181b;
    --body: #34373d;
    --muted: #6a6e76;
    --faint: #9a9da4;
    --line: rgba(0, 0, 0, 0.075);
    --line-strong: rgba(0, 0, 0, 0.13);
    --accent: #1a5fc7;
    --accent-soft: rgba(26, 95, 199, 0.10);
    --good: #1d8a52;
    --warn: #a0680b;
    --bad: #c93a30;
    --shadow: 0 10px 30px rgba(15, 20, 30, 0.12), 0 1px 2px rgba(15, 20, 30, 0.08);
    --c-key: #1f5fc4; --c-str: #1f7a4a; --c-num: #9a5b00; --c-fn: #17181b;
  }

  * { box-sizing: border-box; }
  html, body {
    margin: 0; height: 100%; overflow: hidden;
    font: 14px/1.5 var(--sans); font-feature-settings: "cv11";
    background: var(--bg); color: var(--text); -webkit-font-smoothing: antialiased;
  }
  ::selection { background: var(--accent-soft); }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  button { font: inherit; color: inherit; }
  svg { display: block; }
  .mono { font-family: var(--mono); font-size: 0.86em; letter-spacing: -0.01em; }
  .rule-keep { --rule: var(--good); }
  .rule-open { --rule: var(--warn); }
  .rule-revert { --rule: var(--bad); }
  .rule-none { --rule: var(--faint); }

  /* ---------- Shell ---------- */
  .app { display: flex; height: 100vh; height: 100dvh; }
  .main { flex: 1; min-width: 0; display: flex; flex-direction: column; position: relative; }
  .col { width: 100%; max-width: 760px; margin: 0 auto; padding: 0 24px; }

  .top { flex-shrink: 0; height: 56px; display: flex; align-items: center; gap: 4px; padding: 0 10px 0 24px; border-bottom: 1px solid var(--line); }
  .ttl { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 10px; }
  .ttl h1 { margin: 0; font-size: 15px; font-weight: 600; letter-spacing: -0.01em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ttl .sub { font-size: 12.5px; color: var(--muted); white-space: nowrap; }
  .ttlbtn { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; max-width: 100%; min-width: 0; white-space: nowrap; border-radius: 6px; }
  .ttlbtn .tt { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .ttlbtn::after { content: ""; flex: 0 0 auto; width: 6px; height: 6px; margin-top: -3px; border-right: 1.5px solid var(--muted); border-bottom: 1.5px solid var(--muted); transform: rotate(45deg); }
  .ttlbtn:hover::after { border-color: var(--text); }
  .ttlbtn:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
  .sess { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
  .sess button { all: unset; box-sizing: border-box; cursor: pointer; display: grid; gap: 2px; width: 100%; padding: 10px 12px; border-radius: 8px; }
  .sess button:hover { background: var(--overlay); }
  .sess button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .sess .st { font-size: 13.5px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sess .sm { font-size: 12px; color: var(--muted); }
  .sess .on .st { font-weight: 600; }
  .sess .on .sm::after { content: " · showing"; color: var(--accent); }
  .hbtn, .icon {
    height: 32px; border: 0; border-radius: 8px; background: none; color: var(--muted); cursor: pointer;
    display: inline-flex; align-items: center; justify-content: center; gap: 8px; flex-shrink: 0;
    transition: background-color 0.12s ease, color 0.12s ease;
  }
  .hbtn { padding: 0 10px; font-size: 13px; }
  .icon { width: 32px; }
  .hbtn:hover, .icon:hover, .hbtn[aria-expanded="true"], .icon[aria-expanded="true"] { background: var(--active); color: var(--text); }
  .icon svg { width: 17px; height: 17px; }
  .icon[hidden], .hbtn[hidden] { display: none; }
  .best .num { color: var(--text); font-family: var(--mono); font-size: 12.5px; font-weight: 500; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--rule, var(--faint)); flex-shrink: 0; }
  .stack { padding-inline: 8px; }
  .stack .mini:first-child { margin-left: 0; }
  .mini { position: relative; width: 24px; height: 24px; margin-left: -6px; border-radius: 7px; display: grid; place-items: center; background: var(--raised); border: 2px solid var(--bg); color: var(--text); }
  .mini .logo, .mini .logo svg { width: 12px; height: 12px; }
  .mini.watch { color: var(--muted); }

  /* ---------- Feed ---------- */
  .feed { flex: 1; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable;
    -webkit-mask-image: linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 8px), transparent 100%);
    mask-image: linear-gradient(to bottom, transparent 0, #000 16px, #000 calc(100% - 8px), transparent 100%); }
  .feed::-webkit-scrollbar, .side-body::-webkit-scrollbar { width: 10px; }
  .feed::-webkit-scrollbar-thumb, .side-body::-webkit-scrollbar-thumb { background: var(--line-strong); border-radius: 5px; border: 3px solid transparent; background-clip: content-box; }
  .feed .col { padding-top: 16px; padding-bottom: 16px; }
  .feed .col > * + * { margin-top: 8px; }
  .divider { display: flex; align-items: center; gap: 12px; padding: 12px 0 6px; color: var(--faint); font-size: 12px; }
  .divider::before, .divider::after { content: ""; flex: 1; height: 1px; background: var(--line); }

  .msg { position: relative; display: grid; grid-template-columns: 32px minmax(0, 1fr); gap: 12px; padding: 10px 12px; margin-inline: -12px; border-radius: 10px; transition: background-color 0.15s ease; }
  .msg:hover, .msg.show { background: var(--hover); }
  .msg.flash { background: var(--accent-soft); transition: background-color 0.6s ease; }
  .msg[class*="rule-"]::before, .event::before {
    content: ""; position: absolute; left: 0; top: 8px; bottom: 8px; width: 3px; border-radius: 3px; background: var(--rule);
  }
  .tile { width: 32px; height: 32px; border-radius: 9px; display: grid; place-items: center; background: var(--raised); border: 1px solid var(--line); color: var(--text); }
  .tile.watch { color: var(--muted); }
  .tile.me { color: var(--accent); }
  .logo { width: 16px; height: 16px; display: grid; place-items: center; flex-shrink: 0; color: inherit; }
  .logo svg { width: 100%; height: 100%; }
  .logo.badge { border-radius: 4px; background: var(--line-strong); font: 600 10px/1 var(--mono); }
  .sig { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  .role { padding: 0; border: 0; background: none; cursor: pointer; font-size: 14px; font-weight: 600; letter-spacing: -0.005em; }
  .role:hover { text-decoration: underline; text-underline-offset: 3px; }
  .model { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .run-ref { padding: 0; border: 0; background: none; cursor: pointer; color: var(--muted); font: 500 12px var(--mono); white-space: nowrap; }
  .run-ref:hover { color: var(--accent); }
  .sig time { margin-left: auto; padding-left: 8px; color: var(--faint); font-size: 12px; flex-shrink: 0; }

  .body { margin-top: 2px; color: var(--body); font-size: 15px; line-height: 1.6; max-width: 72ch; overflow-wrap: anywhere; }
  .body > :first-child { margin-top: 0; }
  .body p { margin: 0; }
  .body p + p, .body p + ul, .body ul + p, .body p + ol, .body ol + p, .body pre + p, .body p + pre { margin-top: 8px; }
  .body ul, .body ol { margin: 4px 0 0; padding-left: 20px; }
  .body li + li { margin-top: 2px; }
  .body li::marker { color: var(--faint); }
  .body strong { color: var(--text); font-weight: 600; }
  .body em { font-style: italic; }
  .body h4 { margin: 14px 0 2px; color: var(--text); font-size: 14.5px; font-weight: 600; }
  .body h4.h1 { font-size: 16px; }
  .body a { color: var(--accent); text-underline-offset: 3px; }
  .body code { font-family: var(--mono); font-size: 0.84em; color: var(--text); background: var(--active); border-radius: 4px; padding: 1px 4px; }
  .codeblock { margin-top: 8px; border: 1px solid var(--line); border-radius: 10px; background: var(--raised); overflow: hidden; }
  .code-h { display: flex; align-items: center; justify-content: space-between; height: 32px; padding: 0 4px 0 12px; border-bottom: 1px solid var(--line); font: 12px var(--mono); color: var(--muted); }
  .copy { height: 24px; padding: 0 8px; border: 0; border-radius: 6px; background: none; color: var(--muted); cursor: pointer; font: 12px var(--sans); }
  .copy:hover { background: var(--active); color: var(--text); }
  .body pre { margin: 0; padding: 12px; overflow-x: auto; }
  .hk { color: var(--c-key); } .hs { color: var(--c-str); } .hn { color: var(--c-num); } .hc { color: var(--faint); font-style: italic; } .hf { color: var(--c-fn); }
  .body pre code { font-size: 13px; white-space: pre; background: none; padding: 0; }
  .body blockquote { margin: 8px 0 0; padding-left: 12px; border-left: 2px solid var(--line-strong); color: var(--muted); }
  .body hr { margin: 12px 0; border: 0; border-top: 1px solid var(--line); }
  .body .table { margin-top: 8px; overflow-x: auto; }
  .body table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .body th { text-align: left; font-weight: 500; color: var(--muted); }
  .body th, .body td { padding: 6px 16px 6px 0; border-bottom: 1px solid var(--line); white-space: nowrap; }
  .body tr:last-child td { border-bottom: 0; }
  .math-block { margin-top: 8px; overflow-x: auto; overflow-y: hidden; }
  .katex { font-size: 1.05em; }
  .mention { color: var(--accent); font-weight: 500; cursor: pointer; }
  .quote { margin: 2px 0 4px; color: var(--muted); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  /* Hover toolbar: per-message actions, out of the way until wanted. */
  .tools {
    position: absolute; top: -8px; right: 8px; z-index: 2; display: flex; gap: 2px; padding: 3px;
    background: var(--overlay); border: 1px solid var(--line-strong); border-radius: 10px; box-shadow: var(--shadow);
    opacity: 0; transform: translateY(4px); pointer-events: none; transition: opacity 0.14s ease, transform 0.14s var(--ease);
  }
  .msg:hover .tools, .msg:focus-within .tools, .msg.show .tools { opacity: 1; transform: none; pointer-events: auto; }
  .sig time { transition: opacity 0.14s ease; }
  .msg:hover .sig time, .msg:focus-within .sig time, .msg.show .sig time { opacity: 0; }
  .tb { width: 30px; height: 28px; border: 0; border-radius: 7px; background: none; color: var(--muted); cursor: pointer; display: grid; place-items: center; }
  .tb:hover { background: var(--active); color: var(--text); }
  .tb svg { width: 15px; height: 15px; }

  .msg.me { grid-template-columns: minmax(0, 1fr); justify-items: end; gap: 4px; }
  .msg.me:hover { background: none; }
  .bubble { max-width: min(80%, 540px); padding: 8px 12px; border-radius: 14px 14px 4px 14px; background: var(--active); }
  .bubble .body { margin: 0; color: var(--text); }
  .me-meta { margin-top: 0; color: var(--faint); font-size: 11.5px; }

  /* Watchdog events: one quiet line, expands to the alarms. */
  .event { position: relative; margin-inline: -12px; border-radius: 10px; }
  .ev-line { width: 100%; display: flex; align-items: center; gap: 12px; padding: 8px 12px; border: 0; border-radius: 10px; background: none; cursor: pointer; text-align: left; color: var(--muted); font-size: 14px; }
  .ev-line:hover { background: var(--hover); color: var(--text); }
  .ev-ic { width: 32px; display: grid; place-items: center; color: var(--muted); flex-shrink: 0; }
  .ev-ic svg { width: 15px; height: 15px; }
  .ev-text { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ev-text b { color: var(--text); font-weight: 500; }
  .chev { width: 14px; height: 14px; transition: transform 0.2s var(--ease); }
  .event.open .chev { transform: rotate(90deg); }
  .ev-line time { color: var(--faint); font-size: 11.5px; }
  .ev-body { display: grid; grid-template-rows: 0fr; transition: grid-template-rows 0.22s var(--ease); }
  .event.open .ev-body { grid-template-rows: 1fr; }
  .ev-body > div { overflow: hidden; padding: 0 12px 0 56px; }
  .ev-body .body { margin: 0 0 10px; font-size: 13.5px; }
  .ev-body code { color: var(--text); background: none; padding: 0; }

  .empty { padding: 15vh 0 0; text-align: center; }
  .empty h2 { margin: 0; font-size: 16px; font-weight: 600; }
  .empty p { margin: 6px 0 20px; color: var(--muted); }
  .suggest { display: grid; gap: 6px; max-width: 420px; margin: 0 auto; text-align: left; }
  .suggest button { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border: 1px solid var(--line); border-radius: 10px; background: none; cursor: pointer; color: var(--body); }
  .suggest button:hover { background: var(--hover); border-color: var(--line-strong); }

  @keyframes rise { from { opacity: 0; transform: translateY(8px); } }
  .new { animation: rise 0.26s var(--ease) both; }

  /* ---------- Composer ---------- */
  .compose { flex-shrink: 0; padding-bottom: 16px; }
  .typing { height: 28px; display: flex; align-items: center; gap: 8px; padding-left: 2px; font-size: 12.5px; color: var(--muted); opacity: 0; transition: opacity 0.2s ease; }
  .typing.on { opacity: 1; }
  .typing b { color: var(--text); font-weight: 500; }
  .dots { display: inline-flex; gap: 3px; }
  .dots i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; animation: blink 1.2s infinite ease-in-out; }
  .dots i:nth-child(2) { animation-delay: 0.15s; }
  .dots i:nth-child(3) { animation-delay: 0.3s; }
  @keyframes blink { 0%, 60%, 100% { opacity: 0.25; } 30% { opacity: 1; } }
  .box {
    position: relative; display: grid; gap: 4px; padding: 10px 8px 8px 14px; border: 1px solid var(--line-strong); border-radius: 14px;
    background: var(--raised); transition: border-color 0.15s ease, box-shadow 0.15s ease;
  }
  .box:focus-within { border-color: var(--line-strong); }
  .preview { max-height: 220px; overflow-y: auto; padding: 0 0 10px; margin-bottom: 6px; border-bottom: 1px solid var(--line); animation: rise 0.18s var(--ease); }
  .preview[hidden] { display: none; }
  .pv-h { margin-bottom: 4px; font-size: 12px; color: var(--faint); }
  .box textarea { width: 100%; height: 23px; max-height: 200px; resize: none; overflow-y: hidden; padding: 0; border: 0; outline: none; background: none; color: var(--text); font: 14.5px/1.6 var(--sans); }
  .box textarea::placeholder { color: var(--muted); }
  .box-row { display: flex; align-items: center; gap: 4px; }
  .box-row .icon { width: 30px; height: 30px; }
  .box-row .icon svg { width: 16px; height: 16px; }
  .hint { margin-left: auto; margin-right: 8px; font-size: 12px; color: var(--faint); }
  .send { width: 30px; height: 30px; border: 0; border-radius: 8px; background: var(--accent); color: #fff; cursor: pointer; display: grid; place-items: center; transition: background-color 0.15s ease, transform 0.1s ease; }
  .send:active { transform: scale(0.94); }
  .send:disabled { background: var(--active); color: var(--faint); cursor: default; transform: none; }
  .send svg { width: 15px; height: 15px; }
  .menu {
    position: absolute; left: 0; right: 0; bottom: calc(100% + 8px); z-index: 5; display: none; padding: 4px;
    background: var(--overlay); border: 1px solid var(--line-strong); border-radius: 12px; box-shadow: var(--shadow);
  }
  .menu.open { display: block; animation: pop 0.16s var(--ease); transform-origin: bottom left; }
  .menu .pop-h { padding: 6px 8px 4px; }
  .menu button { width: 100%; display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 8px; border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; }
  .menu button.sel { background: var(--active); }
  .menu .tile { width: 26px; height: 26px; border-radius: 7px; }
  .menu .tile .logo { width: 14px; height: 14px; }
  .menu b { font-weight: 500; }
  .menu .m { margin-left: auto; color: var(--muted); }
  .jump {
    position: absolute; left: 50%; bottom: 128px; z-index: 4; display: inline-flex; align-items: center; gap: 6px; height: 30px; padding: 0 12px;
    border: 1px solid var(--line-strong); border-radius: 999px; background: var(--overlay); color: var(--text); font-size: 12.5px; cursor: pointer;
    box-shadow: var(--shadow); opacity: 0; pointer-events: none; transform: translate(-50%, 6px); transition: opacity 0.18s ease, transform 0.18s var(--ease);
  }
  .jump.on { opacity: 1; pointer-events: auto; transform: translate(-50%, 0); }
  .jump svg { width: 14px; height: 14px; }

  /* ---------- Side panel ---------- */
  .side {
    width: var(--side-w); flex-shrink: 0; display: flex; flex-direction: column; background: var(--raised); border-left: 1px solid var(--line);
    transition: margin-right 0.24s var(--ease), visibility 0s linear 0s;
  }
  .app.side-off .side { margin-right: calc(-1 * var(--side-w) - 1px); visibility: hidden; transition: margin-right 0.24s var(--ease), visibility 0s linear 0.24s; }
  .side-head { flex-shrink: 0; height: 56px; display: flex; align-items: center; gap: 4px; padding: 0 10px 0 20px; border-bottom: 1px solid var(--line); }
  .side-head.deep { padding-left: 10px; }
  .side-head h2 { flex: 1; min-width: 0; margin: 0; font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .side-body { flex: 1; overflow-y: auto; overscroll-behavior: contain; }
  @keyframes inR { from { opacity: 0; transform: translateX(16px); } }
  @keyframes inL { from { opacity: 0; transform: translateX(-16px); } }
  .side-body.fwd > * { animation: inR 0.22s var(--ease) both; }
  .side-body.back > * { animation: inL 0.22s var(--ease) both; }
  .sect { padding: 18px 20px; }
  .sect + .sect { border-top: 1px solid var(--line); }
  .label { display: flex; justify-content: space-between; gap: 8px; margin: 0 0 8px; font-size: 13px; font-weight: 500; color: var(--muted); }
  .label .n { color: var(--faint); font-weight: 400; }
  .big { font: 500 32px/1.15 var(--mono); letter-spacing: -0.03em; color: var(--text); }
  .best-link { display: block; max-width: 100%; margin-top: 4px; padding: 0; border: 0; background: none; cursor: pointer; text-align: left; color: var(--muted); font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .best-link:hover { color: var(--text); }
  .ledger { display: flex; align-items: flex-end; gap: 4px; height: 28px; margin-top: 16px; }
  .tick { width: 8px; padding: 0; border: 0; border-radius: 3px; background: var(--rule); opacity: 0.55; cursor: pointer; transform-origin: bottom; transition: opacity 0.12s ease, transform 0.16s var(--ease); }
  .tick.best, .tick:hover { opacity: 1; }
  .tick:hover { transform: scaleY(1.12); }

  .list { display: grid; gap: 1px; margin: 0 -10px; }
  .run {
    position: relative; width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 1px 12px; padding: 9px 10px 9px 18px;
    border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; transition: background-color 0.12s ease;
  }
  .run::before { content: ""; position: absolute; left: 7px; top: 9px; bottom: 9px; width: 3px; border-radius: 3px; background: var(--rule); }
  .run:hover { background: var(--hover); }
  .run.on { background: var(--active); }
  .run .id { font: 500 13px var(--mono); color: var(--text); }
  .run .note { margin-left: 8px; font-size: 12px; color: var(--muted); }
  .run .note.warn { color: var(--text); }
  .run .val { font: 13px var(--mono); color: var(--text); text-align: right; }
  .run .hyp { grid-column: 1 / -1; font-size: 13.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .runhead { position: relative; padding-left: 14px; }
  .runhead::before { content: ""; position: absolute; left: 0; top: 2px; bottom: 2px; width: 3px; border-radius: 3px; background: var(--rule); }
  .runhead .state { margin-top: 2px; font-size: 13px; color: var(--muted); }
  .runhead .hyp { margin-top: 10px; color: var(--body); font-size: 14px; }
  .facts { margin: 0; display: grid; grid-template-columns: 112px minmax(0, 1fr); }
  .facts dt, .facts dd { margin: 0; padding: 8px 0; border-bottom: 1px solid var(--line); font-size: 13.5px; }
  .facts dt { color: var(--muted); }
  .facts dd { color: var(--text); overflow-wrap: anywhere; }
  .facts dd.num { font-family: var(--mono); font-size: 12.5px; }
  .facts > :nth-last-child(-n + 2) { border-bottom: 0; }
  .alarm { position: relative; padding: 4px 0 4px 14px; font: 12.5px/1.5 var(--mono); color: var(--text); }
  .alarm::before { content: ""; position: absolute; left: 0; top: 4px; bottom: 4px; width: 3px; border-radius: 3px; background: var(--warn); }
  .alarm + .alarm { margin-top: 6px; }
  .thread { display: grid; gap: 2px; margin: 0 -10px; }
  .thread button { display: grid; gap: 2px; padding: 8px 10px; border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; }
  .thread button:hover { background: var(--hover); }
  .thread .sig .role { font-size: 13px; }
  .thread .ex { color: var(--muted); font-size: 13.5px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .who-head { display: flex; align-items: center; gap: 12px; }
  .who-head .tile { width: 40px; height: 40px; border-radius: 11px; }
  .who-head .tile .logo { width: 20px; height: 20px; }
  .who-head b { display: block; font-size: 15px; font-weight: 600; }
  .lead { margin: 12px 0 0; color: var(--body); font-size: 14px; }
  .quiet { color: var(--muted); }
  .btn { height: 34px; padding: 0 14px; border: 1px solid var(--line-strong); border-radius: 8px; background: none; cursor: pointer; font-size: 13px; font-weight: 500; display: inline-flex; align-items: center; gap: 8px; transition: background-color 0.12s ease, transform 0.1s ease; }
  .btn:hover { background: var(--active); }
  .btn:active { transform: scale(0.97); }
  .btn.primary { background: var(--accent); border-color: var(--accent); color: #fff; }
  .btn.primary:hover { filter: brightness(1.08); }
  .actions { display: flex; gap: 8px; margin-top: 16px; }

  /* ---------- Popovers: team, more menu, role card ---------- */
  @keyframes pop { from { opacity: 0; transform: scale(0.97) translateY(-4px); } }
  .pop {
    position: fixed; z-index: 30; width: 280px; padding: 6px; background: var(--overlay); border: 1px solid var(--line-strong);
    border-radius: 12px; box-shadow: var(--shadow); animation: pop 0.16s var(--ease); transform-origin: top right;
  }
  .pop[hidden] { display: none; }
  .pop-h { padding: 8px 8px 4px; font-size: 12px; font-weight: 500; color: var(--muted); }
  .pop-row { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 36px; padding: 6px 8px; border: 0; border-radius: 8px; background: none; cursor: pointer; text-align: left; font-size: 13.5px; }
  .pop-row:hover { background: var(--active); }
  .pop-row .tile { width: 28px; height: 28px; border-radius: 8px; }
  .pop-row .tile .logo { width: 14px; height: 14px; }
  .pop-row .t { display: grid; min-width: 0; flex: 1; line-height: 1.3; }
  .pop-row .t small { color: var(--muted); font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .pop-row .st { font-size: 12px; color: var(--faint); display: inline-flex; align-items: center; gap: 6px; }
  .pop-row .st.on { color: var(--good); }
  .pop-row .st i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
  .pop-row .check { margin-left: auto; color: var(--accent); width: 16px; height: 16px; }
  .pop-sep { height: 1px; margin: 6px 0; background: var(--line); }
  .card { padding: 10px 10px 6px; }
  .card .lead { font-size: 13.5px; margin-top: 10px; }
  .card .now { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line); font-size: 13px; color: var(--muted); }
  .card .now b { color: var(--text); font-weight: 500; }
  .card .actions { margin-top: 12px; }
  .card .actions { align-items: center; justify-content: space-between; }
  .link-btn { padding: 8px 4px; border: 0; background: none; cursor: pointer; color: var(--muted); font-size: 13px; }
  .link-btn:hover { color: var(--text); }

  .scrim { display: none; }
  .only-narrow { display: none !important; }

  @media (max-width: 979px) {
    .only-narrow { display: inline-flex !important; }
    .only-wide { display: none !important; }
    .side {
      position: fixed; top: 0; right: 0; bottom: 0; z-index: 21; width: min(400px, 100%); margin: 0 !important; visibility: hidden;
      transform: translateX(100%); transition: transform 0.24s var(--ease), visibility 0s linear 0.24s; box-shadow: -16px 0 40px rgba(0,0,0,0.3);
    }
    .side.open { visibility: visible !important; transform: none; transition: transform 0.24s var(--ease); }
    .scrim { display: block; position: fixed; inset: 0; z-index: 20; background: rgba(0,0,0,0.4); opacity: 0; pointer-events: none; transition: opacity 0.2s ease; }
    .scrim.open { opacity: 1; pointer-events: auto; }
  }
  @media (max-width: 600px) {
    .top { padding-left: 16px; }
    .col { padding: 0 16px; }
    .ttl .sub, .best .lbl, .hint { display: none; }
    .stack .mini:nth-child(n + 4) { display: none; }
    .msg { grid-template-columns: 28px minmax(0, 1fr); gap: 10px; }
    .msg .tile { width: 28px; height: 28px; border-radius: 8px; }
    .ev-ic { width: 28px; }
    .ev-body > div { padding-left: 50px; }
    .body { font-size: 14px; }
    .model { display: none; }
    .hbtn, .icon, .box-row .icon { height: 40px; }
    .icon, .box-row .icon { width: 40px; }
    .send { width: 40px; height: 40px; border-radius: 10px; }
    .role { padding: 8px 0; margin: -8px 0; }
    .run-ref { padding: 12px 4px; margin: -12px -4px; }
  }
  @media (hover: none) { .msg:hover { background: none; } }

  /* ---------- Composer: mentions highlighted as you type ---------- */
  .field { position: relative; }
  .field .hl, .box textarea { font: 14.5px/1.6 var(--sans); letter-spacing: normal; white-space: pre-wrap; overflow-wrap: break-word; word-break: normal; tab-size: 4; }
  .field .hl { position: absolute; inset: 0; margin: 0; padding: 0; color: var(--text); pointer-events: none; overflow: hidden; }
  .field .hl .at { color: var(--accent); }
  .field.painted textarea { color: transparent; caret-color: var(--text); }
  .field.painted textarea::selection { color: transparent; background: var(--accent-soft); }

  /* ---------- Live activity ---------- */
  .typing { height: auto; min-height: 28px; flex-wrap: wrap; row-gap: 2px; column-gap: 14px; padding: 2px 2px 4px; }
  .act { display: inline-flex; align-items: center; gap: 7px; white-space: nowrap; }
  .act .tile { width: 18px; height: 18px; border-radius: 5px; }
  .act .tile .logo { width: 10px; height: 10px; }
  .act .t { font-variant-numeric: tabular-nums; color: var(--faint); }
  .act.retry b { color: var(--warn); }
  .act.debate b { color: var(--accent); }
  .act.head { color: var(--faint); }

  /* ---------- Ask cards ---------- */
  .ask { margin: 6px 0 10px 44px; padding: 14px 16px; border: 1px solid var(--line-strong); border-radius: 12px; background: var(--raised); display: grid; gap: 12px; }
  .ask .q { display: flex; gap: 10px; align-items: flex-start; }
  .ask .q .body { margin: 0; color: var(--text); font-weight: 500; }
  .ask .who { font-size: 12.5px; color: var(--muted); }
  .ask .opts { display: flex; flex-wrap: wrap; gap: 8px; }
  .ask .row { display: flex; gap: 8px; align-items: center; }
  .ask .row input[type="text"], .ask input[type="password"], .ask textarea {
    flex: 1; min-width: 0; height: 34px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 8px;
    background: var(--bg); color: var(--text); font: 13.5px/1.4 var(--sans); outline: none;
  }
  .ask textarea { height: 64px; padding: 8px 10px; resize: vertical; }
  .ask input:focus, .ask textarea:focus { border-color: var(--muted); }
  .ask input.mono { font-family: var(--mono); font-size: 12.5px; }
  .ask .fine { font-size: 12px; color: var(--muted); }
  .ask .err { font-size: 12.5px; color: var(--bad); }
  .ask .done { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); }
  .ask .done svg { width: 16px; height: 16px; color: var(--good); flex-shrink: 0; }
  .ask .done b { color: var(--text); font-weight: 500; }
  .pickers { display: grid; gap: 10px; }
  @media (max-width: 600px) { .ask { margin-left: 0; padding: 12px; } .cli { grid-template-columns: 1fr; gap: 4px; } }
  .cli { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 8px; align-items: center; }
  .cli > span { font-size: 12.5px; color: var(--muted); }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chip { height: 28px; padding: 0 10px; border: 1px solid var(--line-strong); border-radius: 999px; background: none; cursor: pointer; font: 500 12.5px/1 var(--mono); color: var(--body); display: inline-flex; align-items: center; gap: 6px; }
  .chip:hover { background: var(--active); }
  .chip[aria-pressed="true"] { background: var(--accent-soft); border-color: color-mix(in srgb, var(--accent) 55%, transparent); color: var(--text); }
  .chip.add { width: 128px; background: none; color: var(--text); font-family: var(--mono); font-weight: 400; cursor: text; padding: 0 12px; outline: none; }
  .chip.add::placeholder { color: var(--muted); font-family: var(--sans); }
  .chip.add:focus { border-color: var(--muted); }
  .order { display: grid; gap: 4px; padding: 0; margin: 0; list-style: none; counter-reset: n; }
  .order li { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 6px 0 10px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); font: 12.5px var(--mono); counter-increment: n; }
  .order li::before { content: counter(n); color: var(--faint); width: 14px; font-family: var(--sans); font-variant-numeric: tabular-nums; }
  .order li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .order li .fam { flex: 0 0 auto; color: var(--faint); font-family: var(--sans); font-size: 12px; }
  .mini { width: 26px; height: 26px; border: 0; border-radius: 6px; background: none; cursor: pointer; color: var(--muted); display: grid; place-items: center; }
  .mini:hover { background: var(--active); color: var(--text); }
  .mini:disabled { opacity: 0.3; cursor: default; background: none; }
  .mini svg { width: 14px; height: 14px; }
  .seg { display: inline-flex; padding: 2px; border: 1px solid var(--line-strong); border-radius: 9px; gap: 2px; flex-wrap: wrap; }
  .seg button { height: 28px; padding: 0 10px; border: 0; border-radius: 7px; background: none; cursor: pointer; font-size: 12.5px; color: var(--muted); }
  .seg button[aria-pressed="true"] { background: var(--active); color: var(--text); }

  /* ---------- Details (side) ---------- */
  .tag { display: inline-flex; align-items: center; height: 20px; padding: 0 7px; border-radius: 6px; font-size: 11.5px; font-weight: 500; background: transparent; color: var(--muted); white-space: nowrap; padding: 0; }
  .tag.warn { background: color-mix(in srgb, var(--warn) 16%, transparent); color: var(--warn); padding: 0 7px; }
  .tag.bad { background: color-mix(in srgb, var(--bad) 16%, transparent); color: var(--bad); padding: 0 7px; }
  .items { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
  .items li { display: grid; gap: 4px; font-size: 13.5px; color: var(--body); }
  .items .ih { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--text); }
  .items .ev { font-family: var(--mono); font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
  .items .sub { font-size: 12.5px; color: var(--muted); }
  .items a { color: var(--accent); text-decoration: none; text-underline-offset: 3px; }
  .items a:hover { text-decoration: underline; }
  .verdict { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--muted); }
  .verdict .tag { height: 24px; font-size: 12.5px; padding: 0 9px; }
  details.raw summary { cursor: pointer; color: var(--muted); font-size: 13px; list-style: none; display: flex; align-items: center; gap: 6px; }
  details.raw summary::before { content: ""; width: 6px; height: 6px; border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor; transform: rotate(-45deg); transition: transform 0.15s var(--ease); }
  details.raw[open] summary::before { transform: rotate(45deg); }
  details.raw .body { margin-top: 10px; font-size: 13px; max-height: 420px; overflow: auto; }
  /* ---------- Visual layer: council cards, charts, question tree ---------- */
  .card { margin: 4px 0 14px 44px; border: 1px solid var(--line-strong); border-radius: 12px; background: var(--raised); overflow: hidden; }
  .card-h { display: flex; align-items: center; gap: 8px; padding: 11px 14px; font-size: 13px; color: var(--muted); }
  .card-h b { color: var(--text); font-weight: 500; }
  .card-h .fin { margin-left: auto; display: flex; align-items: center; gap: 6px; }
  .card-h .tag, .vrow .tag { height: 22px; font-size: 12px; }
  .shift { font: 12px var(--mono); color: var(--faint); }
  .vrows { display: grid; border-top: 1px solid var(--line); }
  .vrow { display: grid; grid-template-columns: 20px 128px minmax(0, 1fr); align-items: center; gap: 10px; min-height: 40px; padding: 6px 14px;
    border: 0; background: none; text-align: left; cursor: pointer; font-size: 13px; color: var(--body); }
  .vrow + .vrow { border-top: 1px solid var(--line); }
  .vrow:hover { background: var(--hover); }
  .vrow:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .vrow .logo { width: 18px; height: 18px; color: var(--muted); }
  .vrow .logo svg { width: 16px; height: 16px; }
  .vrow .nm { color: var(--text); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .vrow .what { display: flex; align-items: center; gap: 10px; min-width: 0; color: var(--muted); }
  .vrow .what > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cells { display: inline-flex; gap: 3px; flex: 0 0 auto; align-items: center; }
  .cell { width: 6px; height: 6px; border-radius: 50%; background: var(--line); }
  .cell.ok { background: var(--muted); opacity: .55; }
  .cell.problem { background: var(--bad); }
  .cell.na { background: transparent; box-shadow: inset 0 0 0 1px var(--line-strong); }
  .card-f { display: grid; gap: 8px; padding: 11px 14px; border-top: 1px solid var(--line); font-size: 13px; color: var(--body); }
  .card-f .lab { color: var(--muted); }
  .dmap { display: grid; gap: 4px; font-size: 12.5px; }
  .card-h .topic { font-size: 12px; color: var(--muted); border: 1px solid var(--line); border-radius: 999px; padding: 0 8px; margin-left: 8px; }
  .unver { font-size: 12px; color: var(--warn, #d9a441); margin: 2px 0 4px; }
  .dedge { display: flex; gap: 6px; align-items: baseline; min-width: 0; }
  .dedge .dn { color: var(--text); flex: 0 0 auto; }
  .dedge .ds { flex: 0 0 auto; }
  .dedge .ds::before { content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; margin-right: 5px; vertical-align: 1px; }
  .dedge .da { color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .dedge .da::before { content: "· "; }
  .legend { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12px; color: var(--muted); }
  .legend { color: var(--muted); } .legend > span { color: var(--muted) !important; }
  .legend .ld { display: inline-block; width: 7px; height: 7px; border-radius: 50%; margin-right: 6px; vertical-align: 0; }
  .legend .s-agree .ld { background: var(--good); } .legend span[style*="warn"] .ld { background: var(--warn); } .legend span[style*="bad"] .ld { background: var(--bad); }
  .legend .ld.ring { background: none; box-shadow: inset 0 0 0 1.5px var(--text); }
  .legend i { display: inline-block; width: 10px; height: 3px; border-radius: 2px; margin-right: 6px; vertical-align: middle; background: currentColor; }
  .s-agree { color: var(--good); } .s-dispute { color: var(--bad); } .s-refine { color: var(--accent); }
  .chart { margin: 12px 0 14px; display: grid; gap: 6px; font-size: 12.5px; }
  .chart .ct { color: var(--muted); }
  .hbar { display: grid; grid-template-columns: minmax(0, 38%) minmax(0, 1fr) auto; align-items: center; gap: 10px; }
  .hbar .bl { color: var(--body); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hbar .track { position: relative; height: 12px; }
  .hbar .fill { position: absolute; top: 0; height: 12px; border-radius: 0 4px 4px 0; background: var(--accent); }
  .hbar .fill.neg { border-radius: 4px 0 0 4px; background: var(--muted); }
  .hbar .zero { position: absolute; top: -2px; bottom: -2px; width: 1px; background: var(--line-strong); }
  .hbar .bv { font: 12px var(--mono); color: var(--text); text-align: right; }
  .hbar .track.dots::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; height: 1px; background: var(--line); }
  .hbar .dot { position: absolute; top: 50%; width: 10px; height: 10px; margin: -5px 0 0 -5px; border-radius: 50%; background: var(--accent); box-shadow: 0 0 0 2px var(--bg); }
  .hbar.axis .track { display: flex; justify-content: space-between; height: auto; font: 11px var(--mono); color: var(--muted); }
  .hbar.axis .bv { font: 11px var(--sans, inherit); color: var(--muted); }
  .lchart, .rchart { width: 100%; height: auto; display: block; overflow: visible; }
  .lchart text, .rchart text { font: 11px var(--mono); fill: var(--muted); }
  .lchart .ln { fill: none; stroke: var(--accent); stroke-width: 2; }
  .lchart .pt { fill: var(--accent); stroke: var(--raised); stroke-width: 2; }
  .rchart .grid { stroke: var(--line); stroke-width: .75; }
  .rchart .trend { fill: none; stroke: var(--line-strong); stroke-width: 1.25; }
  .rchart .base { stroke: var(--muted); stroke-dasharray: 2 4; opacity: .7; }
  .rchart .err { stroke: var(--muted); stroke-width: 1.5; }
  .rchart .pt { stroke: var(--bg); stroke-width: 2; cursor: pointer; }
  .rchart .pt.keep { fill: var(--good); } .rchart .pt.open { fill: var(--warn); } .rchart .pt.revert { fill: var(--bad); }
  .rchart .ring { fill: none; stroke: var(--text); stroke-width: 1.5; }
  .rchart .alarm { fill: none; stroke: var(--warn); stroke-width: 1.5; stroke-dasharray: 2 2; }
  .rchart g[data-exp]:hover .pt { stroke: var(--text); }
  .scales { margin-top: 10px; font-size: 12.5px; color: var(--muted); display: grid; gap: 2px; }
  .scales b { font: 500 12.5px var(--mono); color: var(--text); }
  .tip { position: fixed; z-index: 60; pointer-events: none; padding: 6px 9px; border-radius: 8px; background: var(--overlay); border: 1px solid var(--line-strong);
    box-shadow: var(--shadow); font-size: 12px; color: var(--text); white-space: pre; opacity: 0; transition: opacity 0.1s ease; }
  .tip.on { opacity: 1; }
  .meas { text-decoration: underline dotted color-mix(in srgb, var(--good) 80%, transparent); text-decoration-thickness: 1.5px; text-underline-offset: 3px; cursor: help; }
  .qcount { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: var(--muted); }
  .qcount b { color: var(--text); font-weight: 500; }
  .qt { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
  .qt .qt { margin-top: 10px; padding-left: 14px; border-left: 1px solid var(--line-strong); }
  .qn { display: grid; gap: 4px; font-size: 13.5px; color: var(--text); }
  .qh { display: grid; grid-template-columns: 12px minmax(0, 1fr); gap: 8px; align-items: start; }
  .qdot { width: 9px; height: 9px; margin-top: 5px; border-radius: 50%; border: 1.5px solid var(--accent); }
  .qdot.answered { background: var(--warn); border-color: var(--warn); }
  .qdot.resolved, .qdot.checked { background: var(--good); border-color: var(--good); }
  .qdot.reopened { background: var(--bad); border-color: var(--bad); }
  .qa { margin-left: 20px; font-size: 13px; color: var(--body); }
  .qa .lab { color: var(--muted); }
  .qa .ev { font: 12px var(--mono); color: var(--muted); }
  .qbtn { margin-top: 10px; }
  @media (max-width: 600px) {
    .card { margin-left: 0; }
    .vrow { grid-template-columns: 20px minmax(0, 1fr); }
    .vrow .what { grid-column: 2; }
  }

  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
</style>
</head>
<body>
<div class="app" id="app">
  <div class="main">
    <header class="top">
      <div class="ttl"><h1><button class="ttlbtn" id="title" type="button" data-view="sessions" title="Sessions">MnM</button></h1><span class="sub" id="sub"></span></div>
      <button class="hbtn best" id="bestBtn" type="button" aria-controls="side" aria-expanded="true" title="Show or hide runs"></button>
      <button class="hbtn stack" id="teamBtn" type="button" aria-haspopup="dialog" aria-expanded="false" title="Team"></button>
      <button class="icon" id="moreBtn" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Settings" title="Settings">
        <svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></g></svg>
      </button>
    </header>

    <main class="feed" id="feed" aria-live="polite"><div class="col" id="feedCol"></div></main>
    <button class="jump" id="jump" type="button"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 5v14m-6-6l6 6l6-6"/></svg>New messages</button>

    <footer class="compose"><div class="col">
      <div class="typing" id="typing" aria-live="polite"></div>
      <form class="box" id="form">
        <div class="menu" id="menu" role="listbox" aria-label="Mention a role"></div>
        <div class="preview" id="preview" hidden><div class="pv-h">Preview</div><div class="body" id="previewBody"></div></div>
        <div class="field" id="field"><div class="hl" id="hl" aria-hidden="true"></div><textarea id="input" rows="1" placeholder="Message the team · @ to mention a role" autocomplete="off" aria-label="Message"></textarea></div>
        <div class="box-row">
          <span class="hint">Enter to send · Shift+Enter for a new line</span>
          <button class="send" id="send" type="submit" aria-label="Send" disabled>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="m5 12l7-7l7 7m-7 7V5"/></svg>
          </button>
        </div>
      </form>
    </div></footer>
  </div>

  <div class="scrim" id="scrim"></div>
  <aside class="side" id="side" aria-label="Runs and details">
    <div class="side-head" id="sideHead">
      <button class="icon" id="backBtn" type="button" aria-label="Back to runs" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m15 18l-6-6l6-6"/></svg>
      </button>
      <h2 id="sideTitle">Runs</h2>
      <button class="icon only-narrow" id="closeBtn" type="button" aria-label="Close panel" title="Close panel">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="side-body" id="sideBody"></div>
  </aside>
  <div class="pop" id="pop" hidden></div>
</div>

<script>
const ROLES = ["builder", "scout", "reviewer", "questioner", "referee"];
const TEAM = [...ROLES, "watchdog"];
const ROLE_RE = /(^|\s)@(builder|scout|reviewer|questioner|referee)\b/gi;
const state = { data: null, sig: "", view: { kind: "runs" }, seen: new Set(), open: new Set(), first: true, menuIdx: 0, menuItems: [],
  drafts: {}, picks: {}, multi: {}, askErr: {}, councils: {}, prev: null };
const $ = (id) => document.getElementById(id);
const narrow = () => matchMedia("(max-width: 979px)").matches;
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

const P = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
const S = (d, w = 1.8) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${w}" d="${d}"/></svg>`;
const LOGOS = {
  anthropic: { name: "Anthropic", svg: P("M17.304 3.541h-3.672l6.696 16.918H24Zm-10.608 0L0 20.459h3.744l1.37-3.553h7.005l1.369 3.553h3.744L10.536 3.541Zm-.371 10.223L8.616 7.82l2.291 5.945Z") },
  openai: { name: "OpenAI", svg: P("M22.282 9.821a6 6 0 0 0-.516-4.91a6.05 6.05 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a6 6 0 0 0-3.998 2.9a6.05 6.05 0 0 0 .743 7.097a5.98 5.98 0 0 0 .51 4.911a6.05 6.05 0 0 0 6.515 2.9A6 6 0 0 0 13.26 24a6.06 6.06 0 0 0 5.772-4.206a6 6 0 0 0 3.997-2.9a6.06 6.06 0 0 0-.747-7.073M13.26 22.43a4.48 4.48 0 0 1-2.876-1.04l.141-.081l4.779-2.758a.8.8 0 0 0 .392-.681v-6.737l2.02 1.168a.07.07 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494M3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085l4.783 2.759a.77.77 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646M2.34 7.896a4.5 4.5 0 0 1 2.366-1.973V11.6a.77.77 0 0 0 .388.677l5.815 3.354l-2.02 1.168a.08.08 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.08.08 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667m2.01-3.023l-.141-.085l-4.774-2.782a.78.78 0 0 0-.785 0L9.409 9.23V6.897a.07.07 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.8.8 0 0 0-.393.681zm1.097-2.365l2.602-1.5l2.607 1.5v2.999l-2.597 1.5l-2.607-1.5Z") },
  google: { name: "Google", svg: P("M11.04 19.32Q12 21.51 12 24q0-2.49.93-4.68q.96-2.19 2.58-3.81t3.81-2.55Q21.51 12 24 12q-2.49 0-4.68-.93a12.3 12.3 0 0 1-3.81-2.58a12.3 12.3 0 0 1-2.58-3.81Q12 2.490 12 0q0 2.49-.96 4.68q-.93 2.19-2.55 3.81a12.3 12.3 0 0 1-3.81 2.58Q2.49 12 0 12q2.49 0 4.68.96q2.19.93 3.81 2.55t2.55 3.81") },
  mistral: { name: "Mistral", svg: P("M17.143 3.429v3.428h-3.429v3.429h-3.428V6.857H6.857V3.43H3.43v13.714H0v3.428h10.286v-3.428H6.857v-3.429h3.429v3.429h3.429v-3.429h3.428v3.429h-3.428v3.428H24v-3.428h-3.43V3.429z") },
  meta: { name: "Meta", svg: P("M6.915 4.03c-1.968 0-3.683 1.28-4.871 3.113C.704 9.208 0 11.883 0 14.449c0 .706.07 1.369.21 1.973a7 7 0 0 0 .265.86a5.3 5.3 0 0 0 .371.761c.696 1.159 1.818 1.927 3.593 1.927c1.497 0 2.633-.671 3.965-2.444c.76-1.012 1.144-1.626 2.663-4.32l.756-1.339l.186-.325c.061.1.121.196.183.3l2.152 3.595c.724 1.21 1.665 2.556 2.47 3.314c1.046.987 1.992 1.22 3.06 1.22c1.075 0 1.876-.355 2.455-.843a3.7 3.7 0 0 0 .81-.973c.542-.939.861-2.127.861-3.745c0-2.72-.681-5.357-2.084-7.45c-1.282-1.912-2.957-2.930-4.716-2.930c-1.047 0-2.088.467-3.053 1.308c-.652.57-1.257 1.29-1.82 2.05c-.69-.875-1.335-1.547-1.958-2.056c-1.182-.966-2.315-1.303-3.454-1.303zm10.16 2.053c1.147 0 2.188.758 2.992 1.999c1.132 1.748 1.647 4.195 1.647 6.4c0 1.548-.368 2.9-1.839 2.9c-.58 0-1.027-.23-1.664-1.004c-.496-.601-1.343-1.878-2.832-4.358l-.617-1.028a45 45 0 0 0-1.255-1.98c.07-.109.141-.224.211-.327c1.12-1.667 2.118-2.602 3.358-2.602zm-10.201.553c1.265 0 2.058.791 2.675 1.446c.307.327.737.871 1.234 1.579l-1.02 1.566c-.757 1.163-1.882 3.017-2.837 4.338c-1.191 1.649-1.81 1.817-2.486 1.817c-.524 0-1.038-.237-1.383-.794c-.263-.426-.464-1.13-.464-2.046c0-2.221.63-4.535 1.660-6.088c.454-.687.964-1.226 1.533-1.533a2.260 2.260 0 0 1 1.088-.285") },
  xai: { name: "xAI", svg: P("M14.234 10.162L22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299l-.929-1.329L3.076 1.56h3.182l5.965 8.532l.929 1.329l7.754 11.09h-3.182z") },
};
const WATCH_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1zm-8-5v4m0 4h.01"/></svg>`;
const USER_SVG = `<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></g></svg>`;
const ICON = {
  reply: S("M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"),
  run: S("M3 3v16a2 2 0 0 0 2 2h16M7 16l4-4l4 4l6-6"),
  doc: S("M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7ZM14 2v4a2 2 0 0 0 2 2h4M9 13h6m-6 4h6"),
  up: S("m18 15l-6-6l-6 6"),
  x: S("M18 6L6 18M6 6l12 12"),
  ok: S("M20 6L9 17l-5-5", 2.2),
  chev: S("m9 18l6-6l-6-6", 2),
  check: S("M20 6L9 17l-5-5", 2),
};

function providerKey(s) {
  s = String(s || "").toLowerCase();
  if (/anthropic|claude|opus|sonnet|haiku|fable/.test(s)) return "anthropic";
  if (/openai|gpt|codex|\bo[1-9]\b|chatgpt/.test(s)) return "openai";
  if (/google|gemini|gemma|antigravity/.test(s)) return "google";
  if (/mistral|codestral|magistral/.test(s)) return "mistral";
  if (/meta|llama/.test(s)) return "meta";
  if (/xai|grok/.test(s)) return "xai";
  return "";
}
function esc(s) { return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
function fmtTokens(n) { n = Number(n || 0); return n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e3 ? (n / 1e3).toFixed(1) + "k" : String(n); }
function fmtNum(v) { const n = Number(v); return v !== "" && v != null && Number.isFinite(n) ? n.toFixed(4) : "—"; }
function words(s) { return String(s || "").toLowerCase().replace(/_/g, " "); }
function cap(s) { s = String(s || ""); return s.charAt(0).toUpperCase() + s.slice(1); }

/* ---------- People ---------- */
function member(id, msg) {
  const d = state.data || {};
  const m = d.members?.[id] || { name: id, role: "" };
  const live = d.agents?.[id] || {};
  const model = (msg && msg.source_model) || live.model || m.default_model || "";
  const provider = live.provider || m.default_provider || "";
  const key = providerKey(model) || providerKey(provider);
  return {
    id, name: m.name || id, role: m.role || "", model, provider, key,
    providerName: key ? LOGOS[key].name : provider,
    task: live.task || m.default_task || "",
    status: (d.typing || []).includes(id) ? "working" : (live.status || "idle"),
    tokens: Number(live.tokens || (Number(live.tokens_in || 0) + Number(live.tokens_out || 0)) || 0),
  };
}
const busy = (p) => p.status === "working" || p.status === "auditing";
function logo(p) {
  if (p.id === "watchdog") return `<span class="logo" title="ledger.py, no model">${WATCH_SVG}</span>`;
  if (p.id === "user") return `<span class="logo">${USER_SVG}</span>`;
  if (p.key) return `<span class="logo" title="${esc(LOGOS[p.key].name)}">${LOGOS[p.key].svg}</span>`;
  return `<span class="logo badge" aria-hidden="true">${esc((p.provider || p.name || "?").trim().charAt(0).toUpperCase())}</span>`;
}
function tile(p) { return `<span class="tile${p.id === "watchdog" ? " watch" : p.id === "user" ? " me" : ""}">${logo(p)}</span>`; }
function modelLabel(p) { return p.id === "watchdog" ? "ledger.py" : p.id === "user" ? "" : p.model; }
function statusText(p) { return p.id === "watchdog" ? "on every run" : p.status; }

/* ---------- Text ---------- */
function math(expr, display) {
  if (window.katex) { try { return katex.renderToString(expr.trim(), { displayMode: display, throwOnError: false, output: "html" }); } catch (e) {} }
  return `<code>${esc(expr)}</code>`;
}
function inline(line) {
  const slots = [];
  const stash = (html) => `\u0000${slots.push(html) - 1}\u0000`;
  let s = String(line);
  s = s.replace(/`([^`]+)`/g, (_, c) => stash(`<code>${esc(c)}</code>`));
  s = s.replace(/\$([^$\n]+)\$/g, (_, m) => stash(math(m, false)));
  s = esc(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)/g, "$1<em>$2</em>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  s = s.replace(ROLE_RE, (_, pre, id) => `${pre}<span class="mention" data-agent="${id.toLowerCase()}">@${id}</span>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => slots[+i]);
}
const KW = new Set("and as assert async await break case catch class const continue def del elif else except export extends false False finally for from function if import in is lambda let new None not null or pass raise return self static super switch this throw true True try typeof var while with yield".split(" "));
function highlight(code) {
  const re = /(#[^\n]*|\/\/[^\n]*)|("{3}[\s\S]*?"{3}|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(\d+(?:\.\d+)?(?:e-?\d+)?)\b|([A-Za-z_]\w*)(?=\s*\()|([A-Za-z_]\w*)/g;
  let out = "", last = 0, m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const t = esc(m[0]);
    out += m[1] ? `<span class="hc">${t}</span>` : m[2] ? `<span class="hs">${t}</span>` : m[3] ? `<span class="hn">${t}</span>`
      : m[4] ? (KW.has(m[4]) ? `<span class="hk">${t}</span>` : `<span class="hf">${t}</span>`) : KW.has(m[5]) ? `<span class="hk">${t}</span>` : t;
    last = re.lastIndex;
  }
  return out + esc(code.slice(last));
}
function codeBlock(code, lang) {
  return `<div class="codeblock"><div class="code-h"><span>${esc(lang || "code")}</span><button class="copy" type="button" data-copy>Copy</button></div><pre><code>${highlight(code)}</code></pre></div>`;
}
function render(text) {
  const out = [];
  for (const part of String(text || "").split(/(```[\w-]*\n[\s\S]*?```|\$\$[\s\S]*?\$\$)/g)) {
    if (!part) continue;
    if (part.startsWith("```")) {
      const lang = (/^```([\w-]*)/.exec(part) || [])[1] || "";
      out.push(codeBlock(part.replace(/^```[\w-]*\n?/, "").replace(/\n?```$/, ""), lang));
      continue;
    }
    if (part.startsWith("$$")) { out.push(`<div class="math-block">${math(part.slice(2, -2), true)}</div>`); continue; }
    const lines = part.split("\n");
    let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    const open = (kind) => { if (list !== kind) { close(); out.push(`<${kind}>`); list = kind; } };
    const cells = (row) => row.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
    for (let i = 0; i < lines.length; i++) {
      const t = lines[i].trim();
      let m;
      if (!t) { close(); continue; }
      if (/^(-{3,}|\*{3,})$/.test(t)) { close(); out.push("<hr>"); continue; }
      if ((m = /^(#{1,4})\s+(.*)$/.exec(t))) { close(); out.push(`<h4 class="h${m[1].length}">${inline(m[2])}</h4>`); continue; }
      if (t.startsWith("|") && /^\|?\s*:?-{2,}/.test((lines[i + 1] || "").trim())) {
        close();
        const head = cells(t);
        const body = [];
        i += 2;
        while (i < lines.length && lines[i].trim().startsWith("|")) body.push(cells(lines[i++]));
        i--;
        out.push(`<div class="table"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join("")}</tr></thead><tbody>${body.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
        continue;
      }
      if ((m = /^[-•*]\s+(.*)$/.exec(t))) { open("ul"); out.push(`<li>${inline(m[1])}</li>`); continue; }
      if ((m = /^\d+[.)]\s+(.*)$/.exec(t))) { open("ol"); out.push(`<li>${inline(m[1])}</li>`); continue; }
      if ((m = /^>\s?(.*)$/.exec(t))) { close(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
      close();
      out.push(`<p>${inline(t)}</p>`);
    }
    close();
  }
  return out.join("");
}
function plain(text, n) { return String(text || "").replace(/```[\s\S]*?```/g, "[code]").replace(/^\s*([-•]|#{1,4}|>|\d+[.)])\s+/gm, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*$]/g, "").replace(/\s+/g, " ").trim().slice(0, n); }

/* ---------- Ledger ---------- */
function rows() { return state.data?.ledger?.rows || []; }
function runRow(id) { return rows().find(r => r.exp_id === id); }
function decisionClass(d) {
  d = String(d || "");
  return d === "KEEP" || d === "BASELINE" ? "keep" : /REVERT|CRASH|BLOCKED/.test(d) ? "revert" : "open";
}
function ruleOf(id) { const r = id && runRow(id); return r ? "rule-" + decisionClass(r.decision) : id ? "rule-none" : ""; }
function alarmsOf(r) { return r && r.alarms && r.alarms !== "OK" ? r.alarms.split(/;\s*/).filter(Boolean) : []; }
function ledgerStrip(L) {
  const rs = rows().filter(r => Number.isFinite(Number(r.metric_val)));
  if (rs.length < 2) return "";
  const vs = rs.map(r => Number(r.metric_val)), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const good = (v) => (L.goal === "min" ? (hi - v) / span : (v - lo) / span);
  return `<div class="ledger" role="list" aria-label="Runs in order">${rs.map(r => {
    const best = L.best && L.best.exp_id === r.exp_id;
    return `<button type="button" role="listitem" class="tick rule-${decisionClass(r.decision)}${best ? " best" : ""}" data-exp="${esc(r.exp_id)}" title="${esc(r.exp_id)} · ${fmtNum(r.metric_val)} · ${esc(words(r.decision))}" style="height:${Math.round(10 + 18 * good(Number(r.metric_val)))}px"></button>`;
  }).join("")}</div>`;
}


/* ---------- Visual layer ---------- */
const ROLE_ORDER = ["reviewer", "referee", "questioner", "scout"];
const CELL_NAMES = { goal_swap: "Swapped goal", weak_baseline: "Weak baseline", unfair_comparison: "Unfair comparison", cherry_picking: "Cherry-picking",
  success_theater: "Success theater", noise: "Noise", clear_error: "Clear error", not_useful: "Not useful", overclaim: "Overclaim", slop: "Slop" };
function jobOf(items) { for (const m of items) { const j = /^council:(c_[0-9a-f]+)/.exec(m.evidence || "")?.[1]; if (j) return j; } return null; }
function councilOf(job) { return (state.data?.council || []).find(c => c.job === job); }
function vtag(v) { return v ? `<span class="tag ${VERDICT[v] || ""}">${esc(words(v))}</span>` : ""; }
function cellsOf(checked) {
  const by = Object.fromEntries((checked || []).map(c => [c.kind, c.status]));
  return `<span class="cells" role="img" aria-label="Referee checklist: ${Object.keys(CELL_NAMES).map(k => `${CELL_NAMES[k]} ${by[k] || "not checked"}`).join(", ")}">${Object.keys(CELL_NAMES).map(k =>
    `<span class="cell ${by[k] === "n/a" ? "na" : esc(by[k] || "")}" data-tip="${esc(CELL_NAMES[k])}: ${esc(by[k] || "not checked")}"></span>`).join("")}</span>`;
}
function roleLine(id, r) {
  const s = r.sum || {};
  if (r.status !== "OK") return `<span class="tag bad">${esc(words(r.status))}</span><span>${r.status === "running" ? "still working" : "reply not recorded; see Details"}</span>`;
  if (id === "reviewer") {
    const shift = s.after && s.after !== s.verdict ? ` <span class="shift">→ ${esc(words(s.after))}</span>` : "";
    return `${vtag(s.verdict)}${shift}<span>${s.findings || 0} finding${s.findings === 1 ? "" : "s"}${s.critical ? `, ${s.critical} critical` : ""}</span>`;
  }
  if (id === "referee") {
    const shift = s.after && s.after !== s.verdict ? ` <span class="shift">→ ${esc(words(s.after))}</span>` : "";
    const bad = (s.checked || []).filter(c => c.status === "problem").length;
    return `${vtag(s.verdict)}${shift}${cellsOf(s.checked)}<span>${bad ? `${bad} problem${bad > 1 ? "s" : ""}` : "no problems found"}</span>`;
  }
  if (id === "questioner") return `<span>${s.questions || 0} question${s.questions === 1 ? "" : "s"}${s.contradictions ? ` · ${s.contradictions} contradiction${s.contradictions > 1 ? "s" : ""}` : ""}${s.settled ? ` · ${s.settled} settled` : ""}</span>`;
  if (id === "scout") return `<span>${s.sources || 0} source${s.sources === 1 ? "" : "s"}${s.exists ? ` · ${s.exists} already exist${s.exists === 1 ? "s" : ""}` : ""}${s.partial ? ` · ${s.partial} partly` : ""}</span>`;
  return "";
}
function debateMap(c) {
  const edges = (c.edges || []).filter(e => e.to && c.roles[e.to] && c.roles[e.from] && STANCE[e.stance]);
  if (!edges.length) return "";
  const nm = r => esc(member(r).name.replace("Socratic ", ""));
  return `<div class="dmap" role="list" aria-label="Debate">${edges.map(e => `<div class="dedge" role="listitem"><span class="dn">${nm(e.from)}</span><span class="ds s-${esc(e.stance)}">${esc(STANCE[e.stance][1].toLowerCase())}</span><span class="dn">${nm(e.to)}</span><span class="da">${esc(String(e.about || "").replace(/[*_`]+/g, ""))}</span></div>`).join("")}</div>`;
}
function councilCard(c) {
  const ids = ROLE_ORDER.filter(r => c.roles[r]);
  const mins = c.started && c.finished ? Math.max(1, Math.round((Date.parse(c.finished) - Date.parse(c.started)) / 60000)) : null;
  const shift = c.verdict_round1 && c.verdict_round1 !== c.verdict ? `<span class="shift">${esc(words(c.verdict_round1))} →</span>` : "";
  const rows = ids.map(id => {
    const r = c.roles[id], p = member(id);
    const target = id === "questioner" ? `data-view="questions"` : r.msg_id ? `data-msg="${esc(r.msg_id)}"` : "";
    return `<button class="vrow" type="button" ${target}>${logo(p)}<span class="nm">${esc(p.name)}</span><span class="what">${roleLine(id, r)}</span></button>`;
  }).join("");
  const shown = c.roles.referee?.sum?.shown;
  const foot = [shown ? `<div><span class="lab">What the evidence shows: </span>${esc(shown)}</div>` : "", debateMap(c)].filter(Boolean).join("");
  return `<section class="card" aria-label="${esc(cap(c.stage))} council verdict"><div class="card-h"><b>${esc(cap(c.stage))} council</b>${c.topic && c.topic !== "main" ? `<span class="topic">${esc(c.topic)}</span>` : ""}<span>· ${ids.length} roles${mins ? ` · ${mins} min` : ""}</span>
    <span class="fin">${shift}${vtag(c.verdict)}</span></div><div class="vrows">${rows}</div>${foot ? `<div class="card-f">${foot}</div>` : ""}</section>`;
}
function chartHtml(ch) {
  if (!ch || !Array.isArray(ch.points) || ch.points.length < 2) return "";
  const pts = ch.points.filter(p => Number.isFinite(Number(p.value)));
  const unit = ch.unit ? ` ${esc(ch.unit)}` : "";
  const fmt = v => { const n = Number(v); return Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 1 ? n.toFixed(2) : n.toPrecision(3); };
  const head = `<div class="ct">${esc(ch.title || "")}${ch.unit ? ` (${esc(ch.unit)})` : ""}</div>`;
  if (ch.type === "line") {
    const vs = pts.map(p => Number(p.value)), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1, W = 320, H = 110, L = 8, R = 8, T = 10, B = 24;
    const X = i => L + (W - L - R) * (pts.length === 1 ? 0.5 : i / (pts.length - 1)), Y = v => T + (H - T - B) * (1 - (v - lo) / span);
    const line = pts.map((p, i) => `${X(i)},${Y(Number(p.value))}`).join(" ");
    return `<div class="chart">${head}<svg class="lchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(ch.title)}: ${esc(pts.map(p => `${p.label} ${p.value}`).join(", "))}">
      <polyline class="ln" points="${line}"/>${pts.map((p, i) => `<circle class="pt" cx="${X(i)}" cy="${Y(Number(p.value))}" r="4" data-tip="${esc(p.label)}: ${esc(fmt(p.value))}${unit}&#10;${esc(p.evidence || "")}"/>`).join("")}
      <text x="${X(0)}" y="${H - 6}" text-anchor="start">${esc(pts[0].label)}</text><text x="${X(pts.length - 1)}" y="${H - 6}" text-anchor="end">${esc(pts[pts.length - 1].label)}</text></svg></div>`;
  }
  const vs = pts.map(p => Number(p.value)), mn = Math.min(0, ...vs), mx = Math.max(0, ...vs), span = mx - mn || 1, z = (-mn / span) * 100;
  const lo0 = Math.min(...vs), hi0 = Math.max(...vs);
  if (lo0 > 0 && (hi0 - lo0) < 0.25 * hi0) {
    /* values close together: bars from zero would all look equal, so show dots on a zoomed axis */
    const pd = (hi0 - lo0 || hi0 || 1) * 0.15, a0 = lo0 - pd, a1 = hi0 + pd, X = v => (v - a0) / (a1 - a0) * 100;
    return `<div class="chart" role="img" aria-label="${esc(ch.title)}: ${esc(pts.map(p => `${p.label} ${p.value}`).join(", "))}">${head}${pts.map(p => {
      const v = Number(p.value);
      return `<div class="hbar" data-tip="${esc(p.label)}: ${esc(fmt(v))}${unit}&#10;${esc(p.evidence || "")}"><span class="bl">${esc(p.label)}</span><span class="track dots"><span class="dot" style="left:${X(v)}%"></span></span><span class="bv">${esc(fmt(v))}${unit}</span></div>`;
    }).join("")}<div class="hbar axis"><span class="bl"></span><span class="track ax"><span>${esc(fmt(a0))}</span><span>${esc(fmt(a1))}</span></span><span class="bv">axis not from 0</span></div></div>`;
  }
  return `<div class="chart" role="img" aria-label="${esc(ch.title)}: ${esc(pts.map(p => `${p.label} ${p.value}`).join(", "))}">${head}${pts.map(p => {
    const v = Number(p.value), w = Math.abs(v) / span * 100;
    return `<div class="hbar" data-tip="${esc(p.label)}: ${esc(fmt(v))}${unit}&#10;${esc(p.evidence || "")}"><span class="bl">${esc(p.label)}</span><span class="track">${mn < 0 ? `<span class="zero" style="left:${z}%"></span>` : ""}<span class="fill${v < 0 ? " neg" : ""}" style="left:${v < 0 ? z - w : z}%;width:${Math.max(w, 0.8)}%"></span></span><span class="bv">${esc(fmt(v))}${unit}</span></div>`;
  }).join("")}</div>`;
}
function chartFor(msgId) {
  for (const c of state.data?.council || []) for (const r of Object.values(c.roles || {})) if (r.msg_id === msgId && r.sum?.chart) return chartHtml(r.sum.chart);
  return "";
}
function measuredMap() {
  const M = [], L = state.data?.ledger;
  for (const r of rows()) for (const [k, lab] of [["metric_val", L?.metric || "metric"], ["std", "spread"]]) {
    const v = Number(r[k]);
    if (r[k] !== "" && r[k] != null && Number.isFinite(v)) M.push([v, `${r.exp_id} ${lab}`]);
  }
  return M;
}
function markMeasured(html) {
  const M = measuredMap();
  if (!M.length) return html;
  return html.replace(/(^|>)([^<]+)/g, (all, a, txt) => a + txt.replace(/(^|[^\w.])(\d+\.\d{2,})(?![\w.])/g, (x, pre, num) => {
    const v = parseFloat(num), tol = 0.5 * Math.pow(10, -num.split(".")[1].length) + 1e-12;
    const hit = M.find(([k]) => Math.abs(k - v) <= tol);
    return hit ? `${pre}<span class="meas" data-tip="Measured: ${esc(hit[1])} in the run ledger">${num}</span>` : x;
  }));
}
function runsChart(L) {
  const rs = rows().filter(r => Number.isFinite(Number(r.metric_val)));
  if (rs.length < 2) return "";
  const W = 320, H = 132, Lm = 46, R = 10, T = 12, B = 22;
  const lows = rs.map(r => Number(r.metric_val) - (Number(r.std) || 0)), highs = rs.map(r => Number(r.metric_val) + (Number(r.std) || 0));
  let lo = Math.min(...lows), hi = Math.max(...highs); const pad = (hi - lo || Math.abs(hi) || 1) * 0.12; lo -= pad; hi += pad;
  const X = i => Lm + 12 + (W - Lm - R - 20) * (rs.length === 1 ? 0.5 : i / (rs.length - 1));
  const Y = v => T + (H - T - B) * (L.goal === "min" ? (v - lo) / (hi - lo) : 1 - (v - lo) / (hi - lo));
  const base = {};
  for (const r of rs) { const sc = r.scale || "full"; if (r.decision === "BASELINE" && !(sc in base)) base[sc] = Number(r.metric_val); }
  const scales = Object.keys(base);
  const baseLines = scales.map(sc => `<line class="base" x1="${Lm}" x2="${W - R}" y1="${Y(base[sc])}" y2="${Y(base[sc])}"/><text x="${W - R}" y="${Y(base[sc]) - 4}" text-anchor="end">${scales.length > 1 ? esc(sc) + " " : ""}baseline</text>`).join("");
  const grid = [hi - pad, lo + pad].map(v => `<line class="grid" x1="${Lm}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${Lm - 6}" y="${Y(v) + 4}" text-anchor="end">${fmtNum(v)}</text>`).join("");
  const dots = rs.map((r, i) => {
    const v = Number(r.metric_val), sd = Number(r.std) || 0, cx = X(i), cy = Y(v), al = alarmsOf(r);
    const best = L.best && L.best.exp_id === r.exp_id;
    const tip = `${r.exp_id} · ${r.scale || "full"} · ${fmtNum(v)}${sd ? ` ± ${fmtNum(sd)}` : ""}${r.n_seeds ? ` · ${r.n_seeds} seed${r.n_seeds == 1 ? "" : "s"}` : ""}&#10;${words(r.decision)}${al.length ? ` · ${al.length} alarm${al.length > 1 ? "s" : ""}` : ""}`;
    return `<g data-exp="${esc(r.exp_id)}" data-tip="${esc(tip)}">${sd ? `<line class="err" x1="${cx}" x2="${cx}" y1="${Y(v - sd)}" y2="${Y(v + sd)}"/>` : ""}
      <rect x="${cx - 10}" y="${T}" width="20" height="${H - T - B}" fill="transparent"/>${best ? `<circle class="ring" cx="${cx}" cy="${cy}" r="8"/>` : ""}
      <circle class="pt ${decisionClass(r.decision)}" cx="${cx}" cy="${cy}" r="4"/></g>`;
  }).join("");
  const trend = `<polyline class="trend" points="${rs.map((r, i) => `${X(i)},${Y(Number(r.metric_val))}`).join(" ")}"/>`;
  const ticks = rs.length <= 8 ? rs.map((r, i) => `<text x="${X(i)}" y="${H - 6}" text-anchor="middle">${esc(r.exp_id.replace(/^exp/, ""))}</text>`).join("") : "";
  return `<svg class="rchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(L.metric)} for each run; ${L.goal === "min" ? "lower" : "higher"} is better, drawn higher on the chart">${grid}${baseLines}${trend}${dots}${ticks}</svg>
    <div class="legend" style="margin-top:6px"><span class="s-agree"><b class="ld"></b>kept</span><span style="color:var(--warn)"><b class="ld"></b>provisional</span><span style="color:var(--bad)"><b class="ld"></b>reverted</span><span><b class="ld ring"></b>best</span></div>`;
}
function scaleNotes(L) {
  const by = L.best_by_scale || {};
  const keys = ["full", "mid", "tiny"].filter(k => by[k]);
  const lines = [];
  const b = L.best;
  if (b) {
    const same = rows().filter(r => (r.scale || "full") === (b.scale || "full"));
    if (b.decision === "BASELINE" && same.length === 1) lines.push(`First run at ${esc(b.scale || "full")} scale: nothing compared against it yet.`);
  }
  if (keys.length > 1) lines.push(...keys.map(k => `${esc(k)}: <b>${fmtNum(by[k].metric_val)}</b> ${esc(by[k].exp_id)}`));
  return lines.length ? `<div class="scales">${lines.map(l => `<div>${l}</div>`).join("")}</div>` : "";
}
function sessionsView() {
  const list = state.data?.sessions || [], cur = state.data?.session;
  const when = t => { const d = new Date(t); return isNaN(d) ? "" : d.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }); };
  const row = (id, title, meta) => `<li><button type="button" class="${id === cur ? "on" : ""}" data-session="${esc(id)}"><span class="st">${esc(title)}</span><span class="sm">${esc(meta)}</span></button></li>`;
  const body = list.length
    ? `<p style="margin:0 0 10px;font-size:12.5px;color:var(--muted)">Each chat or new try is its own session. Memory and runs are shared.</p><ul class="sess">${list.map((x, i) => row(x.id, x.title || "Untitled", (i === 0 ? "Latest · " : "") + when(x.started))).join("")}${row("earlier", "Earlier", "Before sessions")}</ul>`
    : `<p style="color:var(--muted)">One session so far. A new chat starts a new one.</p>`;
  return { title: "Sessions", body };
}
function pickSession(id) {
  const latest = state.data?.sessions?.[0]?.id;
  state.session = id === latest ? null : id;
  const u = new URL(location.href);
  if (state.session) u.searchParams.set("session", state.session); else u.searchParams.delete("session");
  history.replaceState(null, "", u);
  state.sig = null;
  state.view = { kind: "runs" };
  poll(true);
}
function questionsView() {
  const qs = state.data?.questions || [];
  const ids = new Set(qs.map(q => q.id)), kids = {}, roots = [];
  for (const q of qs) { if (q.parent && ids.has(q.parent)) (kids[q.parent] ||= []).push(q); else roots.push(q); }
  roots.reverse();  /* newest line of questioning first */
  const st = q => q.status === "resolved" ? "resolved" : q.status || "open";
  const label = { open: "open", answered: "answered, waiting for the Socratic Questioner", resolved: "settled", reopened: "reopened", checked: "settled" };
  const node = q => `<li class="qn"><div class="qh"><span class="qdot ${esc(st(q))}" title="${esc(label[st(q)] || st(q))}"></span><span>${q.level && q.level !== "detail" ? `<span class="lab">${esc(q.level[0].toUpperCase() + q.level.slice(1))} · </span>` : ""}${esc(q.text)}</span></div>
    ${q.answer ? `<div class="qa"><span class="lab">${q.by && q.by !== "builder" ? esc(q.by[0].toUpperCase() + q.by.slice(1)) + " answered: " : "Answer: "}</span>${markMeasured(esc(q.answer))}${q.evidence ? ` <span class="ev">${esc(q.evidence)}</span>` : ""}</div>` : ""}
    ${q.resolution ? `<div class="qa"><span class="lab">${q.resolution.startsWith("followed up") ? "" : "Settled: "}</span>${esc(q.resolution.replace(/^settled by the Socratic Questioner:\s*/, ""))}</div>` : ""}
    ${kids[q.id] ? `<ul class="qt">${kids[q.id].map(node).join("")}</ul>` : ""}</li>`;
  const n = k => qs.filter(q => st(q) === k).length;
  const counts = `<div class="qcount"><span><span class="qdot" style="display:inline-block;margin:0 6px 0 0;vertical-align:-1px"></span><b>${n("open")}</b> open</span>
    <span><span class="qdot answered" style="display:inline-block;margin:0 6px 0 0;vertical-align:-1px"></span><b>${n("answered")}</b> answered</span>
    <span><span class="qdot resolved" style="display:inline-block;margin:0 6px 0 0;vertical-align:-1px"></span><b>${n("resolved") + n("checked")}</b> settled</span></div>`;
  const body = qs.length ? `<section class="sect">${counts}</section><section class="sect"><ul class="qt">${[...roots].reverse().map(node).join("")}</ul></section>`
    : `<section class="sect"><p class="quiet" style="margin:0">No questions yet. The Socratic Questioner's questions, your answers and its follow-ups appear here as a tree.</p></section>`;
  return { title: "Questions", body };
}
function questionsSummary() {
  const qs = state.data?.questions || [];
  if (!qs.length) return "";
  const open = qs.filter(q => (q.status || "open") === "open").length, ans = qs.filter(q => q.status === "answered").length;
  return `<section class="sect"><div class="label"><span>Socratic questions <span class="n">${qs.length}</span></span></div>
    <div class="qcount"><span><b>${open}</b> open</span><span><b>${ans}</b> answered</span><span><b>${qs.length - open - ans}</b> settled</span></div>
    <button class="btn qbtn" type="button" data-view="questions">Open the question tree</button></section>`;
}
(() => {
  const tip = document.createElement("div");
  tip.className = "tip"; tip.setAttribute("role", "tooltip"); document.body.appendChild(tip);
  document.addEventListener("mouseover", e => {
    const t = e.target.closest?.("[data-tip]");
    if (!t) { tip.classList.remove("on"); return; }
    tip.textContent = t.getAttribute("data-tip");
    const r = t.getBoundingClientRect();
    tip.classList.add("on");
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + "px";
    tip.style.top = (r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8) + "px";
  });
})();

/* ---------- Header ---------- */
function renderHeader(d) {
  $("title").innerHTML = `<span class="tt">${esc(d.title || "MnM")}</span>`; $("title").title = d.title || "MnM";
  const L = d.ledger, n = L ? L.rows.length : 0;
  $("sub").textContent = n ? `${n} run${n === 1 ? "" : "s"}` : "No runs yet";
  $("bestBtn").innerHTML = L && L.best
    ? `<span class="lbl">Best ${esc(L.metric)}</span><span class="num">${fmtNum(L.best.metric_val)}</span>`
    : `<span>Runs</span>`;
  $("teamBtn").innerHTML = TEAM.map(id => { const p = member(id); return `<span class="mini${id === "watchdog" ? " watch" : ""}${busy(p) ? " busy" : ""}">${logo(p)}</span>`; }).join("");
  const working = TEAM.map(member).filter(busy).map(p => p.name);
  $("teamBtn").title = working.length ? `Team · ${working.join(", ")} working` : "Team";
}

/* ---------- Feed ---------- */
function samePost(a, b) {  /* older MnM split one post on || into ids m_<ms>_<pid> with consecutive ms */
  const pa = /^m_(\d+)_(\d+)$/.exec(a.id || ""), pb = /^m_(\d+)_(\d+)$/.exec(b.id || "");
  return !!(pa && pb && pa[2] === pb[2] && +pb[1] - +pa[1] >= 0 && +pb[1] - +pa[1] <= 5);
}
function groupsOf(msgs) {
  const groups = [];
  for (const m of msgs) {
    const last = groups[groups.length - 1];
    const solo = m.who === "system" || m.who === "watchdog" || m.ask || (last && last.items[0].ask);
    if (last && !solo && last.who === m.who && !m.reply_to && samePost(last.items[last.items.length - 1], m)) last.items.push(m);
    else groups.push({ who: m.who, items: [m] });
  }
  return groups;
}
function eventHtml(m, fresh) {
  const lines = String(m.text).split("\n");
  const head = lines[0].replace(/:\s*$/, "");
  const rest = lines.slice(1).join("\n").trim();
  const open = state.open.has(m.id);
  const headHtml = esc(head).replace(/^(\S+)/, "<b>$1</b>");
  return `<div class="event ${ruleOf(m.exp_id) || "rule-open"}${open ? " open" : ""}${fresh ? " new" : ""}" data-ids="${esc(m.id)}">
    <button class="ev-line" type="button" data-toggle="${esc(m.id)}" aria-expanded="${open}"${rest ? "" : " disabled"}>
      <span class="ev-ic">${WATCH_SVG}</span><span class="ev-text">${headHtml}</span>${rest ? `<span class="chev">${ICON.chev}</span>` : ""}<time class="mono">${esc(m.time || "")}</time>
    </button>
    ${rest ? `<div class="ev-body"><div><div class="body">${render(rest)}</div></div></div>` : ""}
  </div>`;
}
const ROLE_IDS = ["scout", "reviewer", "questioner", "referee"];
function renderFeed(d, stick) {
  const feed = $("feed"), col = $("feedCol");
  const nearBottom = feed.scrollHeight - feed.scrollTop - feed.clientHeight < 80;
  const msgs = (d.messages || []).filter(m => m.text);
  if (!msgs.length) {
    col.innerHTML = `<div class="empty"><h2>The team posts here as it works</h2><p>Ask something to get started.</p><div class="suggest">${[
      ["builder", "@builder check the setup and plan the first step"],
      ["scout", "@scout find prior work that already solves this"],
      ["questioner", "@questioner what would prove the best result is real?"],
      ["referee", "@referee is this comparison fair, and is the result worth anything?"],
    ].map(([id, t]) => `<button type="button" data-suggest="${esc(t)}">${tile(member(id))}<span>${esc(t)}</span></button>`).join("")}</div></div>`;
    state.first = false;
    return;
  }
  const byId = Object.fromEntries(msgs.map(m => [m.id, m]));
  let anyNew = false;
  const html = [];
  const cards = new Set();
  for (const g of groupsOf(msgs)) {
    const head = g.items[0];
    const fresh = !state.first && g.items.some(m => !state.seen.has(m.id));
    anyNew = anyNew || fresh;
    if (g.who === "system") { html.push(`<div class="divider${fresh ? " new" : ""}">${esc(head.text)}</div>`); continue; }
    if (g.who === "watchdog") { html.push(eventHtml(head, fresh)); continue; }
    if (head.ask) { html.push(askCard(head, fresh)); continue; }
    const job = jobOf(g.items);
    if (job && !cards.has(job)) { cards.add(job); const c = councilOf(job); if (c && c.stage !== "chat" && c.status === "done") html.push(councilCard(c)); }
    const ids = g.items.map(m => m.id).join(" ");
    const body = `<div class="body">${g.items.map(m => markMeasured(render(m.text)) + chartFor(m.id)).join("")}</div>`;
    const q = head.reply_to && byId[head.reply_to] ? `<div class="quote">↳ ${esc(member(byId[head.reply_to].who).name)}: ${esc(plain(byId[head.reply_to].text, 90))}</div>` : "";
    if (g.who === "user") {
      html.push(`<article class="msg me${fresh ? " new" : ""}" data-ids="${esc(ids)}"><div class="bubble">${q}${body}</div><div class="me-meta">You${head.time ? " · " + esc(head.time) : ""}</div></article>`);
      continue;
    }
    const p = member(g.who, head);
    const exp = head.exp_id;
    const ev = [...g.items].reverse().find(m => m.evidence || m.artifact);
    const model = modelLabel(p);
    const tools = [
      `<button class="tb" type="button" data-reply="${esc(p.id)}" title="Reply to ${esc(p.name)}" aria-label="Reply to ${esc(p.name)}">${ICON.reply}</button>`,
      ev ? `<button class="tb" type="button" data-msg="${esc(ev.id)}" title="Details: findings, sources, debate, full reply" aria-label="Details">${ICON.doc}</button>` : "",
    ].join("");
    html.push(`<article class="msg ${ruleOf(exp)}${fresh ? " new" : ""}" data-ids="${esc(ids)}">${tile(p)}<div class="mc">
      <div class="sig"><button class="role" type="button" data-who="${esc(p.id)}" title="${esc(model)}">${esc(p.name)}</button>${exp ? `<button class="run-ref" type="button" data-exp="${esc(exp)}">${esc(exp)}</button>` : ""}<time class="mono">${esc(head.time || "")}</time></div>
      ${q}${g.items.some(m => m.unverified) ? `<div class="unver">Posted by the Builder in the ${esc(p.name)}'s name, not by a council</div>` : ""}${body}</div><div class="tools">${tools}</div></article>`);
  }
  const top = feed.scrollTop;
  const focus = document.activeElement?.closest?.(".ask") ? { id: document.activeElement.id, a: document.activeElement.selectionStart, b: document.activeElement.selectionEnd } : null;
  col.innerHTML = html.join("");
  if (focus && focus.id && $(focus.id)) { const el = $(focus.id); el.focus(); try { el.setSelectionRange(focus.a, focus.b); } catch (e) {} }
  msgs.forEach(m => state.seen.add(m.id));
  if (stick || nearBottom || state.first) { feed.scrollTop = feed.scrollHeight; $("jump").classList.remove("on"); }
  else { feed.scrollTop = top; if (anyNew) $("jump").classList.add("on"); }
  state.first = false;
}
const DOING = { scout: "searching prior work", reviewer: "checking the evidence", questioner: "drafting questions", referee: "hunting for garbage" };
function since(iso) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return "";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function renderTyping(d) {
  d = d || state.data || {};
  const el = $("typing");
  const out = [];
  const running = (d.council || []).filter(c => c.status === "running");
  const inCouncil = new Set();
  for (const c of running) {
    const roles = Object.entries(c.roles || {}).filter(([, r]) => r.phase && r.phase !== "done");
    roles.forEach(([id]) => inCouncil.add(id));
    const names = roles.map(([id]) => member(id).name);
    const list = names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
    const redo = roles.filter(([, r]) => r.phase === "rewriting").map(([id, r]) => `<span title="${esc((r.rejected_for || []).join(" · "))}">${esc(member(id).name)} is redoing a rejected reply</span>`);
    const verb = c.round === "recording" ? `Recording the ${esc(c.stage)} verdict` : c.stage === "chat" ? `${esc(list)} ${names.length === 1 ? "is" : "are"} replying to you`
      : c.round === "debate" ? `${esc(list)} ${names.length === 1 ? "is" : "are"} debating` : `${esc(list)} ${names.length === 1 ? "is" : "are"} reviewing`;
    out.push(`<span class="act"><span class="dots"><i></i><i></i><i></i></span><span>${verb}${c.topic && c.topic !== "main" ? ` (${esc(c.topic)})` : ""}${redo.length ? " · " + redo.join(" · ") : ""}</span><span class="t">${since(c.started)}</span></span>`);
  }
  const typers = (d.typing || []).filter(id => !inCouncil.has(id)).map(id => member(id));
  if (typers.length) {
    const names = typers.map(p => `<b>${esc(p.name)}</b>`);
    const list = names.length === 1 ? names[0] : names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
    out.unshift(`<span class="act"><span class="dots"><i></i><i></i><i></i></span><span>${list} ${names.length === 1 ? "is" : "are"} working</span></span>`);
  }
  if (!out.length) { el.classList.remove("on"); el.innerHTML = ""; return; }
  el.innerHTML = out.join("");
  el.classList.add("on");
}
setInterval(() => renderTyping(), 1000);
function markSelected() {
  const v = state.view;
  document.querySelectorAll("#sideBody .run[data-exp]").forEach(b => b.classList.toggle("on", v.kind === "run" && b.dataset.exp === v.id));
}
function jumpTo(msgId) {
  const el = [...document.querySelectorAll("#feedCol [data-ids]")].find(a => a.dataset.ids.split(" ").includes(msgId));
  if (!el) return;
  if (narrow()) closeSide();
  el.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 1200);
}
$("feed").addEventListener("scroll", () => {
  const f = $("feed");
  if (f.scrollHeight - f.scrollTop - f.clientHeight < 80) $("jump").classList.remove("on");
  closePop();
});
$("jump").onclick = () => { const f = $("feed"); f.scrollTo({ top: f.scrollHeight, behavior: "smooth" }); $("jump").classList.remove("on"); };

/* ---------- Side panel ---------- */
let lastFocus = null;
function openSide() {
  if (narrow()) {
    if ($("side").classList.contains("open")) return;
    lastFocus = document.activeElement;
    $("side").classList.add("open");
    $("scrim").classList.add("open");
  } else if ($("app").classList.contains("side-off")) setSideWide(true);
}
function closeSide() {
  if (narrow()) {
    $("side").classList.remove("open");
    $("scrim").classList.remove("open");
    if (lastFocus && document.contains(lastFocus)) lastFocus.focus({ focusVisible: false });
  } else setSideWide(false);
}
function setSideWide(on) {
  $("app").classList.toggle("side-off", !on);
  $("bestBtn").setAttribute("aria-expanded", String(on));
  store.set("mnm-side", on ? "on" : "off");
}
function show(view, dir = "fwd") {
  state.view = view;
  renderSide(dir);
  openSide();
  $("sideBody").scrollTop = 0;
}
function renderSide(dir) {
  const v = state.view;
  const out = v.kind === "run" ? runView(v.id) : v.kind === "agent" ? agentView(v.id) : v.kind === "evidence" ? evidenceView(v.msg) : v.kind === "questions" ? questionsView() : v.kind === "sessions" ? sessionsView() : runsView();
  $("sideTitle").innerHTML = out.title;
  const body = $("sideBody");
  body.innerHTML = out.body;
  $("backBtn").hidden = v.kind === "runs";
  $("sideHead").classList.toggle("deep", v.kind !== "runs");
  if (dir) { body.classList.remove("fwd", "back"); void body.offsetWidth; body.classList.add(dir); }
  markSelected();
}

function runsView() {
  const L = state.data?.ledger;
  const parts = [];
  if (L && L.best) {
    parts.push(`<section class="sect"><div class="label"><span>Best ${esc(L.metric)}</span><span>${L.goal === "min" ? "lower" : "higher"} is better</span></div>
      <div class="big">${fmtNum(L.best.metric_val)}</div>
      <button class="best-link" type="button" data-exp="${esc(L.best.exp_id)}"><span class="mono">${esc(L.best.exp_id)}</span> · ${esc(L.best.hypothesis || "")}</button>
      ${scaleNotes(L)}${runsChart(L)}</section>`);
  }
  const all = [...rows()].reverse();
  parts.push(`<section class="sect"><div class="label"><span>All runs <span class="n">${all.length}</span></span></div>${all.length ? `<div class="list">${all.map(r => {
    const n = alarmsOf(r).length;
    const note = L?.best?.exp_id === r.exp_id ? `<span class="note">best</span>` : n ? `<span class="note warn">${n} alarm${n > 1 ? "s" : ""}</span>` : `<span class="note">${esc(words(r.decision))}</span>`;
    return `<button class="run rule-${decisionClass(r.decision)}" type="button" data-exp="${esc(r.exp_id)}"><span><span class="id">${esc(r.exp_id)}</span>${note}</span><span class="val">${fmtNum(r.metric_val)}</span><span class="hyp">${esc(r.hypothesis || "")}</span></button>`;
  }).join("")}</div>` : `<p class="quiet" style="margin:0">No runs yet. They appear here when the Builder logs them.</p>`}</section>`);
  parts.push(questionsSummary());
  return { title: "Runs", body: parts.join("") };
}
function thread(list) {
  if (!list.length) return `<p class="quiet" style="margin:0">No messages yet.</p>`;
  return `<div class="thread">${list.map(m => { const p = member(m.who, m); return `<button type="button" data-jump="${esc(m.id)}"><span class="sig"><span class="role">${esc(p.name)}</span><time class="mono">${esc(m.time || "")}</time></span><span class="ex">${esc(plain(m.text, 200))}</span></button>`; }).join("")}</div>`;
}
function runView(id) {
  const r = runRow(id);
  const L = state.data?.ledger || {};
  const msgs = (state.data?.messages || []).filter(m => m.exp_id === id && m.text);
  const parts = [];
  if (!r) {
    parts.push(`<section class="sect"><div class="runhead rule-none"><div class="big" style="font-size:22px">${esc(id)}</div><div class="state">Not in the ledger yet. It appears once the run is logged.</div></div></section>`);
  } else {
    const gap = r.train_val ? Math.abs(Number(r.metric_val) - Number(r.train_val)).toFixed(4) : null;
    const delta = r.delta_vs_best ? `${Number(r.delta_vs_best) >= 0 ? "+" : ""}${fmtNum(r.delta_vs_best)} vs best` : "";
    parts.push(`<section class="sect"><div class="runhead rule-${decisionClass(r.decision)}">
      <div class="label" style="margin-bottom:4px"><span>${esc(L.metric || "metric")}</span></div>
      <div class="big">${fmtNum(r.metric_val)}${r.metric_std ? `<span class="quiet" style="font-size:14px"> ± ${fmtNum(r.metric_std)}</span>` : ""}</div>
      <div class="state">${esc(cap(words(r.decision) || "—"))}${delta ? " · " + delta : ""}</div>
      <div class="hyp">${esc(r.hypothesis || "No hypothesis recorded.")}</div></div></section>`);
    const al = alarmsOf(r);
    if (al.length) parts.push(`<section class="sect"><div class="label"><span>Alarms <span class="n">${al.length}</span></span></div>${al.map(a => `<div class="alarm">${esc(a)}</div>`).join("")}</section>`);
    parts.push(`<section class="sect"><div class="label"><span>Details</span></div><dl class="facts">
      ${r.train_val ? `<dt>Train</dt><dd class="num">${fmtNum(r.train_val)} (gap ${gap})</dd>` : ""}
      ${r.secondary ? `<dt>Also</dt><dd class="num">${esc(r.secondary)}</dd>` : ""}
      ${r.p_value ? `<dt>p-value</dt><dd class="num">${fmtNum(r.p_value)}</dd>` : ""}
      <dt>Scale</dt><dd>${esc(r.scale || "full")}, ${esc(r.n_seeds || 1)} seed${r.n_seeds == 1 || !r.n_seeds ? "" : "s"}${r.kind && r.kind !== "optimize" ? `, ${esc(r.kind)}` : ""}</dd>
      <dt>Gate checks</dt><dd>${r.leak_checked === "yes" ? "Passed" : "Not run"}</dd>
      <dt>Wall time</dt><dd class="num">${Number(r.wall_s || 0).toFixed(1)} s</dd>
      ${r.git_sha ? `<dt>Commit</dt><dd class="num">${esc(r.git_sha)}</dd>` : ""}
    </dl></section>`);
  }
  parts.push(`<section class="sect"><div class="label"><span>Discussion <span class="n">${msgs.length}</span></span></div>${thread(msgs)}</section>`);
  return { title: `<span class="mono" style="font-size:13.5px">${esc(id)}</span>`, body: parts.join("") };
}
function agentView(id) {
  const p = member(id);
  const msgs = (state.data?.messages || []).filter(m => m.who === id && m.text).slice(-5).reverse();
  const watch = id === "watchdog";
  const parts = [`<section class="sect"><div class="who-head">${tile(p)}<div><b>${esc(p.name)}</b><span class="mono quiet">${esc(modelLabel(p) || "")}</span></div></div>
    <p class="lead">${esc(p.role)}</p>${watch ? "" : `<div class="actions"><button class="btn primary" type="button" data-reply="${esc(id)}">Message ${esc(p.name)}</button></div>`}</section>`];
  parts.push(`<section class="sect"><div class="label"><span>Details</span></div><dl class="facts">${watch
    ? `<dt>Source</dt><dd>Alarms from <span class="mono">ledger.py</span></dd><dt>Cost</dt><dd>No model, 0 tokens</dd>`
    : `<dt>Status</dt><dd>${esc(cap(p.status))}</dd><dt>Working on</dt><dd>${esc(p.task || "—")}</dd><dt>Provider</dt><dd>${esc(p.providerName || "—")}</dd><dt>Tokens</dt><dd class="num">${fmtTokens(p.tokens)}</dd>`}</dl></section>`);
  parts.push(`<section class="sect"><div class="label"><span>Recent messages</span></div>${thread(msgs)}</section>`);
  return { title: esc(p.name), body: parts.join("") };
}
const SEV = { critical: "bad", major: "warn", minor: "" };
const VERDICT = { PASS: "good", FIX_FIRST: "warn", KILL: "bad", DONE: "good", INCOMPLETE: "", INCONCLUSIVE: "warn", ACCEPT: "good", MAJOR_REVISION: "warn", REJECT: "bad" };
const SEV2 = { fatal: "bad", major: "warn", minor: "" };
const STANCE = { agree: ["good", "Agrees with"], dispute: ["bad", "Disputes"], refine: ["info", "Refines"] };
function loadCouncil(job) {
  const c = state.councils[job];
  const live = (state.data?.council || []).find(x => x.job === job);
  if (c && (c.loading || (c.data && !(live && live.status === "running")) || Date.now() - c.at < 2500)) return c.data;
  state.councils[job] = { ...(c || {}), loading: true, at: Date.now() };
  fetch(`/api/council?job=${encodeURIComponent(job)}`, { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(data => {
    state.councils[job] = { data, at: Date.now(), loading: false };
    if (state.view.kind === "evidence") renderSide(null);
  }).catch(() => { state.councils[job] = { data: null, at: Date.now(), loading: false }; });
  return c?.data;
}
function evText(ev) { return /^\s*ran:/i.test(ev || "") ? `${esc(ev)} <span class="quiet">(run by the model, not rerun by MnM)</span>` : esc(ev || ""); }
function linkify(url, text) { return /^https?:\/\//.test(url || "") ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(text || url)}</a>` : esc(text || url || ""); }
function councilDetail(m, job) {
  const rec = loadCouncil(job);
  if (!rec) return `<section class="sect"><p class="quiet" style="margin:0">${state.councils[job]?.loading ? "Loading the council…" : "This council's record is gone."}</p></section>`;
  const slot = rec.roles?.[m.who] || {};
  const isDebate = slot.debate && slot.debate.msg_id === m.id;
  const part = isDebate ? slot.debate : slot;
  const data = part.parsed || {};
  const out = [];
  if (m.who === "reviewer" && !isDebate && data.verdict) {
    const after = rec.verdict && rec.verdict !== data.verdict ? ` <span>then <span class="tag ${VERDICT[rec.verdict] || ""}">${esc(words(rec.verdict))}</span> after the debate</span>` : "";
    out.push(`<section class="sect"><div class="verdict"><span class="tag ${VERDICT[data.verdict] || ""}">${esc(words(data.verdict))}</span>${after}</div></section>`);
  }
  if (m.who === "referee" && !isDebate && data.verdict) {
    out.push(`<section class="sect"><div class="verdict"><span class="tag ${VERDICT[data.verdict] || ""}">${esc(words(data.verdict))}</span></div>${data.shown ? `<div class="body" style="margin-top:8px">What it actually shows: ${esc(data.shown)}</div>` : ""}</section>`);
  }
  if (isDebate && (m.who === "reviewer" || m.who === "referee") && data.verdict) {
    out.push(`<section class="sect"><div class="verdict"><span>Verdict after the debate</span><span class="tag ${VERDICT[data.verdict] || ""}">${esc(words(data.verdict))}</span></div></section>`);
  }
  const list = (label, arr, fn) => arr && arr.length ? out.push(`<section class="sect"><div class="label"><span>${label} <span class="n">${arr.length}</span></span></div><ul class="items">${arr.map(fn).join("")}</ul></section>`) : 0;
  if (isDebate) {
    list("Debate", data.responses, r => { const [cls, verb] = STANCE[r.stance] || ["", r.stance]; return `<li><div class="ih"><span class="tag ${cls}">${esc(verb)}</span><span>the ${esc(member(r.to).name)}</span></div>
      ${r.about ? `<div class="sub">On: ${esc(r.about)}</div>` : ""}<div>${esc(r.point || "")}</div>${r.evidence ? `<div class="ev">${linkify(r.evidence)}</div>` : ""}</li>`; });
  } else if (m.who === "reviewer") {
    list("Findings", data.findings, f => `<li><div class="ih">${f.severity ? `<span class="tag ${SEV[f.severity] || ""}">${esc(f.severity)}</span>` : ""}<span>${esc(f.issue || "")}</span></div>
      <div class="ev">${evText(f.evidence)}</div>${f.falsification_test ? `<div class="sub">Test that would settle it: ${esc(f.falsification_test)}</div>` : ""}</li>`);
    list("Checked and correct", data.verified, v => `<li><span class="ev">${esc(v)}</span></li>`);
  } else if (m.who === "referee") {
    list("Weaknesses", data.weaknesses, w => `<li><div class="ih">${w.severity ? `<span class="tag ${SEV2[w.severity] || ""}">${esc(w.severity)}</span>` : ""}<span>${esc(words(w.kind || ""))}: ${esc(w.issue || "")}</span></div>
      <div class="ev">${evText(w.evidence)}</div>${w.needed ? `<div class="sub">Needed: ${esc(w.needed)}</div>` : ""}</li>`);
    if (data.would_change_mind) out.push(`<section class="sect"><div class="label"><span>Would change its mind</span></div><div class="body">${esc(data.would_change_mind)}</div></section>`);
    list("Checklist", (data.checked || []).filter(c => c.status !== "problem"), c => `<li><div class="sub">${esc(words(c.kind || ""))} · ${esc(c.status || "")}: ${esc(c.how || "")}</div></li>`);
  } else if (m.who === "questioner") {
    list("Questions", data.questions, q => `<li><div>${esc(q.q || q)}</div>${q.targets ? `<div class="sub">About: ${esc(q.targets)}</div>` : ""}${q.parent ? `<div class="ev">follows ${esc(q.parent)}</div>` : ""}</li>`);
    list("Contradictions", data.disagreements, x => `<li>${esc(x)}</li>`);
  } else if (m.who === "scout") {
    list("Sources", data.findings, f => `<li><div class="ih">${f.status ? `<span class="tag ${f.status === "EXISTS" ? "good" : f.status === "PARTIAL" ? "warn" : ""}">${esc(words(f.status))}</span>` : ""}${linkify(f.url, f.title || f.url)}</div>
      ${f.mechanism ? `<div>${esc(f.mechanism)}</div>` : ""}${f.limits ? `<div class="sub">Limits here: ${esc(f.limits)}</div>` : ""}</li>`);
    if (data.best_known) out.push(`<section class="sect"><div class="label"><span>Best known</span></div><div class="body">${esc(data.best_known)}</div></section>`);
  }
  if (!isDebate && data.chart) out.push(`<section class="sect">${chartHtml(data.chart)}</section>`);
  if (!isDebate) { const live = councilOf(job); if (live && (m.who === "reviewer" || m.who === "referee") && live.edges?.length) out.push(`<section class="sect"><div class="label"><span>Debate</span></div>${debateMap(live)}</section>`); }
  const rejected = (part.attempts || []).filter(a => a.errors && a.errors.length || a.error);
  if (rejected.length) list("Sent back", rejected, a => `<li><div class="ih"><span class="tag ${a.error ? "bad" : "warn"}">${a.error ? "failed" : "rejected"}</span></div>${a.error ? `<div class="sub">${esc(a.error)}</div>` : a.errors.map(x => `<div class="sub">${esc(x)}</div>`).join("")}</li>`);
  const roles = Object.entries(rec.roles || {});
  out.push(`<section class="sect"><div class="label"><span>Council</span></div><dl class="facts">
    <dt>Stage</dt><dd>${esc(rec.stage)}${rec.round === "debate" && rec.status === "running" ? " · debating" : ""}</dd>
    <dt>Verdict</dt><dd>${rec.verdict ? `<span class="tag ${VERDICT[rec.verdict] || ""}">${esc(words(rec.verdict))}</span>` : esc(rec.status === "running" ? "still running" : "—")}</dd>
    ${roles.map(([r, sl]) => `<dt>${esc(member(r).name)}</dt><dd><span class="tag ${sl.status === "OK" ? "good" : sl.status === "running" ? "" : "bad"}">${esc(words(sl.status))}</span>${sl.debate ? ` <span class="tag ${sl.debate.status === "OK" ? "info" : sl.debate.status === "running" ? "" : "bad"}">debate ${esc(words(sl.debate.status))}</span>` : ""} <span class="mono quiet">${esc(sl.model || "")}</span></dd>`).join("")}
    <dt>Job</dt><dd class="num">${esc(rec.job)}</dd></dl></section>`);
  if (part.reasoning) {
    const text = String(part.reasoning).replace(/```json[\s\S]*?```\s*$/, "").trim();
    if (text) out.push(`<section class="sect"><details class="raw"><summary>Full reply</summary><div class="body">${render(text)}</div></details></section>`);
  }
  return out.join("");
}
function evidenceView(msgId) {
  const m = (state.data?.messages || []).find(x => x.id === msgId);
  if (!m) return { title: "Details", body: `<section class="sect"><p class="quiet" style="margin:0">This message is no longer in the log.</p></section>` };
  const job = /^council:(c_[0-9a-f]+)/.exec(m.evidence || "")?.[1];
  if (job) {
    const p = member(m.who, m);
    return { title: "Details", body: `<section class="sect"><div class="label"><span>${esc(p.name)} · ${esc(m.time || "")}</span><span class="mono">${esc(p.model)}</span></div><div class="body">${render(m.text)}</div>
      <div class="actions"><button class="btn" type="button" data-jump="${esc(m.id)}">Show in chat</button></div></section>` + councilDetail(m, job) };
  }
  const p = member(m.who, m);
  const parts = [`<section class="sect"><div class="label"><span>${esc(p.name)} · ${esc(m.time || "")}</span></div><div class="body">${render(m.text)}</div>
    <div class="actions"><button class="btn" type="button" data-jump="${esc(m.id)}">Show in chat</button></div></section>`];
  const facts = [
    m.evidence && `<dt>Evidence</dt><dd>${esc(m.evidence)}</dd>`,
    m.artifact && `<dt>File</dt><dd class="num">${esc(m.artifact)}</dd>`,
    m.exp_id && `<dt>Run</dt><dd><button class="run-ref" type="button" data-exp="${esc(m.exp_id)}" style="font-size:12.5px">${esc(m.exp_id)}</button></dd>`,
    m.git_sha && `<dt>Commit</dt><dd class="num">${esc(m.git_sha)}</dd>`,
    m.session_id && `<dt>Session</dt><dd class="num">${esc(m.session_id)}</dd>`,
    m.provenance && `<dt>Source</dt><dd>${esc(cap(words(m.provenance)))}</dd>`,
  ].filter(Boolean);
  if (facts.length) parts.push(`<section class="sect"><div class="label"><span>Sources</span></div><dl class="facts">${facts.join("")}</dl></section>`);
  return { title: "Details", body: parts.join("") };
}


/* ---------- Ask cards: the team asks, you answer here ---------- */
const FAMILY = { claude: "Anthropic", codex: "OpenAI", gemini: "Google" };
function askOf(id) { return state.data?.asks?.[id]; }
function pickOf(a) {
  if (!state.picks[a.id]) state.picks[a.id] = { frontier: [...(a.current?.frontier || [])], routing: a.current?.routing || "cross-family" };
  return state.picks[a.id];
}
function famOf(spec) { const c = String(spec).split(":")[0]; return FAMILY[c] || ""; }
function askCard(m, fresh) {
  const a = askOf(m.ask) || { id: m.ask, kind: "text", status: "open", question: m.text };
  const p = member(m.who, m);
  const open = a.status === "open";
  const err = state.askErr[a.id] ? `<div class="err" role="alert">${esc(state.askErr[a.id])}</div>` : "";
  let ctl = "";
  if (!open) {
    const ans = a.answer || {};
    const said = a.kind === "secret" ? `Saved as <b class="mono">${esc(ans.saved || a.name)}</b>${ans.store === "file" ? " (MnM vault, not encrypted on this system)" : " in the system vault"}`
      : a.kind === "models" ? `Reviewers: <b class="mono">${esc((ans.frontier || []).join(", "))}</b> · ${esc(ans.routing === "same" ? "same family" : "different family")}`
      : `<b>${esc(ans.value || "")}</b>${ans.note ? ` · ${esc(ans.note)}` : ""}`;
    ctl = `<div class="done">${ICON.ok}<span>${said}</span></div>`;
  } else if (a.kind === "confirm" || a.kind === "choice") {
    ctl = `<div class="opts">${(a.options || []).map((o, k) => `<button class="btn${k === 0 ? " primary" : ""}" type="button" data-ask-opt="${esc(a.id)}" data-v="${esc(o)}">${esc(o)}</button>`).join("")}</div>
      <div class="row"><input type="text" id="note-${esc(a.id)}" data-draft="${esc(a.id)}:note" placeholder="${a.kind === "choice" ? "Or write your own answer, then press Enter" : "Add a note (optional)"}" value="${esc(state.drafts[a.id + ":note"] || "")}" aria-label="Note"></div>`;
  } else if (a.kind === "multi") {
    const sel = state.multi[a.id] || (state.multi[a.id] = []);
    ctl = `<div class="opts" role="group" aria-label="Pick any">${(a.options || []).map(o => `<button class="chip" type="button" aria-pressed="${sel.includes(o)}" data-mpick="${esc(a.id)}" data-v="${esc(o)}">${esc(o)}</button>`).join("")}</div>
      <div class="row"><input type="text" id="note-${esc(a.id)}" data-draft="${esc(a.id)}:note" placeholder="Anything else? (optional)" value="${esc(state.drafts[a.id + ":note"] || "")}" aria-label="Your own answer">
      <button class="btn primary" type="button" data-ask-send="${esc(a.id)}">Send</button></div>`;
  } else if (a.kind === "text") {
    ctl = `<div class="row"><input type="text" id="text-${esc(a.id)}" data-draft="${esc(a.id)}:text" placeholder="Your answer" value="${esc(state.drafts[a.id + ":text"] || "")}" aria-label="Your answer">
      <button class="btn primary" type="button" data-ask-send="${esc(a.id)}">Send</button></div>`;
  } else if (a.kind === "secret") {
    ctl = `<div class="row"><input type="password" class="mono" id="sec-${esc(a.id)}" data-draft="${esc(a.id)}:secret" autocomplete="off" spellcheck="false" placeholder="${esc(a.name || "API key")}" value="${esc(state.drafts[a.id + ":secret"] || "")}" aria-label="${esc(a.name || "API key")}">
      <button class="btn primary" type="button" data-ask-send="${esc(a.id)}">Save key</button></div>
      <div class="fine">Saved as <span class="mono">${esc(a.name || "")}</span> in ${a.store_hint === "file" ? "MnM's vault folder (this system has no keyring, so it is not encrypted)" : a.store_hint === "keychain" ? "your macOS Keychain" : a.store_hint === "secret-service" ? "your system keyring" : "Windows' encrypted store for your account"}. Agents use it inside commands without seeing it, and it never appears in chat.</div>`;
  } else if (a.kind === "models") {
    const pk = pickOf(a);
    const clis = a.clis || [];
    const rows = clis.length ? clis.map(c => `<div class="cli"><span>${esc(FAMILY[c] || c)}</span><div class="chips">${(a.suggest?.[c] || []).map(mo => {
        const spec = `${c}:${mo}`;
        return `<button class="chip" type="button" aria-pressed="${pk.frontier.includes(spec)}" data-pick="${esc(a.id)}" data-v="${esc(spec)}">${esc(mo)}</button>`;
      }).join("")}<input class="chip add" type="text" id="add-${esc(a.id)}-${esc(c)}" data-add="${esc(a.id)}" data-cli="${esc(c)}" placeholder="other model" aria-label="Another ${esc(c)} model"></div></div>`).join("")
      : `<div class="fine">No model CLI found (claude, codex or gemini). Install one, then answer here.</div>`;
    const order = pk.frontier.length ? `<ol class="order">${pk.frontier.map((f, k) => `<li><span>${esc(f)}</span><span class="fam">${esc(famOf(f))}</span>
        <button class="mini" type="button" data-move="${esc(a.id)}" data-k="${k}" ${k === 0 ? "disabled" : ""} aria-label="Move up">${ICON.up}</button>
        <button class="mini" type="button" data-drop="${esc(a.id)}" data-k="${k}" aria-label="Remove">${ICON.x}</button></li>`).join("")}</ol>`
      : `<div class="fine">Pick one or more. The first is used first.</div>`;
    ctl = `<div class="pickers">${rows}</div>
      <div><div class="label" style="margin-bottom:6px"><span>Reviewers, best first</span></div>${order}</div>
      <div class="row" style="flex-wrap:wrap"><span class="fine" style="margin-right:4px">Review with</span><div class="seg">
        <button type="button" data-route="${esc(a.id)}" data-v="cross-family" aria-pressed="${pk.routing !== "same"}">a different family than the agent</button>
        <button type="button" data-route="${esc(a.id)}" data-v="same" aria-pressed="${pk.routing === "same"}">the same family</button></div></div>
      <div class="opts"><button class="btn primary" type="button" data-ask-send="${esc(a.id)}" ${pk.frontier.length ? "" : "disabled"}>Save reviewers</button></div>`;
  }
  return `<article class="ask${open ? " open" : ""}${fresh ? " new" : ""}" data-ids="${esc(m.id)}" data-ask="${esc(a.id)}">
    <div class="q">${tile(p)}<div><div class="who">${esc(p.name)} asks${m.time ? " · " + esc(m.time) : ""}</div><div class="body">${render(a.question || m.text)}</div></div></div>${ctl}${err}</article>`;
}
async function answerAsk(id, value, note) {
  delete state.askErr[id];
  try {
    const res = await fetch("/api/answer", { method: "POST", headers: { "Content-Type": "application/json", "X-MnM-Token": window.__MNM_TOKEN__ || "" },
      body: JSON.stringify({ id, value, note: note || "" }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) state.askErr[id] = out.error || `Could not save (${res.status}).`;
    else Object.keys(state.drafts).filter(k => k.startsWith(id + ":")).forEach(k => delete state.drafts[k]);
  } catch (e) { state.askErr[id] = "The panel lost its connection to MnM. Is the agent still running?"; }
  if (state.data) renderFeed(state.data, false);
  poll(true);
}
function rerenderAsk() { if (state.data) renderFeed(state.data, false); }
$("feedCol").addEventListener("input", (e) => {
  const d = e.target.dataset;
  if (d.draft) state.drafts[d.draft] = e.target.value;
});
$("feedCol").addEventListener("keydown", (e) => {
  const t = e.target, d = t.dataset;
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  if (d.add) {
    e.preventDefault();
    const v = t.value.trim();
    if (!v) return;
    const spec = v.includes(":") ? v : `${d.cli}:${v}`;
    const pk = pickOf(askOf(d.add));
    if (!pk.frontier.includes(spec)) pk.frontier.push(spec);
    t.value = "";
    return rerenderAsk();
  }
  if (d.draft) {
    e.preventDefault();
    const [id, kind] = d.draft.split(":");
    const v = t.value.trim();
    if (!v) return;
    if (kind === "note" && askOf(id)?.kind === "choice") return answerAsk(id, v, "");
    if (kind === "note" && askOf(id)?.kind === "multi") return answerAsk(id, state.multi[id] || [], v);
    if (kind === "note") return;
    answerAsk(id, v, "");
  }
});
$("feedCol").addEventListener("click", (e) => {
  const t = e.target.closest("[data-ask-opt],[data-ask-send],[data-mpick],[data-pick],[data-move],[data-drop],[data-route]");
  if (!t) return;
  e.stopPropagation();
  const d = t.dataset;
  if (d.askOpt) return answerAsk(d.askOpt, d.v, state.drafts[d.askOpt + ":note"] || "");
  if (d.mpick) {
    const sel = state.multi[d.mpick] || (state.multi[d.mpick] = []);
    const i = sel.indexOf(d.v);
    i >= 0 ? sel.splice(i, 1) : sel.push(d.v);
    return rerenderAsk();
  }
  if (d.askSend) {
    const a = askOf(d.askSend);
    if (!a) return;
    if (a.kind === "models") return answerAsk(a.id, pickOf(a), "");
    if (a.kind === "multi") return answerAsk(a.id, state.multi[a.id] || [], state.drafts[a.id + ":note"] || "");
    const v = (state.drafts[a.id + ":" + (a.kind === "secret" ? "secret" : "text")] || "").trim();
    if (!v) { state.askErr[a.id] = a.kind === "secret" ? "Paste the key first." : "Write an answer first."; return rerenderAsk(); }
    return answerAsk(a.id, v, "");
  }
  const id = d.pick || d.move || d.drop || d.route;
  const pk = pickOf(askOf(id));
  if (d.pick) { const i = pk.frontier.indexOf(d.v); i >= 0 ? pk.frontier.splice(i, 1) : pk.frontier.push(d.v); }
  if (d.move) { const k = +d.k; [pk.frontier[k - 1], pk.frontier[k]] = [pk.frontier[k], pk.frontier[k - 1]]; }
  if (d.drop) pk.frontier.splice(+d.k, 1);
  if (d.route) pk.routing = d.v;
  rerenderAsk();
});

/* ---------- Sound and alerts: finished, or needs you ---------- */
let audio = null;
function unlockAudio() {
  if (audio) return;
  try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; }
}
window.addEventListener("pointerdown", unlockAudio, { once: true });
window.addEventListener("keydown", unlockAudio, { once: true });
function chime(kind) {
  if (store.get("mnm-sound") === "off" || !audio) return;
  if (audio.state === "suspended") audio.resume().catch(() => {});
  const notes = kind === "needs" ? [659.25, 880, 1174.66] : [880, 659.25];
  const t0 = audio.currentTime + 0.02;
  notes.forEach((f, i) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = "sine"; o.frequency.value = f;
    const t = t0 + i * 0.13;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + 0.45);
  });
}
function alertUser(kind, text) {
  chime(kind);
  if (store.get("mnm-alerts") === "on" && document.hidden && "Notification" in window && Notification.permission === "granted") {
    try { new Notification(kind === "needs" ? "MnM needs you" : "MnM", { body: text, tag: "mnm-" + kind }); } catch (e) {}
  }
}
function noticeChanges(prev, d) {
  if (!prev) return;
  const was = prev.asks || {};
  const fresh = Object.values(d.asks || {}).filter(a => a.status === "open" && !(was[a.id]));
  if (fresh.length) alertUser("needs", fresh[0].question || "A question is waiting in the panel.");
  /* chime only on a handoff: the agent's turn ended, or something needs the user. Councils finish often. */
  if (d.turn_end && d.turn_end !== prev.turn_end) alertUser("done", "The agent finished its turn.");
}
function updateTitle(d) {
  const n = Object.values(d.asks || {}).filter(a => a.status === "open").length;
  document.title = (n ? `(${n}) Needs you · ` : "") + (d.title ? d.title + " · " : "") + "MnM: Make No Mistake";
}

/* ---------- Popovers ---------- */
let popAnchor = null;
function openPop(anchor, html, align = "right") {
  const pop = $("pop");
  if (popAnchor === anchor && !pop.hidden) return closePop();
  closePop();
  popAnchor = anchor;
  pop.innerHTML = html;
  pop.hidden = false;
  pop.style.animation = "none"; void pop.offsetWidth; pop.style.animation = "";
  const a = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  let left = align === "right" ? a.right - w : a.left;
  left = Math.max(8, Math.min(left, innerWidth - w - 8));
  let top = a.bottom + 8;
  if (top + h > innerHeight - 8) top = Math.max(8, a.top - h - 6);
  pop.style.left = left + "px";
  pop.style.top = top + "px";
  pop.style.transformOrigin = `${align === "right" ? "top right" : "top left"}`;
  if (anchor.hasAttribute("aria-expanded")) anchor.setAttribute("aria-expanded", "true");
}
function closePop() {
  const pop = $("pop");
  if (pop.hidden) return false;
  pop.hidden = true;
  if (popAnchor && popAnchor.hasAttribute("aria-expanded")) popAnchor.setAttribute("aria-expanded", "false");
  popAnchor = null;
  return true;
}
function teamPop() {
  return `<div class="pop-h">Team</div>${TEAM.map(id => {
    const p = member(id);
    return `<button class="pop-row" type="button" data-agent="${id}">${tile(p)}<span class="t"><span>${esc(p.name)}</span><small class="mono">${esc(modelLabel(p) || "")}</small></span><span class="st${busy(p) ? " on" : ""}"><i></i>${esc(statusText(p))}</span></button>`;
  }).join("")}`;
}
function roleCard(id) {
  const p = member(id);
  const watch = id === "watchdog";
  return `<div class="card"><div class="who-head">${tile(p)}<div><b>${esc(p.name)}</b><span class="mono quiet">${esc(modelLabel(p) || "")}</span></div></div>
    <p class="lead">${esc(p.role)}</p>
    ${watch ? "" : `<div class="now"><b>${esc(cap(p.status))}</b>${p.task ? ` · ${esc(p.task)}` : ""}<br>${fmtTokens(p.tokens)} tokens · ${esc(p.providerName || "")}</div>`}
    <div class="actions">${watch ? "" : `<button class="btn primary" type="button" data-reply="${esc(id)}">Message ${esc(p.name)}</button>`}<button class="link-btn" type="button" data-agent="${esc(id)}">Details</button></div></div>`;
}
function toggle(key, label, on) {
  return `<button class="pop-row" type="button" data-pref="${key}" role="menuitemcheckbox" aria-checked="${on}">${label}${on ? `<span class="check">${ICON.check}</span>` : ""}</button>`;
}
function morePop() {
  const t = store.get("mnm-theme") || "system";
  const row = (k, l) => `<button class="pop-row" type="button" data-theme-set="${k}" role="menuitemradio" aria-checked="${t === k}">${l}${t === k ? `<span class="check">${ICON.check}</span>` : ""}</button>`;
  return `<div class="pop-h">Theme</div>${row("system", "Match system")}${row("light", "Light")}${row("dark", "Dark")}
    <div class="pop-sep"></div><div class="pop-h">Alerts</div>
    ${toggle("mnm-sound", "Sound when done or when you're needed", store.get("mnm-sound") !== "off")}
    ${"Notification" in window ? toggle("mnm-alerts", "Desktop alert when this tab is hidden", store.get("mnm-alerts") === "on" && Notification.permission === "granted") : ""}
    <div class="pop-sep"></div><div class="pop-h" style="padding-bottom:8px">Press <span class="mono">/</span> to type · <span class="mono">Esc</span> to close</div>`;
}
$("teamBtn").onclick = (e) => { e.stopPropagation(); openPop($("teamBtn"), teamPop()); };
$("moreBtn").onclick = (e) => { e.stopPropagation(); openPop($("moreBtn"), morePop()); };
$("bestBtn").onclick = () => {
  const shown = narrow() ? $("side").classList.contains("open") : !$("app").classList.contains("side-off");
  if (shown && state.view.kind === "runs") return closeSide();
  show({ kind: "runs" }, state.view.kind === "runs" ? null : "back");
};
$("closeBtn").onclick = closeSide;
$("scrim").onclick = closeSide;
$("backBtn").onclick = () => show({ kind: "runs" }, "back");

/* ---------- One click handler for everything with a data-action ---------- */
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-toggle],[data-reply],[data-who],[data-agent],[data-exp],[data-msg],[data-jump],[data-suggest],[data-theme-set],[data-copy],[data-pref],[data-view],[data-session]");
  const inPop = e.target.closest("#pop");
  if (!t) {
    if (!inPop) closePop();
    const msg = e.target.closest(".msg");
    if (msg && matchMedia("(hover: none)").matches) { document.querySelectorAll(".msg.show").forEach(x => x !== msg && x.classList.remove("show")); msg.classList.toggle("show"); }
    return;
  }
  if (t.closest("#menu")) return;
  const d = t.dataset;
  if (d.toggle) {
    const ev = t.closest(".event");
    const open = !state.open.has(d.toggle);
    open ? state.open.add(d.toggle) : state.open.delete(d.toggle);
    ev.classList.toggle("open", open);
    t.setAttribute("aria-expanded", String(open));
    return;
  }
  if (t.hasAttribute("data-copy")) {
    const code = t.closest(".codeblock")?.querySelector("code")?.innerText || "";
    navigator.clipboard?.writeText(code).then(() => { t.textContent = "Copied"; setTimeout(() => { t.textContent = "Copy"; }, 1200); }).catch(() => {});
    return;
  }
  if (d.themeSet) { setTheme(d.themeSet, true); $("pop").innerHTML = morePop(); return; }
  if (d.pref) {
    unlockAudio();
    if (d.pref === "mnm-sound") { const on = store.get("mnm-sound") === "off"; store.set("mnm-sound", on ? "on" : "off"); if (on) chime("done"); }
    if (d.pref === "mnm-alerts") {
      if (store.get("mnm-alerts") === "on" && Notification.permission === "granted") store.set("mnm-alerts", "off");
      else Notification.requestPermission().then(p => { store.set("mnm-alerts", p === "granted" ? "on" : "off"); $("pop").innerHTML = morePop(); });
    }
    $("pop").innerHTML = morePop();
    return;
  }
  if (d.who) { e.stopPropagation(); return openPop(t, roleCard(d.who), "left"); }
  closePop();
  if (d.reply) { if (narrow()) closeSide(); return setInput(`@${d.reply} `); }
  if (d.suggest) return setInput(d.suggest);
  if (d.jump) return jumpTo(d.jump);
  if (d.agent) return show({ kind: "agent", id: d.agent });
  if (d.msg) return show({ kind: "evidence", msg: d.msg });
  if (d.session) { if (narrow()) closeSide(); return pickSession(d.session); }
  if (d.view) return show({ kind: d.view });
  if (d.exp) return show({ kind: "run", id: d.exp });
});

/* ---------- Theme ---------- */
function setTheme(mode, save) {
  if (save) store.set("mnm-theme", mode);
  const t = mode === "system" || !mode ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : mode;
  document.documentElement.dataset.theme = t;
}
setTheme(new URLSearchParams(location.search).get("theme") || store.get("mnm-theme") || "system");
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { if ((store.get("mnm-theme") || "system") === "system") setTheme("system"); });
if (store.get("mnm-side") === "off") setSideWide(false);

/* ---------- Composer ---------- */
const input = $("input"), menu = $("menu"), send = $("send");
function fit() {
  input.style.height = "0px";
  const h = Math.max(input.scrollHeight, 23);
  input.style.height = Math.min(h, 200) + "px";
  input.style.overflowY = h > 200 ? "auto" : "hidden";
}
function paint() {
  const v = input.value;
  $("field").classList.toggle("painted", !!v);
  $("hl").innerHTML = esc(v).replace(/(^|[^\w@])@(builder|scout|reviewer|questioner|referee)\b/gi, '$1<span class="at">@$2</span>') + (v.endsWith("\n") ? " " : "");
  $("hl").scrollTop = input.scrollTop;
}
input.addEventListener("scroll", () => { $("hl").scrollTop = input.scrollTop; });
function setInput(v) { input.value = v; fit(); paint(); send.disabled = !v.trim(); input.focus(); input.setSelectionRange(v.length, v.length); updateMenu(); renderPreview(); }
function updateMenu() {
  const m = /(?:^|\s)@([a-z-]*)$/i.exec(input.value.slice(0, input.selectionStart));
  const q = m ? m[1].toLowerCase() : null;
  state.menuItems = q === null ? [] : ROLES.filter(id => id.startsWith(q));
  if (!state.menuItems.length) { menu.classList.remove("open"); return; }
  state.menuIdx = Math.min(state.menuIdx, state.menuItems.length - 1);
  const wasOpen = menu.classList.contains("open");
  menu.innerHTML = `<div class="pop-h">Mention a role</div>` + state.menuItems.map((id, k) => {
    const p = member(id);
    return `<button type="button" role="option" aria-selected="${k === state.menuIdx}" data-id="${id}" class="${k === state.menuIdx ? "sel" : ""}">${tile(p)}<b>${esc(p.name)}</b><span class="m mono">${esc(p.model)}</span></button>`;
  }).join("");
  menu.querySelectorAll("button").forEach(b => {
    b.onmousedown = (e) => { e.preventDefault(); pick(b.dataset.id); };
    b.onmousemove = () => { const k = state.menuItems.indexOf(b.dataset.id); if (k !== state.menuIdx) { state.menuIdx = k; menu.querySelectorAll("button").forEach((x, i) => x.classList.toggle("sel", i === k)); } };
  });
  if (!wasOpen) menu.classList.add("open");
}
function pick(id) {
  const pos = input.selectionStart;
  const before = input.value.slice(0, pos).replace(/(^|\s)@[a-z-]*$/i, `$1@${id} `);
  input.value = before + input.value.slice(pos);
  paint();
  input.setSelectionRange(before.length, before.length);
  menu.classList.remove("open");
  send.disabled = false;
  input.focus();
}
let pvFrame = 0;
function renderPreview() {
  const v = input.value;
  const rich = /[`$*#|>]|\[.+\]\(|^\s*(?:[-•]|\d+[.)])\s/m.test(v) && v.trim();
  $("preview").hidden = !rich;
  if (rich) $("previewBody").innerHTML = render(v);
}
input.addEventListener("input", () => { fit(); paint(); send.disabled = !input.value.trim(); updateMenu(); cancelAnimationFrame(pvFrame); pvFrame = requestAnimationFrame(renderPreview); });
input.addEventListener("blur", () => setTimeout(() => menu.classList.remove("open"), 120));
input.addEventListener("keydown", (e) => {
  if (menu.classList.contains("open")) {
    const n = state.menuItems.length;
    if (e.key === "ArrowDown") { e.preventDefault(); state.menuIdx = (state.menuIdx + 1) % n; return updateMenu(); }
    if (e.key === "ArrowUp") { e.preventDefault(); state.menuIdx = (state.menuIdx - 1 + n) % n; return updateMenu(); }
    if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); return pick(state.menuItems[state.menuIdx]); }
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return menu.classList.remove("open"); }
  }
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("form").requestSubmit(); }
});
$("form").onsubmit = async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  setInput("");
  menu.classList.remove("open");
  const mentions = [...text.matchAll(ROLE_RE)].map(m => m[2].toLowerCase());
  if (state.data) {
    state.data.messages = [...(state.data.messages || []), { id: "opt_" + Date.now(), who: "user", text }];
    renderFeed(state.data, true);
  }
  try {
    await fetch("/api/user-message", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-MnM-Token": window.__MNM_TOKEN__ || "" },
      body: JSON.stringify({ text, mentions, session: state.data?.session }),
    });
  } catch (err) {}
  poll(true);
};

window.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== input && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || "")) { e.preventDefault(); input.focus(); return; }
  if (e.key !== "Escape") return;
  if (closePop()) return;
  if (narrow() && $("side").classList.contains("open")) return closeSide();
  if (state.view.kind !== "runs") show({ kind: "runs" }, "back");
});
window.addEventListener("resize", closePop);

/* ---------- Polling ---------- */
async function poll(force) {
  try {
    if (state.session === undefined) state.session = new URLSearchParams(location.search).get("session") || null;
    const res = await fetch("/api/state" + (state.session ? "?session=" + encodeURIComponent(state.session) : ""), { cache: "no-store" });
    if (!res.ok) return;
    const d = await res.json();
    const sig = JSON.stringify([d.session, d.sessions, d.title, d.messages, d.typing, d.ledger, d.agents, d.council, d.asks, d.turn_end, d.questions]);
    if (!force && sig === state.sig) return;
    const switched = state.prev && state.prev.session !== d.session;  /* a new chat started a session, or the user picked one */
    if (switched) { state.prev = null; state.sig = null; }
    const first = !state.sig;
    state.sig = sig;
    noticeChanges(state.prev, d);
    state.prev = d;
    state.data = d;
    updateTitle(d);
    if (first) {
      const v = new URLSearchParams(location.search).get("view") || "";
      const [kind, id] = v.split(":");
      if (kind === "run" && id) state.view = { kind: "run", id };
      else if (kind === "agent" && id) state.view = { kind: "agent", id };
      else if (kind === "evidence" && id) state.view = { kind: "evidence", msg: id };
      else if (kind === "questions") state.view = { kind: "questions" };
      else if (kind === "sessions") state.view = { kind: "sessions" };
      if (v && v !== "runs") setTimeout(openSide);
      if (kind === "team") setTimeout(() => openPop($("teamBtn"), teamPop()));
    }
    renderHeader(d);
    renderTyping(d);
    renderFeed(d, first);
    const keep = $("sideBody").scrollTop;
    renderSide(null);
    $("sideBody").scrollTop = keep;
    if (!$("pop").hidden && popAnchor === $("teamBtn")) $("pop").innerHTML = teamPop();
  } catch (e) {}
}
$("katexJs")?.addEventListener("load", () => { poll(true); renderPreview(); });
poll(true);
setInterval(() => poll(false), 1000);
</script>
</body>
</html>
"""


COUNCIL_ROLES = ("scout", "reviewer", "questioner", "referee")


def _norm_text(t: str) -> str:
    return re.sub(r"\s+", " ", str(t or "")).strip()[:80]


def _tag_council_posts(state_dir: Path, msgs: list) -> None:
    """A council role's message carries council:<job>. Older MnM didn't tag them: find the council whose reply has
    the same words. A role message that no council wrote is marked, so the user sees the Builder wrote it."""
    loose = [m for m in msgs if m.get("who") in COUNCIL_ROLES and not str(m.get("evidence", "")).startswith("council:")]
    if not loose:
        return
    said = {}
    for f in (state_dir / "council").glob("c_*.json"):
        try:
            rec = json.loads(f.read_text(encoding="utf-8"))
        except Exception:
            continue
        for role, slot in (rec.get("roles") or {}).items():
            for data in (slot.get("parsed") or {}, ((slot.get("debate") or {}).get("parsed") or {})):
                for c in data.get("chat") or []:
                    said[(role, _norm_text(c))] = rec.get("job")
    for m in loose:
        job = said.get((m["who"], _norm_text(m.get("text"))))
        if job:
            m["evidence"] = f"council:{job}"
        else:
            m["unverified"] = True


def read_state(state_dir: Path, ledger_path: Optional[Path], want: Optional[str] = None):
    """want: a session id, "earlier" for records from before sessions, or None for the newest session."""
    slist = sessions.all_sessions(state_dir)
    cur = next((s for s in slist if s["id"] == want), None) if want and want != "earlier" else (None if want == "earlier" else (slist[-1] if slist else None))
    sid = cur["id"] if cur else None
    meta_file = state_dir / "meta.json"
    meta = {"title": "MnM"}
    if meta_file.exists():
        try:
            meta.update(json.loads(meta_file.read_text(encoding="utf-8")))
        except Exception:
            pass

    msgs = []
    msg_file = state_dir / "messages.jsonl"
    if msg_file.exists():
        for line in msg_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                m = json.loads(line)
            except Exception:
                continue
            if sessions.belongs(m, sid):
                msgs.append(m)
    _tag_council_posts(state_dir, msgs)

    typing = []
    typing_file = state_dir / "typing.json"
    if typing_file.exists():
        try:
            tdata = json.loads(typing_file.read_text(encoding="utf-8"))
            now = time.time()
            typing = [who for who, ts in tdata.items() if (now - float(ts)) < 120.0]
        except Exception:
            pass

    agents = {}
    agents_file = state_dir / "agents.json"
    if agents_file.exists():
        try:
            agents = json.loads(agents_file.read_text(encoding="utf-8"))
        except Exception:
            pass

    ledger = None
    lp = ledger_path or (Path(meta["ledger_file"]) if meta.get("ledger_file") else None)
    if lp and lp.exists():
        lmeta_file = Path(str(lp) + ".meta.json")
        lmeta = {"metric": "metric", "goal": "min"}
        if lmeta_file.exists():
            try:
                lmeta.update(json.loads(lmeta_file.read_text(encoding="utf-8")))
            except Exception:
                pass
        try:
            rows = read_rows(str(lp))
        except Exception:
            rows = []
        goal = lmeta.get("goal", "min")
        by_scale, best = select_champions(rows, goal)
        ledger = {
            "metric": lmeta.get("metric", "metric"),
            "goal": goal,
            "rows": rows,
            "best": best,
            "best_by_scale": by_scale,
        }

    open_asks = {}
    for aid, a in asks_mod.load(state_dir).items():
        if a.get("kind") == "models" or sessions.belongs(a, sid):
            open_asks[aid] = asks_mod.public(a)
    turn_end = None
    try:
        turn_end = json.loads((state_dir / "turn_end.json").read_text(encoding="utf-8")).get("at")
    except Exception:
        pass

    return {
        "title": (cur or {}).get("title") or meta.get("title", "MnM"),
        "session": sid or "earlier",
        "sessions": [{"id": s["id"], "title": s.get("title", ""), "started": s.get("started", "")} for s in slist][::-1],
        "members": MEMBERS,
        "agents": agents,
        "messages": msgs,
        "typing": typing,
        "ledger": ledger,
        "council": council_live(state_dir, sid),
        "asks": open_asks,
        "turn_end": turn_end,
        "questions": question_tree(state_dir, sid),
    }


class PanelServer(ThreadingHTTPServer):
    """One panel per port. On Windows SO_REUSEADDR lets a second server bind a port that is in use,
    so two projects' panels would share 8765 and answer each other's requests."""
    allow_reuse_address = os.name != "nt"

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def make_handler(state_dir: Path, ledger_path: Optional[Path], server_ref: list, token: str, require_token_all: bool):
    rendered_html = HTML_PAGE.replace(
        "<script>",
        f"<script>window.__MNM_TOKEN__ = {json.dumps(token)};\n",
        1,
    ).encode("utf-8")

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt, *args):
            pass

        def _send(self, code: int, body: bytes, ctype: str):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self, strict: bool) -> bool:
            if not strict:
                return True
            hdr = self.headers.get("X-MnM-Token", "")
            return bool(hdr) and secrets.compare_digest(hdr, token)

        def do_GET(self):
            parsed = urlparse(self.path)
            if parsed.path in ("/", "/index.html"):
                self._send(200, rendered_html, "text/html; charset=utf-8")
                return
            if parsed.path == "/api/state":
                from urllib.parse import parse_qs
                want = (parse_qs(parsed.query).get("session") or [None])[0]
                payload = json.dumps(read_state(state_dir, ledger_path, want)).encode("utf-8")
                self._send(200, payload, "application/json; charset=utf-8")
                return
            if parsed.path == "/api/id":  # lets chat.py tell this project's panel from another's
                self._send(200, json.dumps({"dir": str(state_dir), "build": BUILD}).encode("utf-8"), "application/json")
                return
            if parsed.path == "/api/council":
                from urllib.parse import parse_qs
                rec = council_detail(state_dir, (parse_qs(parsed.query).get("job") or [""])[0])
                if rec is None:
                    self._send(404, b'{"error":"no such council"}', "application/json")
                    return
                self._send(200, json.dumps(rec).encode("utf-8"), "application/json; charset=utf-8")
                return
            self._send(404, b"Not found", "text/plain")

        def do_POST(self):
            parsed = urlparse(self.path)
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception:
                data = {}

            if parsed.path == "/api/user-message":
                if not self._authorized(require_token_all):
                    self._send(403, b'{"error":"forbidden"}', "application/json")
                    return
                text = str(data.get("text", "")).strip()
                if text:
                    mentions = data.get("mentions") or [
                        m.lower() for m in MENTION_RE.findall(text)
                    ]
                    msg = {
                        "id": f"u_{int(time.time()*1000)}",
                        "who": "user",
                        "text": text,
                        "time": time.strftime("%H:%M", time.localtime()),
                        "provenance": "direct",
                    }
                    if data.get("reply_to"):
                        msg["reply_to"] = str(data["reply_to"])
                    sess = str(data.get("session") or "")
                    if sess and sessions.get(state_dir, sess):
                        msg["session"] = sess  # the session the user is looking at
                    if mentions:
                        msg["mentions"] = mentions
                    jsonl.append(state_dir / "messages.jsonl", [msg])
                    jsonl.append(state_dir / "user_inbox.jsonl", [msg])
                    start_replies(state_dir, msg)
                self._send(200, b'{"ok":true}', "application/json")
                return

            if parsed.path == "/api/answer":
                # Always token-checked: answers can save API keys and change which models review.
                if not self._authorized(True):
                    self._send(403, b'{"error":"forbidden"}', "application/json")
                    return
                try:
                    rec = asks_mod.answer(state_dir, str(data.get("id", "")), data.get("value"), str(data.get("note", "")))
                except (KeyError, ValueError) as e:
                    self._send(400, json.dumps({"error": str(e)}).encode("utf-8"), "application/json")
                    return
                except Exception as e:  # vault or config failure: say so, never echo the value
                    self._send(500, json.dumps({"error": type(e).__name__ + ": " + str(e)[:200]}).encode("utf-8"), "application/json")
                    return
                self._send(200, json.dumps({"ok": True, "ask": rec}).encode("utf-8"), "application/json")
                return

            if parsed.path == "/api/shutdown":
                if not self._authorized(True):
                    self._send(403, b'{"error":"forbidden"}', "application/json")
                    return
                self._send(200, b'{"ok":true}', "application/json")
                threading.Thread(target=server_ref[0].shutdown, daemon=True).start()
                return

            self._send(404, b"Not found", "text/plain")

    return Handler


def main():
    p = argparse.ArgumentParser(description="MnM local console (chat + run ledger)")
    p.add_argument("--dir", default=".mnm", help="State directory")
    p.add_argument("--port", type=int, default=8765)
    p.add_argument("--bind", default="127.0.0.1", help="Host interface to bind")
    p.add_argument("--ledger", default=None, help="Optional path to experiments.tsv")
    args = p.parse_args()

    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    ledger_path = Path(args.ledger).resolve() if args.ledger else None

    server_ref = []
    token = secrets.token_urlsafe(18)
    require_token_all = args.bind not in ("127.0.0.1", "localhost", "::1")
    port = args.port
    httpd = None
    for candidate in range(port, port + 40):
        try:
            httpd = PanelServer(
                (args.bind, candidate),
                make_handler(state_dir, ledger_path, server_ref, token, require_token_all),
            )
            port = candidate
            break
        except OSError:
            continue
    if httpd is None:
        print("ERROR: Could not bind any localhost port.", file=sys.stderr)
        sys.exit(1)

    server_ref.append(httpd)
    display_host = "127.0.0.1" if args.bind == "0.0.0.0" else args.bind
    info = {
        "url": f"http://{display_host}:{port}",
        "bind": args.bind,
        "port": port,
        "pid": os.getpid(),
        "state_dir": str(state_dir),
        "token": token,
    }
    (state_dir / "server.json").write_text(json.dumps(info, indent=2), encoding="utf-8")
    print(f"MnM live at {info['url']} (pid={info['pid']})", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
