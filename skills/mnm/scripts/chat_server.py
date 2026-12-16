#!/usr/bin/env python3
"""MnM (Make No Mistake) local console: the team's chat and run ledger in one side panel.

Zero external dependencies. Serves one HTML page plus a small JSON API:
- GET  /api/state         messages, members, live agent telemetry, typing, ledger
- POST /api/user-message  a message from the user (lands in user_inbox.jsonl; needs the session token)
- GET  /api/council?job=  one council job: every role's structured reply, debate, rejected attempts
- POST /api/answer        the user's answer to an ask card (needs the session token)
- POST /api/shutdown      stop the server (needs the session token)
The page carries the session token, so only this computer gets it: a browser that reached us under a made-up name is
refused (DNS rebinding), and another device needs the link with ?key= that chat.py prints.
Each sender is shown by role with its model provider's logo. Watchdog alarms are
posted by ledger.py and cost no tokens.
"""

import argparse
import ipaddress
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
from urllib.parse import parse_qs, urlparse

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from ledger import read_rows, select_champions
import asks as asks_mod
import panelpage
import sessions

BUILD = panelpage.build_id()  # chat.py replaces a panel running older code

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
            rec = jsonl.read_json(f, tries=10)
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
                      "--roles", ",".join(roles), "--msg", msg["id"], "--text=" + msg["text"]],
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                     cwd=str(state_dir.parent), env=env, **kw)


def council_detail(state_dir: Path, job: str) -> Optional[dict]:
    if not JOB_RE.match(job or ""):
        return None
    try:
        rec = jsonl.read_json(state_dir / "council" / f"{job}.json")
    except Exception:
        return None
    for sl in (rec.get("roles") or {}).values():
        for a in sl.get("attempts") or []:
            a.pop("trace", None)
        for a in (sl.get("debate") or {}).get("attempts") or []:
            a.pop("trace", None)
    return rec


ROLES = ("builder", "scout", "reviewer", "questioner", "referee")


def _member(mid: str, name: str, role: str, task: str = "") -> dict:
    return {"id": mid, "name": name, "role": role, "default_model": "", "default_provider": "", "default_task": task}


MEMBERS = {m["id"]: m for m in (
    _member("builder", "Builder", "Writes the code, runs experiments, logs every run.", "Running the next experiment"),
    _member("scout", "Scout", "Finds papers, repos and libraries that already solve the problem.", "Searching prior art"),
    _member("reviewer", "Reviewer", "Reads code and math for leaks, unfair baselines and bugs.", "Reviewing the latest checkpoint"),
    _member("questioner", "Socratic Questioner",
            "Socratic method: draws out what a claim really commits you to, until a contradiction or a tested answer. "
            "Never proposes fixes.", "Questioning the latest claim"),
    _member("referee", "Referee", "Hostile peer review: swapped goals, weak comparisons, success theater, overclaims, useless work.",
            "Refereeing the latest claim"),
    _member("watchdog", "Watchdog", "Ledger alarms from ledger.py. No model, no tokens.", "Checking every logged run"),
    _member("user", "You", "Directs the team."),
)}

MENTION_RE = re.compile(r"@(" + "|".join(ROLES) + r")\b", re.I)

HTML_PAGE = panelpage.load_page()  # built from panel/index.html, panel.css and panel.js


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
            rec = jsonl.read_json(f, tries=10)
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


MAX_BODY = 5_000_000  # bytes of one request


def local_name(host: str) -> bool:
    """Is this Host header a name only this computer answers to, or a plain address? A web page can point its own domain at
    127.0.0.1 and read the panel, but then the browser still sends that domain here."""
    name = (urlparse("//" + host).hostname or "").rstrip(".").lower()
    if name == "localhost" or name.endswith(".localhost"):
        return True
    try:
        return bool(ipaddress.ip_address(name))
    except ValueError:
        return False


def make_handler(state_dir: Path, ledger_path: Optional[Path], server_ref: list, token: str):
    rendered_html = HTML_PAGE.replace(
        "<script>",
        f"<script>window.__MNM_TOKEN__ = {json.dumps(token)};\n",
        1,
    ).encode("utf-8")

    class Handler(BaseHTTPRequestHandler):
        timeout = 30  # a connection that sends nothing gives its thread back

        def log_message(self, fmt, *args):
            pass

        def _send(self, code: int, body: bytes, ctype: str, cookie: bool = False):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            if cookie:
                self.send_header("Set-Cookie", f"mnm_key={token}; HttpOnly; SameSite=Strict; Path=/")
            self.end_headers()
            self.wfile.write(body)

        def _authorized(self) -> bool:
            """Did this come from the panel's own page? Any web page can send a request here; only ours knows the token."""
            return self._is_token(self.headers.get("X-MnM-Token", ""))

        def _is_token(self, value: str) -> bool:
            return bool(value) and secrets.compare_digest(value.encode("utf-8", "replace"), token.encode())

        def _welcome(self, query: dict) -> bool:
            """May this browser see the panel at all?"""
            if ipaddress.ip_address(self.client_address[0].split("%")[0]).is_loopback:
                return local_name(self.headers.get("Host", ""))
            cookie = re.search(r"(?:^|;\s*)mnm_key=([\w-]+)", self.headers.get("Cookie", ""))
            return self._is_token((query.get("key") or [""])[0]) or self._is_token(cookie.group(1) if cookie else "") or self._authorized()

        def do_GET(self):
            parsed = urlparse(self.path)
            query = parse_qs(parsed.query)
            if not self._welcome(query):
                self._send(403, b"Open the link with ?key= that MnM printed.", "text/plain")
                return
            if parsed.path in ("/", "/index.html"):
                self._send(200, rendered_html, "text/html; charset=utf-8", cookie="key" in query)
                return
            if parsed.path == "/api/state":
                want = (query.get("session") or [None])[0]
                payload = json.dumps(read_state(state_dir, ledger_path, want)).encode("utf-8")
                self._send(200, payload, "application/json; charset=utf-8")
                return
            if parsed.path == "/api/id":  # lets chat.py tell this project's panel from another's
                self._send(200, json.dumps({"dir": str(state_dir), "build": BUILD}).encode("utf-8"), "application/json")
                return
            if parsed.path == "/api/council":
                rec = council_detail(state_dir, (query.get("job") or [""])[0])
                if rec is None:
                    self._send(404, b'{"error":"no such council"}', "application/json")
                    return
                self._send(200, json.dumps(rec).encode("utf-8"), "application/json; charset=utf-8")
                return
            self._send(404, b"Not found", "text/plain")

        def do_POST(self):
            parsed = urlparse(self.path)
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                length = -1
            if not 0 <= length <= MAX_BODY:
                self.close_connection = True
                self._send(413, b'{"error":"too large"}', "application/json")
                return
            raw = self.rfile.read(length)
            # Every POST is token-checked: they speak for the user, save API keys, choose who reviews or stop the panel.
            if not self._authorized():
                self._send(403, b'{"error":"forbidden"}', "application/json")
                return
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception:
                data = {}
            data = data if isinstance(data, dict) else {}

            if parsed.path == "/api/user-message":
                text = str(data.get("text", "")).strip()
                if text:
                    mentions = data.get("mentions") or [
                        m.lower() for m in MENTION_RE.findall(text)
                    ]
                    msg = {
                        "id": f"u_{int(time.time()*1000)}_{secrets.token_hex(2)}",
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
    port = args.port
    httpd = None
    for candidate in range(port, port + 40):
        try:
            httpd = PanelServer(
                (args.bind, candidate),
                make_handler(state_dir, ledger_path, server_ref, token),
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
    jsonl.write_json(state_dir / "server.json", info)
    print(f"MnM live at {info['url']} (pid={info['pid']})", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
