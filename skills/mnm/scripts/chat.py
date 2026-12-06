#!/usr/bin/env python3
"""CLI helper for the MnM (Make No Mistake) localhost chat viewer.

Commands:
  python chat.py start  [--dir .mnm] [--title "MnM: Fraud ML"] [--ledger experiments.tsv] [--bind 127.0.0.1] [--no-open]
  python chat.py post   [--dir .mnm] --who scout --text "bubble 1 || bubble 2" [--bubble "..."] [--reply-to msg_id] \
      [--exp exp03] [--git-sha abc123] [--source-model opus] [--session-id sub_1] [--evidence "..."] [--artifact path]
  python chat.py agent  [--dir .mnm] --who questioner --model "Opus" --status working --task "Auditing split" --tokens 14200
  python chat.py typing [--dir .mnm] --who reviewer [--off]
  python chat.py inbox  [--dir .mnm] [--unread] [--ack]
  python chat.py stop   [--dir .mnm]
"""

import argparse
import json
import jsonl  # locked appends: council roles post in parallel
import os
import re
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path
from typing import List, Optional

SCRIPTS_DIR = Path(__file__).resolve().parent
SERVER_SCRIPT = SCRIPTS_DIR / "chat_server.py"


def atomic_write_json(path: Path, data: dict) -> None:
    tmp = path.with_suffix(path.suffix + f".{os.getpid()}.tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def split_bubbles_safe(text: str) -> List[str]:
    """Split text on `||` ONLY outside fenced (```...```) and inline (`...`) code."""
    parts: List[str] = []
    buf: List[str] = []
    i = 0
    n = len(text)
    in_fence = False
    in_inline = False

    while i < n:
        if not in_inline and text.startswith("```", i):
            in_fence = not in_fence
            buf.append("```")
            i += 3
            continue
        if not in_fence and text[i] == "`":
            in_inline = not in_inline
            buf.append("`")
            i += 1
            continue
        if not in_fence and not in_inline and text.startswith("||", i):
            chunk = "".join(buf).strip()
            if chunk:
                parts.append(chunk)
            buf = []
            i += 2
            continue
        buf.append(text[i])
        i += 1

    tail = "".join(buf).strip()
    if tail:
        parts.append(tail)
    return parts if parts else ([text.strip()] if text.strip() else [])


NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}  # no console flash on Windows


def build_id() -> str:
    """Fingerprint of the panel code, so an outdated panel left running is replaced, not kept."""
    import hashlib
    return hashlib.sha1(SERVER_SCRIPT.read_bytes()).hexdigest()[:12]


def server_alive(url: str, state_dir: Optional[Path] = None, current: bool = False) -> bool:
    """A panel answers at url, and (given state_dir) it is this project's panel, not another's.
    current=True also requires it to run this version of the panel code."""
    try:
        if state_dir is None:
            with urllib.request.urlopen(url + "/api/state", timeout=1.0) as r:
                return r.status == 200
        with urllib.request.urlopen(url + "/api/id", timeout=1.0) as r:
            info = json.loads(r.read().decode("utf-8"))
        if Path(info.get("dir", "")).resolve() != Path(state_dir).resolve():
            return False
        return not current or info.get("build") == build_id()
    except Exception:
        return False


def stop_stale(info: dict, state_dir: Path) -> None:
    """Stop an outdated panel this project started (its pid is in server.json), so it frees the port."""
    pid = int(info.get("pid") or 0)
    if not pid or pid == os.getpid():
        return
    try:
        with urllib.request.urlopen(info["url"] + "/api/state", timeout=1.0) as r:
            if r.status != 200:
                return
    except Exception:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(pid), "/F"], capture_output=True, timeout=10, **NO_WINDOW)
        else:
            os.kill(pid, 15)
    except Exception:
        return
    for _ in range(30):
        if not server_alive(info["url"]):
            return
        time.sleep(0.1)


def open_browser(url: str) -> bool:
    """webbrowser.open fails quietly in some agent sandboxes; fall back to the OS opener."""
    try:
        if webbrowser.open(url):
            return True
    except Exception:
        pass
    try:
        if os.name == "nt":
            os.startfile(url)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **NO_WINDOW)
        else:
            subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **NO_WINDOW)
        return True
    except Exception:
        return False


def _announce(url: str, args) -> None:
    if args.no_open or os.environ.get("MNM_NO_BROWSER"):
        print(f"MnM live at {url}")
    elif open_browser(url):
        print(f"MnM live at {url} (opened in the browser)")
    else:
        print(f"MnM live at {url} (could not open a browser: give the user this link)")


def cmd_start(args):
    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    meta = {
        "title": args.title,
        "subtitle": args.subtitle,
    }
    if args.ledger:
        meta["ledger_file"] = str(Path(args.ledger).resolve())
    atomic_write_json(state_dir / "meta.json", meta)

    sfile = state_dir / "server.json"
    if sfile.exists():
        try:
            info = json.loads(sfile.read_text(encoding="utf-8"))
            if server_alive(info["url"], state_dir, current=True):
                _announce(info["url"], args)
                return
            stop_stale(info, state_dir)  # an older MnM panel for this project: replace it
        except Exception:
            pass
        try:
            sfile.unlink()
        except Exception:
            pass

    cmd = [
        sys.executable,
        str(SERVER_SCRIPT),
        "--dir",
        str(state_dir),
        "--port",
        str(args.port),
        "--bind",
        args.bind,
    ]
    if args.ledger:
        cmd += ["--ledger", str(Path(args.ledger).resolve())]

    popen_kwargs = {
        "env": {k: v for k, v in os.environ.items() if k != "MNM_SESSION"},  # the panel serves every session
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "stdin": subprocess.DEVNULL,
        "close_fds": True,
    }
    if os.name == "nt":
        popen_kwargs["creationflags"] = (
            # not DETACHED_PROCESS: Windows ignores CREATE_NO_WINDOW alongside it
            subprocess.CREATE_NEW_PROCESS_GROUP
            | getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        )
    else:
        popen_kwargs["start_new_session"] = True

    subprocess.Popen(cmd, **popen_kwargs)

    deadline = time.time() + 20.0  # a cold Python start on Windows can take several seconds
    url = None
    while time.time() < deadline:
        if sfile.exists():
            try:
                info = json.loads(sfile.read_text(encoding="utf-8"))
                if server_alive(info["url"], state_dir):
                    url = info["url"]
                    break
            except Exception:
                pass
        time.sleep(0.15)

    if not url:
        print("ERROR: MnM server failed to start.", file=sys.stderr)
        sys.exit(1)

    _announce(url, args)


COUNCIL_ROLES = ("scout", "reviewer", "questioner", "referee")


def council_post_ok(state_dir: Path, who: str, evidence: Optional[str]) -> bool:
    """A council role's message comes from that role's slot in a council that is running now."""
    m = re.match(r"council:(c_[0-9a-f]+)$", (evidence or "").strip())
    if not m:
        return False
    try:
        rec = json.loads((state_dir / "council" / f"{m.group(1)}.json").read_text(encoding="utf-8"))
    except Exception:
        return False
    return rec.get("status") == "running" and who in (rec.get("roles") or {})


def cmd_post(args):
    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)

    if args.bubble:
        parts = [b.strip() for b in args.bubble if b and b.strip()]
    else:
        text = args.text
        if args.text_file:
            text = Path(args.text_file).read_text(encoding="utf-8").strip()
        parts = split_bubbles_safe(text)
    parts = ["\n\n".join(parts)] if parts else []  # one reply is one message; `||` only breaks paragraphs

    if args.who in COUNCIL_ROLES and not council_post_ok(state_dir, args.who, args.evidence):
        print(f"ERROR: only a running council posts as the {args.who}. Run mnm_council (the stage picks the roles) "
              "instead of writing a reviewer's words yourself.", file=sys.stderr)
        sys.exit(2)

    if not parts:
        print("ERROR: empty message text.", file=sys.stderr)
        sys.exit(1)

    last_id = ""
    base_ts = int(time.time() * 1000)
    tstr = time.strftime("%H:%M", time.localtime())

    exp_id = args.exp or args.exp_id
    provenance = args.provenance
    if not provenance:
        if args.who in ("builder", "user", "system"):
            provenance = "direct"
        elif args.who == "watchdog":
            provenance = "deterministic_watchdog"
        elif args.session_id or args.source_model:
            provenance = "subagent"
        else:
            provenance = "relayed_unverified"

    out = []
    if True:
        for idx, part in enumerate(parts):
            msg_id = args.id if (args.id and len(parts) == 1) else f"m_{base_ts + idx}_{os.getpid()}"
            msg = {
                "id": msg_id,
                "who": args.who,
                "text": part,
                "time": tstr,
                "provenance": provenance,
            }
            if args.evidence:
                msg["evidence"] = args.evidence
            if args.reply_to and idx == 0:
                msg["reply_to"] = args.reply_to
            if args.git_sha:
                msg["git_sha"] = args.git_sha
            if args.source_model:
                msg["source_model"] = args.source_model
            if args.session_id:
                msg["session_id"] = args.session_id
            if idx == len(parts) - 1:
                if exp_id:
                    msg["exp_id"] = exp_id
                if args.artifact:
                    msg["artifact"] = args.artifact
            elif exp_id:
                msg["exp_id"] = exp_id
            out.append(msg)
            last_id = msg_id
    jsonl.append(state_dir / "messages.jsonl", out)

    tfile = state_dir / "typing.json"
    if tfile.exists():
        try:
            tdata = json.loads(tfile.read_text(encoding="utf-8"))
            if args.who in tdata:
                del tdata[args.who]
                atomic_write_json(tfile, tdata)
        except Exception:
            pass
    print(last_id)


def cmd_agent(args):
    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    afile = state_dir / "agents.json"
    data = {}
    if afile.exists():
        try:
            data = json.loads(afile.read_text(encoding="utf-8"))
        except Exception:
            data = {}
    rec = data.get(args.who, {})
    if args.model is not None:
        rec["model"] = args.model
    if args.provider is not None:
        rec["provider"] = args.provider
    if args.status is not None:
        rec["status"] = args.status
    if args.task is not None:
        rec["task"] = args.task
    if args.tokens is not None:
        rec["tokens"] = args.tokens
    if args.tokens_in is not None:
        rec["tokens_in"] = args.tokens_in
    if args.tokens_out is not None:
        rec["tokens_out"] = args.tokens_out
    rec["updated_at"] = time.strftime("%H:%M", time.localtime())
    data[args.who] = rec
    atomic_write_json(afile, data)
    print(f"Updated agent telemetry: {args.who}")


def cmd_typing(args):
    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    tfile = state_dir / "typing.json"
    tdata = {}
    if tfile.exists():
        try:
            tdata = json.loads(tfile.read_text(encoding="utf-8"))
        except Exception:
            tdata = {}
    if args.off:
        tdata.pop(args.who, None)
    else:
        tdata[args.who] = time.time()
    atomic_write_json(tfile, tdata)


def cmd_inbox(args):
    state_dir = Path(args.dir).resolve()
    inbox_file = state_dir / "user_inbox.jsonl"
    cursor_file = state_dir / "inbox_cursor.txt"
    if not inbox_file.exists():
        print("(no user messages)")
        return

    lines = [ln.strip() for ln in inbox_file.read_text(encoding="utf-8").splitlines() if ln.strip()]
    msgs = []
    for ln in lines:
        try:
            msgs.append(json.loads(ln))
        except Exception:
            continue

    if args.unread and cursor_file.exists():
        last_seen = cursor_file.read_text(encoding="utf-8").strip()
        if last_seen:
            idx = -1
            for i, m in enumerate(msgs):
                if m.get("id") == last_seen:
                    idx = i
            if idx >= 0:
                msgs = msgs[idx + 1 :]

    if not msgs:
        print("(no unread user messages)" if args.unread else "(no user messages)")
        return

    for m in msgs:
        print(json.dumps(m))

    if args.ack:
        cursor_file.write_text(str(msgs[-1].get("id", "")), encoding="utf-8")


def cmd_stop(args):
    sfile = Path(args.dir).resolve() / "server.json"
    if not sfile.exists():
        print("No MnM server running.")
        return
    info = json.loads(sfile.read_text(encoding="utf-8"))
    if not server_alive(info["url"], Path(args.dir).resolve()):
        print("MnM server already stopped.")
        sfile.unlink(missing_ok=True)
        return
    headers = {"Content-Type": "application/json"}
    if info.get("token"):
        headers["X-MnM-Token"] = info["token"]
    try:
        req = urllib.request.Request(info["url"] + "/api/shutdown", data=b"{}", headers=headers, method="POST")
        urllib.request.urlopen(req, timeout=2.0).read()
        print(f"Stopped MnM server at {info['url']}")
    except Exception:
        print("MnM server already stopped.")
    sfile.unlink(missing_ok=True)


def main():
    p = argparse.ArgumentParser(description="MnM chat panel CLI: start the panel, post messages, read the user's replies")
    sub = p.add_subparsers(dest="cmd", required=True)

    ps = sub.add_parser("start")
    ps.add_argument("--dir", default=".mnm")
    ps.add_argument("--port", type=int, default=8765)
    ps.add_argument("--bind", default="127.0.0.1", help="Host interface to bind (use 0.0.0.0 for LAN/mobile)")
    ps.add_argument("--title", default="MnM")
    ps.add_argument("--subtitle", default="Make No Mistake")
    ps.add_argument("--ledger", default=None)
    ps.add_argument("--no-open", action="store_true")
    ps.set_defaults(func=cmd_start)

    pp = sub.add_parser("post")
    pp.add_argument("--dir", default=".mnm")
    pp.add_argument(
        "--who",
        required=True,
        choices=["builder", "scout", "reviewer", "questioner", "referee", "watchdog", "user", "system"],
    )
    pp.add_argument("--text", default="")
    pp.add_argument("--text-file", default=None)
    pp.add_argument("--bubble", action="append", default=None, help="Repeatable explicit bubble text (avoids delimiter collisions)")
    pp.add_argument("--reply-to", default=None)
    pp.add_argument("--exp", default=None, help="Linked experiment ID in experiments.tsv, e.g. exp03")
    pp.add_argument("--exp-id", default=None, help="Alias for --exp")
    pp.add_argument("--git-sha", default=None, help="Git revision this message refers to")
    pp.add_argument("--source-model", default=None, help="Model that produced this council message")
    pp.add_argument("--session-id", default=None, help="Subagent/delegate conversation or task ID")
    pp.add_argument(
        "--provenance",
        choices=["direct", "subagent", "relayed", "relayed_unverified", "deterministic_watchdog", "simulated"],
        default=None,
        help="Attribution verifying whether a real subagent produced this message",
    )
    pp.add_argument("--evidence", default=None, help="Supporting proof, audit JSON summary, or citation")
    pp.add_argument("--artifact", default=None, help="File path or commit reference supporting this claim")
    pp.add_argument("--id", default=None)
    pp.set_defaults(func=cmd_post)

    pa = sub.add_parser("agent", help="Update an agent's live model, token usage, status, and task")
    pa.add_argument("--dir", default=".mnm")
    pa.add_argument("--who", required=True, choices=["builder", "scout", "reviewer", "questioner", "referee"])
    pa.add_argument("--model", default=None)
    pa.add_argument("--provider", default=None)
    pa.add_argument("--status", default=None, choices=["idle", "working", "auditing", "waiting", "done"])
    pa.add_argument("--task", default=None)
    pa.add_argument("--tokens", type=int, default=None)
    pa.add_argument("--tokens-in", type=int, default=None)
    pa.add_argument("--tokens-out", type=int, default=None)
    pa.set_defaults(func=cmd_agent)

    pt = sub.add_parser("typing")
    pt.add_argument("--dir", default=".mnm")
    pt.add_argument("--who", required=True)
    pt.add_argument("--off", action="store_true")
    pt.set_defaults(func=cmd_typing)

    pi = sub.add_parser("inbox")
    pi.add_argument("--dir", default=".mnm")
    pi.add_argument("--unread", action="store_true", help="Only return user messages newer than the last --ack cursor")
    pi.add_argument("--ack", action="store_true", help="Advance unread cursor to the latest user message")
    pi.set_defaults(func=cmd_inbox)

    pk = sub.add_parser("stop")
    pk.add_argument("--dir", default=".mnm")
    pk.set_defaults(func=cmd_stop)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
