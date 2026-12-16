"""JSON files that several MnM processes use at once: append lines, change one file, and read them back.

Council roles post in parallel, so two appends can interleave and leave a broken line on Windows.
Each append holds an exclusive OS lock on a sidecar `.lock` file (msvcrt on Windows, flock elsewhere).
"""
import json
import os
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Iterator, List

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


def now() -> str:
    """The UTC timestamp MnM's records carry."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@contextmanager
def locked(path) -> Iterator[None]:
    """Hold the exclusive lock on `path`'s sidecar file."""
    fd = os.open(str(path) + ".lock", os.O_RDWR | os.O_CREAT, 0o600)
    try:
        _lock(fd)
        try:
            yield
        finally:
            _unlock(fd)
    finally:
        os.close(fd)


def read(path: Path) -> List[dict]:
    """Every record in the file, skipping broken lines and lines that are not objects; [] when there is no file."""
    out = []
    if path.exists():
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            try:
                rec = json.loads(line)
            except Exception:
                continue
            if isinstance(rec, dict):
                out.append(rec)
    return out


def read_json(path, tries: int = 40):
    """One JSON file that another process may be saving right now. Windows refuses to open it for that moment, and
    taking that for "there is none" lost messages and let two councils run at once. Raises when it stays unreadable."""
    for left in range(tries - 1, -1, -1):
        try:
            return json.loads(Path(path).read_text(encoding="utf-8"))
        except FileNotFoundError:
            raise
        except (OSError, ValueError):
            if not left:
                raise
            time.sleep(0.05)


def write_json(path, data) -> None:
    """Replace one JSON file in a single step, so a reader or a crash never sees half of it. Every writer has its own
    temporary file; Windows refuses the swap while somebody reads the old one, so it is tried again."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    for left in range(39, -1, -1):
        try:
            os.replace(tmp, path)
            return
        except PermissionError:
            if not left:
                tmp.unlink()
                raise
            time.sleep(0.05)


@contextmanager
def editing(path, default=None) -> Iterator:
    """Change one JSON file that other processes change too: `with editing(p) as data: data["x"] = 1`.
    Nobody else writes in between, so no change is lost. A file that can't be read stops the change, never empties it."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with locked(path):
        try:
            data = read_json(path)
        except FileNotFoundError:
            data = {} if default is None else default
        before = json.dumps(data)
        yield data
        if json.dumps(data) != before:
            write_json(path, data)


def append(path, records: Iterable[dict]) -> None:
    path = Path(path)
    sid = os.environ.get("MNM_SESSION")
    if sid:  # tag what this chat writes, so the panel can show one session at a time
        records = [dict(r, session=r.get("session") or sid) if isinstance(r, dict) else r for r in records]
    data = "".join(json.dumps(r) + "\n" for r in records)
    if not data:
        return
    with locked(path), open(path, "a", encoding="utf-8") as f:
        f.write(data)
