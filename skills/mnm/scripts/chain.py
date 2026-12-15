"""Append-only JSONL with a hash chain: each record stores the sha256 of the line before it.

Editing, deleting or reordering an earlier line breaks the chain, so a receipt or memory entry
changed outside MnM's scripts is detected (ledger.py refuses to crown, the guard blocks).
Files written before chaining existed are accepted up to their first chained line.
Python 3.9+ stdlib only.
"""

import hashlib
import json
import os
from pathlib import Path
from typing import List, Optional, Tuple


def _h(line: str) -> str:
    return hashlib.sha256(line.encode("utf-8")).hexdigest()


def _last_line(path: Path) -> Optional[str]:
    if not path.exists():
        return None
    lines = [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    return lines[-1] if lines else None


def append(path, records: List[dict]) -> None:
    """Locked: two councils on different topics may record at once, and a race would look like tampering."""
    from jsonl import _lock, _unlock

    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(str(path) + ".lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        _lock(fd)
        try:
            _append(path, records)
        finally:
            _unlock(fd)
    finally:
        os.close(fd)


def _append(path: Path, records: List[dict]) -> None:
    prev = _last_line(path)
    out = []
    for rec in records:
        rec = dict(rec)
        rec["prev"] = _h(prev) if prev is not None else ""
        line = json.dumps(rec)
        out.append(line)
        prev = line
    with open(path, "a", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(out) + "\n")


def verify(path) -> Tuple[bool, Optional[int]]:
    """(True, None) if intact; (False, line_number) at the first broken link."""
    path = Path(path)
    if not path.exists():
        return True, None
    lines = [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]
    chained = False
    for i, line in enumerate(lines):
        try:
            rec = json.loads(line)
        except Exception:
            return False, i + 1
        if "prev" not in rec:
            if chained:
                return False, i + 1
            continue
        chained = True
        expected = _h(lines[i - 1]) if i > 0 else ""
        if rec["prev"] != expected:
            return False, i + 1
    return True, None
