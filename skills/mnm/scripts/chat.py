#!/usr/bin/env python3
"""CLI helper for the MnM (Make No Mistake) live iOS Messages localhost viewer.

Commands:
  python chat.py start  [--dir .mnm] [--title "MnM: Fraud ML"] [--ledger experiments.tsv] [--bind 127.0.0.1] [--no-open]
  python chat.py post   [--dir .mnm] --who einstein --text "bubble 1 || bubble 2" [--reply-to msg_id] [--exp exp03] [--evidence "..."] [--artifact path]
  python chat.py agent  [--dir .mnm] --who socrates --model "Opus" --status working --task "Auditing split" --tokens 14200 [--tokens-in 9800] [--tokens-out 4400]
  python chat.py typing [--dir .mnm] --who gordon-ramsay [--off]
  python chat.py react  [--dir .mnm] --id msg_id --who karen --emoji "💀"
  python chat.py inbox  [--dir .mnm]
  python chat.py stop   [--dir .mnm]
"""

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
import webbrowser
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
SERVER_SCRIPT = SCRIPTS_DIR / "chat_server.py"


def server_alive(url: str) -> bool:
    try:
        with urllib.request.urlopen(url + "/api/state", timeout=1.0) as r:
            return r.status == 200
    except Exception:
        return False


def cmd_start(args):
    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    meta = {
        "title": args.title,
        "subtitle": args.subtitle,
    }
    if args.ledger:
        meta["ledger_file"] = str(Path(args.ledger).resolve())
    (state_dir / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")

    sfile = state_dir / "server.json"
    if sfile.exists():
        try:
            info = json.loads(sfile.read_text(encoding="utf-8"))
            if server_alive(info["url"]):
                print(f"MnM live at {info['url']}")
                if not args.no_open:
                    webbrowser.open(info["url"])
                return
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
        "stdout": subprocess.DEVNULL,
        "stderr": subprocess.DEVNULL,
        "stdin": subprocess.DEVNULL,
        "close_fds": True,
    }
    if os.name == "nt":
        popen_kwargs["creationflags"] = (
            subprocess.DETACHED_PROCESS
            | subprocess.CREATE_NEW_PROCESS_GROUP
            | getattr(subprocess, "CREATE_NO_WINDOW", 0)
        )
    else:
        popen_kwargs["start_new_session"] = True

    subprocess.Popen(cmd, **popen_kwargs)

    deadline = time.time() + 4.0
    url = None
    while time.time() < deadline:
        if sfile.exists():
            try:
                info = json.loads(sfile.read_text(encoding="utf-8"))
                if server_alive(info["url"]):
                    url = info["url"]
                    break
            except Exception:
                pass
        time.sleep(0.15)

    if not url:
        print("ERROR: MnM server failed to start.", file=sys.stderr)
        sys.exit(1)

    print(f"MnM live at {url}")
    if not args.no_open:
        webbrowser.open(url)


def cmd_post(args):
    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    text = args.text
    if args.text_file:
        text = Path(args.text_file).read_text(encoding="utf-8").strip()

    parts = [p.strip() for p in text.split("||") if p.strip()] if "||" in text else [text]
    last_id = ""
    base_ts = int(time.time() * 1000)
    tstr = time.strftime("%H:%M", time.localtime())

    with open(state_dir / "messages.jsonl", "a", encoding="utf-8") as f:
        for idx, part in enumerate(parts):
            msg_id = args.id if (args.id and len(parts) == 1) else f"m_{base_ts + idx}_{os.getpid()}"
            msg = {
                "id": msg_id,
                "who": args.who,
                "text": part,
                "time": tstr,
            }
            if args.reply_to and idx == 0:
                msg["reply_to"] = args.reply_to
            if idx == len(parts) - 1:
                if args.exp:
                    msg["exp_id"] = args.exp
                if args.evidence:
                    msg["evidence"] = args.evidence
                if args.artifact:
                    msg["artifact"] = args.artifact
            f.write(json.dumps(msg) + "\n")
            last_id = msg_id

    tfile = state_dir / "typing.json"
    if tfile.exists():
        try:
            tdata = json.loads(tfile.read_text(encoding="utf-8"))
            if args.who in tdata:
                del tdata[args.who]
                tfile.write_text(json.dumps(tdata), encoding="utf-8")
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
    afile.write_text(json.dumps(data, indent=2), encoding="utf-8")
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
    tfile.write_text(json.dumps(tdata), encoding="utf-8")


def cmd_react(args):
    state_dir = Path(args.dir).resolve()
    state_dir.mkdir(parents=True, exist_ok=True)
    rec = {"id": args.id, "who": args.who, "emoji": args.emoji}
    with open(state_dir / "reactions.jsonl", "a", encoding="utf-8") as f:
        f.write(json.dumps(rec) + "\n")


def cmd_inbox(args):
    inbox_file = Path(args.dir).resolve() / "user_inbox.jsonl"
    if not inbox_file.exists():
        print("(no user messages)")
        return
    print(inbox_file.read_text(encoding="utf-8").strip())


def cmd_stop(args):
    sfile = Path(args.dir).resolve() / "server.json"
    if not sfile.exists():
        print("No MnM server running.")
        return
    info = json.loads(sfile.read_text(encoding="utf-8"))
    try:
        req = urllib.request.Request(info["url"] + "/api/shutdown", data=b"{}", method="POST")
        urllib.request.urlopen(req, timeout=2.0).read()
        print(f"Stopped MnM server at {info['url']}")
    except Exception:
        print("MnM server already stopped.")
    sfile.unlink(missing_ok=True)


def main():
    p = argparse.ArgumentParser(description="MnM iOS GroupChat localhost CLI")
    sub = p.add_subparsers(dest="cmd", required=True)

    ps = sub.add_parser("start")
    ps.add_argument("--dir", default=".mnm")
    ps.add_argument("--port", type=int, default=8765)
    ps.add_argument("--bind", default="127.0.0.1", help="Host interface to bind (use 0.0.0.0 for LAN/mobile)")
    ps.add_argument("--title", default="MnM")
    ps.add_argument("--subtitle", default="5 People · Make No Mistake")
    ps.add_argument("--ledger", default=None)
    ps.add_argument("--no-open", action="store_true")
    ps.set_defaults(func=cmd_start)

    pp = sub.add_parser("post")
    pp.add_argument("--dir", default=".mnm")
    pp.add_argument(
        "--who",
        required=True,
        choices=["zuck", "einstein", "gordon-ramsay", "socrates", "karen", "user", "system"],
    )
    pp.add_argument("--text", default="")
    pp.add_argument("--text-file", default=None)
    pp.add_argument("--reply-to", default=None)
    pp.add_argument("--exp", default=None, help="Linked experiment ID in experiments.tsv, e.g. exp03")
    pp.add_argument("--evidence", default=None, help="Supporting proof, audit JSON summary, or citation")
    pp.add_argument("--artifact", default=None, help="File path or commit reference supporting this claim")
    pp.add_argument("--id", default=None)
    pp.set_defaults(func=cmd_post)

    pa = sub.add_parser("agent", help="Update an agent's live model, token usage, status, and task")
    pa.add_argument("--dir", default=".mnm")
    pa.add_argument("--who", required=True, choices=["zuck", "einstein", "gordon-ramsay", "socrates", "karen"])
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

    pr = sub.add_parser("react")
    pr.add_argument("--dir", default=".mnm")
    pr.add_argument("--id", required=True)
    pr.add_argument("--who", required=True)
    pr.add_argument("--emoji", required=True)
    pr.set_defaults(func=cmd_react)

    pi = sub.add_parser("inbox")
    pi.add_argument("--dir", default=".mnm")
    pi.set_defaults(func=cmd_inbox)

    pk = sub.add_parser("stop")
    pk.add_argument("--dir", default=".mnm")
    pk.set_defaults(func=cmd_stop)

    args = p.parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
