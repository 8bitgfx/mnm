#!/usr/bin/env python3
"""Questions for the user, answered in the chat panel.

An agent (through the mnm_ask MCP tool, or this script) posts a question; it shows as a card in the
panel with a chime. Kinds:
  confirm  yes / no, with an optional note          ("Does this look good?")
  choice   one of the options, or the user's own     ("Which split should we keep?")
  multi    any number of the options, plus their own  ("Which of these should the PR include?")
  text     a free answer
  secret   an API key; saved to the OS vault (vault.py), never written to chat or to this file
  models   which models MnM's reviewers use; saved to ~/.mnm/config.json as the user's choice

State: .mnm/asks.json. The question is also a chat message, so it sits in the conversation.

  asks.py ask  --dir .mnm --kind confirm --question "Does this look good?" [--options a,b] [--name HF_TOKEN] [--wait 300]
  asks.py get  --dir .mnm --id <ask id>
Python 3.9+ stdlib only.
"""

import argparse
import json
import jsonl  # locked appends: council roles post in parallel
import os
import sys
import threading
import time
from pathlib import Path
from typing import List, Optional

SCRIPTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPTS_DIR))
import mnmconfig  # noqa: E402
import sessions  # noqa: E402
import vault  # noqa: E402

KINDS = ("confirm", "choice", "multi", "text", "secret", "models")
_lock = threading.Lock()

# Model names each CLI accepts, offered as one-click picks in the panel (the user can type any other).
SUGGEST = {
    "claude": ["opus", "fable", "sonnet", "haiku"],
    "codex": ["default", "gpt-6-luna"],
    "gemini": ["default"],
}


def _path(state_dir: Path) -> Path:
    return state_dir / "asks.json"


def load(state_dir: Path) -> dict:
    for _ in range(10):
        try:
            return json.loads(_path(state_dir).read_text(encoding="utf-8"))
        except FileNotFoundError:
            return {}
        except (OSError, ValueError):
            time.sleep(0.05)
    return {}


def _save(state_dir: Path, data: dict) -> None:
    p = _path(state_dir)
    tmp = p.with_name(f"asks.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    for _ in range(50):
        try:
            os.replace(tmp, p)
            return
        except PermissionError:
            time.sleep(0.05)
    os.replace(tmp, p)


def _post(state_dir: Path, msg: dict) -> None:
    jsonl.append(state_dir / "messages.jsonl", [msg])


def create(state_dir: Path, kind: str, question: str, options: Optional[List[str]] = None,
           name: Optional[str] = None, who: str = "builder") -> dict:
    if kind not in KINDS:
        raise ValueError(f"kind must be one of {', '.join(KINDS)}")
    if kind == "secret":
        vault._check(name or "")
    if kind in ("choice", "multi") and not options:
        raise ValueError(f"A {kind} question needs options.")
    state_dir.mkdir(parents=True, exist_ok=True)
    aid = f"a_{int(time.time() * 1000)}_{os.getpid()}"
    rec = {"id": aid, "kind": kind, "question": question.strip(), "options": options or [],
           "name": name, "who": who, "status": "open", "created": time.time()}
    if sessions.tag():
        rec["session"] = sessions.tag()  # the panel shows a session only its own questions
    if kind == "secret":
        rec["store_hint"] = vault.backend()
    if kind == "confirm" and not rec["options"]:
        rec["options"] = ["Yes", "No"]
    if kind == "models":
        cfg = mnmconfig.load()
        rec["clis"] = mnmconfig.installed_clis()
        rec["suggest"] = {c: SUGGEST.get(c, ["default"]) for c in rec["clis"]}
        rec["current"] = {"frontier": (cfg.get("models") or {}).get("frontier") or [], "routing": cfg.get("routing", "cross-family")}
    with _lock:
        data = load(state_dir)
        data[aid] = rec
        _save(state_dir, data)
    _post(state_dir, {"id": aid, "who": who, "text": rec["question"], "time": time.strftime("%H:%M"),
                      "provenance": "direct", "ask": aid})
    return rec


def answer(state_dir: Path, aid: str, value, note: str = "") -> dict:
    """Called by the panel. Returns the public record (secrets never included)."""
    with _lock:
        data = load(state_dir)
        rec = data.get(aid)
        if not rec:
            raise KeyError("No such question.")
        if rec["status"] != "open":
            raise ValueError("Already answered.")
        kind = rec["kind"]
        shown = ""
        if kind == "secret":
            store = vault.put(rec["name"], str(value or "").strip())
            rec["answer"] = {"saved": rec["name"], "store": store}
            shown = f"Saved {rec['name']} to the {'system vault' if store != 'file' else 'MnM vault (not encrypted)'}."
        elif kind == "models":
            v = value if isinstance(value, dict) else {}
            frontier = [str(m).strip() for m in (v.get("frontier") or []) if str(m).strip()]
            if not frontier:
                raise ValueError("Pick at least one model.")
            for m in frontier:
                mnmconfig.parse_model(m)
            cfg = mnmconfig.load()
            cfg.setdefault("models", {})["frontier"] = frontier
            if v.get("routing") in ("cross-family", "same"):
                cfg["routing"] = v["routing"]
            cfg["models_confirmed_by_user"] = True
            cfg["models_user_said"] = "chosen on MnM's research page"
            mnmconfig.save(cfg)
            rec["answer"] = {"frontier": frontier, "routing": cfg.get("routing", "cross-family")}
            shown = "Reviewers: " + ", ".join(frontier) + f" ({cfg.get('routing', 'cross-family')})"
        elif kind == "multi":
            picked = value if isinstance(value, list) else ([value] if value else [])
            picked = [str(v).strip() for v in picked if str(v).strip()]
            own = note.strip()
            if not picked and not own:
                raise ValueError("Pick at least one, or write your own answer.")
            rec["answer"] = {"value": "; ".join(picked + ([own] if own else [])), "values": picked, "note": own}
            shown = rec["answer"]["value"]
        else:
            text = str(value or "").strip()
            if not text:
                raise ValueError("Empty answer.")
            rec["answer"] = {"value": text, "note": note.strip()}
            shown = text + (f": {note.strip()}" if note.strip() else "")
        rec["status"] = "answered"
        rec["answered"] = time.time()
        data[aid] = rec
        _save(state_dir, data)
    msg = {"id": f"u_{int(time.time() * 1000)}", "who": "user", "text": shown, "time": time.strftime("%H:%M"),
           "provenance": "direct", "reply_to": aid, "answers": aid}
    _post(state_dir, msg)
    jsonl.append(state_dir / "user_inbox.jsonl", [msg])
    return public(rec)


def public(rec: dict) -> dict:
    return {k: v for k, v in rec.items() if k != "value"}


def wait(state_dir: Path, aid: str, timeout_s: float) -> dict:
    deadline = time.time() + max(0.0, timeout_s)
    while True:
        rec = load(state_dir).get(aid) or {}
        if rec.get("status") != "open" or time.time() >= deadline:
            return rec
        time.sleep(1.0)


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("ask")
    a.add_argument("--dir", default=".mnm")
    a.add_argument("--kind", required=True, choices=KINDS)
    a.add_argument("--question", required=True)
    a.add_argument("--options", default="", help="comma-separated, or |-separated when options contain commas")
    a.add_argument("--name", default=None)
    a.add_argument("--who", default="builder")
    a.add_argument("--wait", type=float, default=0)
    g = sub.add_parser("get")
    g.add_argument("--dir", default=".mnm")
    g.add_argument("--id", required=True)
    args = p.parse_args()
    st = Path(args.dir).resolve()
    if args.cmd == "ask":
        opts = [o.strip() for o in args.options.split("|" if "|" in args.options else ",") if o.strip()]
        rec = create(st, args.kind, args.question, opts, args.name, args.who)
        if args.wait:
            rec = wait(st, rec["id"], args.wait)
        print(json.dumps(public(rec), indent=2))
    else:
        print(json.dumps(public(load(st).get(args.id) or {}), indent=2))


if __name__ == "__main__":
    main()
