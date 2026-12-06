"""Sessions: one per chat or try, inside a project's .mnm folder.

Memory and the run ledger stay shared by the whole project. The chat, councils, questions and the
Referee's goal belong to a session, so a new chat on the same subject starts on a clean panel.

Writers tag what they record with the MNM_SESSION environment variable (set by the MCP server for
its chat); records written before sessions existed have no tag and show under "Earlier".
"""
import json
import os
import secrets
import time
from pathlib import Path
from typing import Optional

FILE = "sessions.json"


def _load(state_dir: Path) -> list:
    try:
        return json.loads((Path(state_dir) / FILE).read_text(encoding="utf-8")).get("list") or []
    except Exception:
        return []


def _save(state_dir: Path, items: list) -> None:
    p = Path(state_dir) / FILE
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps({"list": items[-200:]}, indent=2), encoding="utf-8")
    os.replace(tmp, p)


def all_sessions(state_dir: Path) -> list:
    return _load(state_dir)


def current(state_dir: Path) -> Optional[dict]:
    items = _load(state_dir)
    return items[-1] if items else None


def get(state_dir: Path, sid: Optional[str]) -> Optional[dict]:
    return next((s for s in _load(state_dir) if s.get("id") == sid), None)


def start(state_dir: Path, goal: str, mode: Optional[str] = None, domains: Optional[list] = None) -> dict:
    s = {"id": "s_" + secrets.token_hex(4), "title": (goal or "MnM")[:120], "goals": [goal] if goal else [],
         "mode": mode, "domains": domains or [], "started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    items = _load(state_dir)
    items.append(s)
    _save(state_dir, items)
    return s


def update(state_dir: Path, sid: str, **fields) -> Optional[dict]:
    items = _load(state_dir)
    for s in items:
        if s.get("id") == sid:
            s.update({k: v for k, v in fields.items() if v is not None})
            _save(state_dir, items)
            return s
    return None


def tag() -> Optional[str]:
    return os.environ.get("MNM_SESSION") or None


def belongs(rec: dict, sid: Optional[str]) -> bool:
    """sid None means 'Earlier': records from before sessions existed."""
    return (rec.get("session") or None) == sid
