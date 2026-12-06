#!/usr/bin/env python3
"""MnM council: runs the Scout, Reviewer and Questioner on real models, in parallel.

The stage decides who reviews; the Builder cannot hand-pick one role. Each role runs in a
read-only CLI session (claude -p, codex exec, gemini -p) on the model the user chose, from
another family than the Builder when possible. Output must follow the role's contract and cite
evidence; a reply that does not is sent back once with the errors, then marked REJECTED.

Results go to .mnm/council/<job>.json, memory (questions, sources, disagreements), the chat
panel (with the real model id) and an audit receipt (check "council").

  council.py start --dir .mnm --stage gate --subject "..." [--files a.py,b.py] [--builder anthropic]
  council.py run   --dir .mnm --job <id>          (internal: the detached worker)
  council.py status --dir .mnm [--job <id>]
Python 3.9+ stdlib only.
"""

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

SCRIPTS_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import mnmconfig  # noqa: E402
from audit import write_receipt  # noqa: E402

# Windows: a process without a console makes every console child (python, claude, codex) open a
# visible window. CREATE_NO_WINDOW gives children a hidden console instead.
NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}

# Who reviews at each stage. Fixed: the Builder can't drop a role.
STAGES = {
    "consult": ("scout", "questioner"),      # planning, nothing run yet
    "framing": ("scout", "questioner"),      # comparing independent framings
    "stall": ("scout", "questioner"),        # plateau or pivot
    "gate": ("scout", "reviewer", "questioner"),     # after work that changes data, method, ruler or proof
    "claim": ("scout", "reviewer", "questioner"),    # before telling the user something is better / true
    "appraise": ("scout", "reviewer", "questioner"), # explaining someone else's work
}
PROVIDER_NAME = {"anthropic": "Anthropic", "openai": "OpenAI", "google": "Google"}
ROLE_TIMEOUT_S = int(os.environ.get("MNM_ROLE_TIMEOUT_S", "1500"))

CONTRACTS = {
    "reviewer": """End your reply with one fenced ```json block:
{"verdict": "KILL" | "FIX_FIRST" | "PASS",
 "findings": [{"issue": "...", "evidence": "path/file.py:123 | aud_xxxx | mem_xxxx | derivation: <the steps>",
               "severity": "critical" | "major" | "minor", "falsification_test": "..."}],
 "verified": ["mem_... ids of derivations you checked and found correct"],
 "chat": ["1 to 3 short messages for the user, exact numbers and references"]}
Every finding needs evidence that exists: a real file:line in this project, a receipt id from the
packet, a memory id, or a written derivation. No evidence, no finding. PASS with no findings is fine.""",
    "questioner": """End your reply with one fenced ```json block:
{"questions": [{"q": "a question ending with ?", "targets": "the claim, exp_id, theorem or plan section",
                "parent": "mem_... id of the open question this continues, or null"}],
 "disagreements": ["contradictions between claims and evidence, as statements"],
 "chat": ["1 to 3 of the questions, verbatim"]}
Questions only: never suggest a method, fix or next step. Go deep on the answer that exposed the most.""",
    "scout": """End your reply with one fenced ```json block:
{"findings": [{"title": "...", "url": "https://...", "mechanism": "why it works / what it states",
               "status": "EXISTS" | "PARTIAL" | "UNEXPLORED", "limits": "where it breaks here"}],
 "best_known": "the current best known result or tool for this problem, with its source",
 "chat": ["1 to 3 short messages"]}
Only cite sources you actually found and read. No URL, no finding.""",
}

SUGGESTION_RE = re.compile(r"^\s*(try|use|switch|add|replace|consider|you should|we should|i suggest|i recommend|recommend|instead)\b", re.I)


def now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def job_path(state_dir: Path, job: str) -> Path:
    return state_dir / "council" / f"{job}.json"


def read_job(state_dir: Path, job: str) -> dict:
    for _ in range(20):  # the worker may be mid-replace (Windows) or mid-write
        try:
            return json.loads(job_path(state_dir, job).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            time.sleep(0.1)
    return json.loads(job_path(state_dir, job).read_text(encoding="utf-8"))


def write_job(state_dir: Path, rec: dict) -> None:
    """Callers hold the job lock, so `rec` can't change while it is serialised."""
    p = job_path(state_dir, rec["job"])
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(f"{p.stem}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(rec, indent=2), encoding="utf-8")
    for attempt in range(50):  # Windows refuses to replace a file another process has open
        try:
            os.replace(tmp, p)
            return
        except PermissionError:
            time.sleep(0.1)
    os.replace(tmp, p)


# ---------------------------------------------------------------- prompt

def _domain_text(domains: List[str]) -> str:
    out = []
    for d in domains:
        p = SKILL_DIR / "domains" / d / "DOMAIN.md"
        if p.exists():
            out.append(p.read_text(encoding="utf-8"))
    return "\n\n".join(out)


def _packet(state_dir: Path, role: str, ledger: Optional[str]) -> str:
    cmd = [sys.executable, str(SCRIPTS_DIR / "memory.py"), "packet", "--dir", str(state_dir), "--role", role]
    if ledger:
        cmd += ["--ledger", ledger]
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=60, cwd=str(state_dir.parent), **NO_WINDOW).stdout
    except Exception as e:  # the packet is helpful, not essential
        return f"(packet unavailable: {e})"


def build_prompt(state_dir: Path, rec: dict, role: str) -> str:
    role_md = (SKILL_DIR / "agents" / f"{role}.md").read_text(encoding="utf-8")
    parts = [
        role_md,
        "# Domain pack\n" + (_domain_text(rec.get("domains") or []) or "(core only)"),
        "# Context packet\n" + _packet(state_dir, role, rec.get("ledger")),
        f"# Stage: {rec['stage']}\n# What to review\n{rec['subject']}",
    ]
    if rec.get("files"):
        parts.append("# Files (project root is your working directory; contents below, cite them as path:line)")
        budget = 200_000
        for f in rec["files"]:
            try:
                text = (state_dir.parent / f).read_text(encoding="utf-8", errors="replace")
            except OSError:
                parts.append(f"## {f}\n(not readable)")
                continue
            if len(text) > min(60_000, budget):
                parts.append(f"## {f}\n(too large to inline; read it yourself)")
                continue
            budget -= len(text)
            numbered = "\n".join(f"{i:>5}  {ln}" for i, ln in enumerate(text.splitlines(), 1))
            parts.append(f"## {f}\n```\n{numbered}\n```")
    parts.append("You are read-only: read files and search, never edit or run anything that changes state.")
    parts.append(CONTRACTS[role])
    return "\n\n".join(parts)


# ---------------------------------------------------------------- running a role

def cli_command(cli: str, model: str, project: Path, out_file: Path) -> List[str]:
    fake = os.environ.get("MNM_COUNCIL_FAKE")
    if fake:  # tests: a script that plays the model
        return [sys.executable, fake, cli, model]
    m = [] if model in ("", "default") else None
    if cli == "claude":
        cmd = ["claude", "-p", "--output-format", "text", "--no-session-persistence",
               "--allowedTools", "Read,Grep,Glob,WebSearch,WebFetch",
               "--disallowedTools", "Write,Edit,MultiEdit,NotebookEdit,Bash"]
        return cmd + ([] if m == [] else ["--model", model])
    if cli == "codex":
        cmd = ["codex", "exec", "-s", "read-only", "-C", str(project), "--skip-git-repo-check",
               "--ephemeral", "-o", str(out_file)]
        return cmd + ([] if m == [] else ["-m", model]) + ["-"]
    if cli == "gemini":
        cmd = ["gemini", "-p", "Follow the instructions given on stdin."]
        return cmd + ([] if m == [] else ["-m", model])
    raise ValueError(f"unknown CLI {cli}")


def call_model(cli: str, model: str, prompt: str, project: Path) -> str:
    fd, name = tempfile.mkstemp(prefix="mnm_council_", suffix=".txt")
    os.close(fd)  # the CLI writes it; an open handle would block that on Windows
    out_file = Path(name)
    env = dict(os.environ, MNM_REVIEWER="1")  # our own hooks stay quiet inside reviewer sessions
    try:
        cmd = cli_command(cli, model, project, out_file)
        exe = shutil.which(cmd[0]) or cmd[0]
        proc = subprocess.run([exe] + cmd[1:], input=prompt, capture_output=True, text=True, **NO_WINDOW,
                              encoding="utf-8", errors="replace", timeout=ROLE_TIMEOUT_S, cwd=str(project), env=env)
        text = out_file.read_text(encoding="utf-8", errors="replace") if out_file.stat().st_size else ""
        text = text or proc.stdout or ""
        if not text.strip():
            raise RuntimeError(f"{cli} returned nothing (exit {proc.returncode}): {(proc.stderr or '')[-400:]}")
        return text
    finally:
        try:
            out_file.unlink()
        except OSError:
            pass


def parse_contract(text: str) -> Optional[dict]:
    blocks = re.findall(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    for b in reversed(blocks):
        try:
            return json.loads(b)
        except Exception:
            continue
    return None


def _evidence_ok(ev: str, project: Path, state_dir: Path) -> bool:
    ev = (ev or "").strip()
    if not ev:
        return False
    if ev.lower().startswith("derivation:"):
        return len(ev) > 40
    known = ""
    for f in ("audits.jsonl", "memory.jsonl"):
        p = state_dir / f
        if p.exists():
            known += p.read_text(encoding="utf-8", errors="replace")
    for ref in re.findall(r"\b(?:aud|mem)_[0-9a-f]{6,}\b", ev):
        if ref in known:
            return True
    for path, line in re.findall(r"([\w./\\-]+\.\w+):(\d+)", ev):
        p = (project / path)
        if p.is_file():
            try:
                n = sum(1 for _ in p.open(encoding="utf-8", errors="replace"))
            except OSError:
                continue
            if 1 <= int(line) <= n:
                return True
    return False


def validate(role: str, data: Optional[dict], project: Path, state_dir: Path) -> List[str]:
    if not isinstance(data, dict):
        return ["No parsable ```json block at the end of the reply."]
    errs = []
    chat = data.get("chat")
    if not isinstance(chat, list) or not chat or not all(isinstance(c, str) and c.strip() for c in chat):
        errs.append("`chat` must be a list of 1 to 3 non-empty strings.")
    if role == "reviewer":
        if data.get("verdict") not in ("KILL", "FIX_FIRST", "PASS"):
            errs.append("`verdict` must be KILL, FIX_FIRST or PASS.")
        for i, f in enumerate(data.get("findings") or []):
            if not _evidence_ok(str(f.get("evidence", "")), project, state_dir):
                errs.append(f"finding {i + 1} ('{str(f.get('issue', ''))[:60]}') has no checkable evidence: "
                            "cite an existing file:line, a receipt or memory id from the packet, or 'derivation: <steps>'.")
        if data.get("verdict") in ("KILL", "FIX_FIRST") and not data.get("findings"):
            errs.append("A KILL or FIX_FIRST verdict needs at least one finding with evidence.")
    elif role == "questioner":
        qs = data.get("questions") or []
        if not qs:
            errs.append("No questions.")
        for i, q in enumerate(qs):
            text = str(q.get("q", "")).strip() if isinstance(q, dict) else str(q)
            if not text.endswith("?"):
                errs.append(f"question {i + 1} is not a question: '{text[:80]}'")
            elif SUGGESTION_RE.search(text):
                errs.append(f"question {i + 1} is a suggestion in disguise: '{text[:80]}'")
    elif role == "scout":
        for i, f in enumerate(data.get("findings") or []):
            if not str(f.get("url", "")).startswith(("http://", "https://")):
                errs.append(f"finding {i + 1} ('{str(f.get('title', ''))[:60]}') has no URL.")
            if f.get("status") not in ("EXISTS", "PARTIAL", "UNEXPLORED"):
                errs.append(f"finding {i + 1} needs status EXISTS, PARTIAL or UNEXPLORED.")
    return errs


def run_role(state_dir: Path, rec: dict, role: str, lock: threading.Lock) -> None:
    project = state_dir.parent
    slot = rec["roles"][role]
    attempts: list = []
    data = None
    reasoning = ""
    try:
        prompt = build_prompt(state_dir, rec, role)
        for _ in range(2):
            try:
                text = call_model(slot["cli"], slot["model"], prompt, project)
            except Exception as e:
                attempts.append({"error": str(e)})
                break
            data = parse_contract(text)
            errs = validate(role, data, project, state_dir)
            attempts.append({"errors": errs, "chars": len(text)})
            reasoning = text[-20000:]
            if not errs:
                break
            prompt += ("\n\n# Your previous reply was rejected\n" + "\n".join(f"- {e}" for e in errs) +
                       "\nAnswer again, fixing every point. Keep the same contract.")
    except Exception as e:  # never leave a role silently "running"
        import traceback
        attempts.append({"error": f"{type(e).__name__}: {e}", "trace": traceback.format_exc()[-1500:]})
    last = attempts[-1] if attempts else {"error": "no attempt"}
    with lock:
        slot["attempts"] = attempts
        slot["finished"] = now()
        slot["reasoning"] = reasoning
        if "error" in last:
            slot["status"] = "FAILED"
        elif last.get("errors"):
            slot["status"] = "REJECTED"
            slot["parsed"] = data
        else:
            slot["status"] = "OK"
            slot["parsed"] = data
        write_job(state_dir, rec)


# ---------------------------------------------------------------- recording results

def _py(script: str, *args: str, cwd: Path) -> None:
    subprocess.run([sys.executable, str(SCRIPTS_DIR / script), *args], capture_output=True, text=True, **NO_WINDOW,
                   stdin=subprocess.DEVNULL, cwd=str(cwd), timeout=60)


def record(state_dir: Path, rec: dict) -> None:
    project = state_dir.parent
    d = str(state_dir)
    tag = f"council:{rec['job']}"
    for role, slot in rec["roles"].items():
        data = slot.get("parsed") or {}
        if slot["status"] != "OK":
            _py("chat.py", "post", "--dir", d, "--who", role, "--source-model", slot["model"], "--provenance", "subagent",
                "--text", f"{role} reply {slot['status'].lower()}: " + "; ".join(
                    (slot.get("attempts") or [{}])[-1].get("errors") or [str((slot.get("attempts") or [{}])[-1].get("error", ""))])[:600],
                cwd=project)
            continue
        if role == "questioner":
            for q in data.get("questions") or []:
                args = ["add", "--dir", d, "--kind", "question", "--who", "questioner", "--text", str(q.get("q", "")), "--tags", tag]
                if q.get("parent"):
                    args += ["--parent", str(q["parent"])]
                _py("memory.py", *args, cwd=project)
            for dis in data.get("disagreements") or []:
                _py("memory.py", "add", "--dir", d, "--kind", "disagreement", "--who", "questioner", "--text", str(dis), "--tags", tag, cwd=project)
        elif role == "scout":
            for f in data.get("findings") or []:
                _py("memory.py", "add", "--dir", d, "--kind", "source", "--who", "scout", "--text",
                    f"{f.get('title', '')} [{f.get('status', '')}]: {f.get('mechanism', '')} Limits: {f.get('limits', '')}",
                    "--url", str(f.get("url", "")), "--tags", tag, cwd=project)
        elif role == "reviewer":
            for f in data.get("findings") or []:
                _py("memory.py", "add", "--dir", d, "--kind", "disagreement", "--who", "reviewer", "--text",
                    f"[{f.get('severity', '')}] {f.get('issue', '')} Evidence: {f.get('evidence', '')}. Test: {f.get('falsification_test', '')}",
                    "--tags", tag, cwd=project)
            for mid in data.get("verified") or []:
                _py("memory.py", "check", "--dir", d, "--id", str(mid), "--by", f"reviewer ({slot['model']})",
                    "--evidence", tag, cwd=project)
        _py("chat.py", "post", "--dir", d, "--who", role, "--source-model", slot["model"], "--provenance", "subagent",
            "--evidence", tag, "--text", " || ".join(str(c) for c in (data.get("chat") or [])[:3]), cwd=project)

    statuses = {r: s["status"] for r, s in rec["roles"].items()}
    rev = rec["roles"].get("reviewer")
    if rev:
        verdict = (rev.get("parsed") or {}).get("verdict") if rev["status"] == "OK" else "INCOMPLETE"
    else:
        verdict = "DONE" if all(s == "OK" for s in statuses.values()) else "INCOMPLETE"
    rec["verdict"] = verdict
    out = {"check": "council", "stage": rec["stage"], "job": rec["job"], "verdict": verdict,
           "roles": {r: {"status": s["status"], "model": s["model"], "cli": s["cli"]} for r, s in rec["roles"].items()},
           "subject": rec["subject"][:300]}
    write_receipt(str(state_dir / "audits.jsonl"), out)
    rec["receipt"] = out.get("audit_id")


# ---------------------------------------------------------------- commands

def start_job(state_dir: Path, stage: str, subject: str, files: List[str], domains: List[str],
              builder_family: Optional[str], ledger: Optional[str] = None, detach: bool = True) -> dict:
    if stage not in STAGES:
        raise ValueError(f"stage must be one of {', '.join(STAGES)}")
    cfg = mnmconfig.load()
    if not mnmconfig.models_chosen(cfg):
        raise LookupError(mnmconfig.needs_user_message())
    pick = mnmconfig.pick_reviewer(builder_family, cfg)
    state_dir.mkdir(parents=True, exist_ok=True)
    job = "c_" + hashlib.blake2b(f"{now()}|{stage}|{subject}|{time.time()}".encode(), digest_size=5).hexdigest()
    rec = {"job": job, "stage": stage, "subject": subject, "files": files, "domains": domains,
           "ledger": ledger, "builder_family": builder_family, "status": "running", "started": now(),
           "roles": {r: {"status": "running", "cli": pick["cli"], "model": pick["model"], "family": pick["family"],
                         "cross_family": pick["cross_family"]} for r in STAGES[stage]}}
    write_job(state_dir, rec)
    for r in STAGES[stage]:
        _py("chat.py", "agent", "--dir", str(state_dir), "--who", r, "--model", pick["model"], "--provider", PROVIDER_NAME.get(pick["family"], pick["family"]),
            "--status", "working", "--task", f"{stage}: {subject[:80]}", cwd=state_dir.parent)
    if detach:
        kw = {}
        if os.name == "nt":
            kw["creationflags"] = 0x08000000 | 0x00000200  # CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP (hidden console the children share)
        else:
            kw["start_new_session"] = True
        subprocess.Popen([sys.executable, str(Path(__file__).resolve()), "run", "--dir", str(state_dir), "--job", job],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         cwd=str(state_dir.parent), **kw)
    else:
        run_job(state_dir, job)
    return read_job(state_dir, job)


def run_job(state_dir: Path, job: str) -> None:
    rec = read_job(state_dir, job)
    lock = threading.Lock()
    threads = [threading.Thread(target=run_role, args=(state_dir, rec, r, lock)) for r in rec["roles"]]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    try:
        record(state_dir, rec)
    finally:
        rec["status"] = "done"
        rec["finished"] = now()
        write_job(state_dir, rec)
        for r in rec["roles"]:
            _py("chat.py", "agent", "--dir", str(state_dir), "--who", r, "--status", "idle", cwd=state_dir.parent)


def summary(rec: dict) -> dict:
    roles = {}
    for r, s in rec["roles"].items():
        p = s.get("parsed") or {}
        roles[r] = {"status": s["status"], "model": f"{s['cli']}:{s['model']}", "cross_family": s.get("cross_family")}
        if r == "reviewer":
            roles[r].update(verdict=p.get("verdict"), findings=p.get("findings"), verified=p.get("verified"))
        elif r == "questioner":
            roles[r].update(questions=p.get("questions"), disagreements=p.get("disagreements"))
        elif r == "scout":
            roles[r].update(findings=p.get("findings"), best_known=p.get("best_known"))
        if s["status"] != "OK":
            roles[r]["problem"] = (s.get("attempts") or [{}])[-1]
    return {"job": rec["job"], "stage": rec["stage"], "status": rec["status"], "verdict": rec.get("verdict"),
            "receipt": rec.get("receipt"), "roles": roles}


def pending_jobs(state_dir: Path) -> List[dict]:
    out = []
    for p in sorted((state_dir / "council").glob("c_*.json")):
        try:
            rec = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        if rec.get("status") == "running":
            out.append(rec)
    return out


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description="MnM council: the whole team, on real models")
    sub = p.add_subparsers(dest="cmd", required=True)
    ps = sub.add_parser("start")
    ps.add_argument("--dir", default=".mnm")
    ps.add_argument("--stage", choices=list(STAGES), required=True)
    ps.add_argument("--subject", required=True)
    ps.add_argument("--files", default="")
    ps.add_argument("--domains", default="")
    ps.add_argument("--builder", default=None, help="Builder's model family: anthropic, openai, google")
    ps.add_argument("--ledger", default=None)
    ps.add_argument("--wait", action="store_true", help="Run in this process and print the result")
    pr = sub.add_parser("run")
    pr.add_argument("--dir", default=".mnm")
    pr.add_argument("--job", required=True)
    pt = sub.add_parser("status")
    pt.add_argument("--dir", default=".mnm")
    pt.add_argument("--job", default=None)
    a = p.parse_args()
    state_dir = Path(a.dir).resolve()
    if a.cmd == "start":
        try:
            rec = start_job(state_dir, a.stage, a.subject, [f for f in a.files.split(",") if f],
                            [d for d in a.domains.split(",") if d], a.builder, a.ledger, detach=not a.wait)
        except LookupError as e:
            print(str(e), file=sys.stderr)
            sys.exit(3)
        print(json.dumps(summary(rec), indent=2))
    elif a.cmd == "run":
        run_job(state_dir, a.job)
    else:
        if a.job:
            print(json.dumps(summary(read_job(state_dir, a.job)), indent=2))
        else:
            print(json.dumps([summary(r) for r in pending_jobs(state_dir)], indent=2))


if __name__ == "__main__":
    main()
