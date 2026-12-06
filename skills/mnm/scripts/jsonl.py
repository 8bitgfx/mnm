"""Append JSON lines safely when several MnM processes write the same file at once.

Council roles post in parallel, so two appends can interleave and leave a broken line on Windows.
Each append holds an exclusive OS lock on a sidecar `.lock` file (msvcrt on Windows, flock elsewhere).
"""
import json
import os
import time
from pathlib import Path
from typing import Iterable

if os.name == "nt":
    import msvcrt

    def _lock(fd: int) -> None:
        for _ in range(500):  # up to ~5 s
            try:
                msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                return
            except OSError:
                time.sleep(0.01)
        raise TimeoutError("could not lock the MnM log")

    def _unlock(fd: int) -> None:
        msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
else:
    import fcntl

    def _lock(fd: int) -> None:
        fcntl.flock(fd, fcntl.LOCK_EX)

    def _unlock(fd: int) -> None:
        fcntl.flock(fd, fcntl.LOCK_UN)


def append(path, records: Iterable[dict]) -> None:
    path = Path(path)
    sid = os.environ.get("MNM_SESSION")
    if sid:  # tag what this chat writes, so the panel can show one session at a time
        records = [dict(r, session=r.get("session") or sid) if isinstance(r, dict) else r for r in records]
    data = "".join(json.dumps(r) + "\n" for r in records)
    if not data:
        return
    fd = os.open(str(path) + ".lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        _lock(fd)
        try:
            with open(path, "a", encoding="utf-8") as f:
                f.write(data)
        finally:
            _unlock(fd)
    finally:
        os.close(fd)
