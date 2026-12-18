#!/usr/bin/env python3
"""MnM vault: API keys the user typed into the chat panel, stored with the OS's own protection.

- Windows: DPAPI (CryptProtectData), readable only by this Windows user, in ~/.mnm/vault/<NAME>.dpapi
- macOS:   the login Keychain (security add-generic-password, service "mnm")
- Linux:   Secret Service via secret-tool when present; otherwise a 0600 file in ~/.mnm/vault (not encrypted;
           `vault.py list` says so)

Values never go to chat, memory or the audit log. Use one in a command without printing it:
  curl -H "Authorization: Bearer $(python vault.py get HF_TOKEN)" ...

  vault.py list | get NAME | delete NAME | set NAME   (set reads the value from stdin)
Python 3.9+ stdlib only.
"""

import base64
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import List, Optional

NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")
SERVICE = "mnm"
NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}


def vault_dir() -> Path:
    base = Path(os.environ.get("MNM_CONFIG") or Path.home() / ".mnm" / "config.json").parent
    return base / "vault"


def _check(name: str) -> str:
    if not NAME_RE.match(name or ""):
        raise ValueError("Key names are letters, digits and _, like HF_TOKEN or OPENAI_API_KEY.")
    return name


def backend() -> str:
    if os.environ.get("MNM_VAULT_BACKEND"):
        return os.environ["MNM_VAULT_BACKEND"]
    if os.name == "nt":
        return "dpapi"
    if sys.platform == "darwin" and shutil.which("security"):
        return "keychain"
    if shutil.which("secret-tool"):
        return "secret-service"
    return "file"


# ---------------------------------------------------------------- Windows DPAPI

def _dpapi(data: bytes, protect: bool) -> bytes:
    import ctypes
    from ctypes import wintypes

    class BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    buf = ctypes.create_string_buffer(data, len(data))
    src = BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    out = BLOB()
    crypt32, kernel32 = ctypes.windll.crypt32, ctypes.windll.kernel32
    fn = crypt32.CryptProtectData if protect else crypt32.CryptUnprotectData
    ok = fn(ctypes.byref(src), None, None, None, None, 0x1, ctypes.byref(out))  # CRYPTPROTECT_UI_FORBIDDEN
    if not ok:
        raise OSError("Windows refused to " + ("protect" if protect else "unprotect") + " the value.")
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        kernel32.LocalFree(out.pbData)


# ---------------------------------------------------------------- API

def put(name: str, value: str) -> str:
    _check(name)
    if not value:
        raise ValueError("Empty value.")
    b = backend()
    d = vault_dir()
    d.mkdir(parents=True, exist_ok=True)
    if b == "dpapi":
        (d / f"{name}.dpapi").write_bytes(_dpapi(value.encode("utf-8"), True))
    elif b == "keychain":
        subprocess.run(["security", "add-generic-password", "-U", "-a", name, "-s", SERVICE, "-w", value],
                       check=True, capture_output=True, **NO_WINDOW)
    elif b == "secret-service":
        subprocess.run(["secret-tool", "store", "--label", f"MnM {name}", "service", SERVICE, "name", name],
                       input=value, text=True, check=True, capture_output=True, **NO_WINDOW)
    else:
        f = d / f"{name}.txt"
        f.write_text(base64.b64encode(value.encode("utf-8")).decode(), encoding="utf-8")
        try:
            os.chmod(f, 0o600)
        except OSError:
            pass
    index = _index()
    index[name] = b
    (d / "index.json").write_text(json.dumps(index, indent=2), encoding="utf-8")
    return b


def get(name: str) -> Optional[str]:
    _check(name)
    b = _index().get(name)
    d = vault_dir()
    try:
        if b == "dpapi":
            return _dpapi((d / f"{name}.dpapi").read_bytes(), False).decode("utf-8")
        if b == "keychain":
            r = subprocess.run(["security", "find-generic-password", "-a", name, "-s", SERVICE, "-w"],
                               capture_output=True, text=True, **NO_WINDOW)
            return r.stdout.rstrip("\n") if r.returncode == 0 else None
        if b == "secret-service":
            r = subprocess.run(["secret-tool", "lookup", "service", SERVICE, "name", name], capture_output=True, text=True, **NO_WINDOW)
            return r.stdout if r.returncode == 0 else None
        if b == "file":
            return base64.b64decode((d / f"{name}.txt").read_text(encoding="utf-8")).decode("utf-8")
    except (OSError, ValueError):
        return None
    return None


def delete(name: str) -> bool:
    _check(name)
    index = _index()
    b = index.pop(name, None)
    d = vault_dir()
    if b == "keychain":
        subprocess.run(["security", "delete-generic-password", "-a", name, "-s", SERVICE], capture_output=True, **NO_WINDOW)
    elif b == "secret-service":
        subprocess.run(["secret-tool", "clear", "service", SERVICE, "name", name], capture_output=True, **NO_WINDOW)
    for f in (d / f"{name}.dpapi", d / f"{name}.txt"):
        if f.exists():
            f.unlink()
    if d.exists():
        (d / "index.json").write_text(json.dumps(index, indent=2), encoding="utf-8")
    return b is not None


def names() -> List[dict]:
    return [{"name": n, "store": b, "encrypted": b != "file"} for n, b in sorted(_index().items())]


def _index() -> dict:
    try:
        return json.loads((vault_dir() / "index.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def main() -> None:
    a = sys.argv[1:]
    try:
        if a[:1] == ["list"]:
            print(json.dumps(names(), indent=2))
        elif a[:1] == ["get"] and len(a) == 2:
            v = get(a[1])
            if v is None:
                print(f"No key named {a[1]}. Ask the user to add it in Settings in the MnM panel.", file=sys.stderr)
                sys.exit(1)
            sys.stdout.write(v)
        elif a[:1] == ["set"] and len(a) == 2:
            print(f"saved {a[1]} ({put(a[1], sys.stdin.read().strip())})")
        elif a[:1] == ["delete"] and len(a) == 2:
            print("deleted" if delete(a[1]) else "not found")
        else:
            print(__doc__)
            sys.exit(0 if a in (["-h"], ["--help"]) else 2)
    except ValueError as e:
        print(str(e), file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    main()
