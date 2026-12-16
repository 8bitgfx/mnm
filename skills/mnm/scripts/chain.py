"""Append-only JSONL with a hash chain: each record stores the sha256 of the line before it.

Editing, deleting or reordering an earlier line breaks the chain, so a receipt or memory entry
changed outside MnM's scripts is detected (ledger.py refuses to crown, the guard blocks).
Files written before chaining existed are accepted up to their first chained line.
Python 3.9+ stdlib only.
"""

import hashlib
import json
from pathlib import Path
from typing import List, Optional, Tuple

from jsonl import locked


def _h(line: str) -> str:
    return hashlib.sha256(line.encode("utf-8")).hexdigest()


def _lines(path: Path) -> List[str]:
    return [ln for ln in path.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()] if path.exists() else []


def append(path, records: List[dict]) -> None:
    """Locked: two councils on different topics may record at once, and a race would look like tampering."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with locked(path):
        _append(path, records)


def _append(path: Path, records: List[dict]) -> None:
    prev = (_lines(path) or [None])[-1]
    out = []
    for rec in records:
        rec = dict(rec)
        rec["prev"] = _h(prev) if prev is not None else ""
        line = json.dumps(rec)
        out.append(line)
        prev = line
    with open(path, "ab+") as f:
        if f.tell():  # a write that was cut off left no line end: don't glue this record to it
            f.seek(-1, 2)
            if f.read(1) != b"\n":
                f.write(b"\n")
        f.write(("\n".join(out) + "\n").encode("utf-8"))


def verify(path) -> Tuple[bool, Optional[int]]:
    """(True, None) if intact; (False, line_number) at the first broken link."""
    path = Path(path)
    ok, line = _verify(_lines(path))
    if not ok:  # somebody may be writing this very moment; half a line is not tampering, so look again while nobody can
        try:
            with locked(path):
                ok, line = _verify(_lines(path))
        except OSError:
            pass
    return ok, line


def _verify(lines: List[str]) -> Tuple[bool, Optional[int]]:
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
