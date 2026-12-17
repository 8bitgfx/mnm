#!/usr/bin/env python3
"""MnM MCP server (stdio). The one door into MnM for any agent host.

Tools: mnm_start, mnm_setup, mnm_council, mnm_wait, mnm_check, mnm_ledger, mnm_memory, mnm_status.
- mnm_start asks the user for models through the host's own form (MCP elicitation) when none are set,
  creates .mnm/, and opens the chat panel in the user's browser.
- mnm_council runs the whole team for a stage on the user's models (council.py); the agent can't
  pick one reviewer or write a verdict itself.
- The rest wrap the existing scripts so every record is written the same way.
Python 3.9+ stdlib only. Newline-delimited JSON-RPC 2.0 on stdin/stdout.
"""

import json
import os
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Dict, List, Optional

SCRIPTS_DIR = Path(__file__).resolve().parent
SKILL_DIR = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import asks  # noqa: E402
import council  # noqa: E402
import guard  # noqa: E402
import jsonl  # noqa: E402
import memory  # noqa: E402
import mnmconfig  # noqa: E402
import packet  # noqa: E402
import sessions  # noqa: E402
from watchdog import run_bounded  # noqa: E402

# Windows: a process without a console makes every console child (python, claude, codex) open a
# visible window. CREATE_NO_WINDOW gives children a hidden console instead.
NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}

PROTOCOL = "2025-06-18"
VERSION = "0.3.10"
INSTRUCTIONS = """MnM: Make No Mistake. Rigorous research: math, ML, software performance, science.
Call mnm_start before anything else in a research task. Get reviews only from mnm_council (the stage decides
who reviews) and wait with mnm_wait. Run checks with mnm_check, log runs with mnm_ledger, record findings with
mnm_memory. Before reporting any result as better, faster, proved or significant, run mnm_council stage=claim
and report its verdict. Read the skill's SKILL.md and the domain packs mnm_start lists for how to think."""


def _arr(desc: str) -> dict:
    return {"type": "array", "items": {"type": "string"}, "description": desc}


TOOLS = [
    {"name": "mnm_start", "description": "Start or resume MnM in this project. Asks the user for models if none are set, creates .mnm/, opens the chat panel in the user's browser, and returns the resume packet (goal, state, decisions, dead ends, next step), the rules and the domain packs to read.",
     "inputSchema": {"type": "object", "properties": {
         "goal": {"type": "string", "description": "The question or task, in one sentence, in the user's words where you can"},
         "why": {"type": "string", "description": "Why the user wants it, only if they said so"},
         "mode": {"type": "string", "enum": ["consult", "investigate", "appraise"]},
         "domains": {"type": "array", "items": {"type": "string", "enum": ["ml", "math", "perf", "science", "quant"]}},
         "ledger": {"type": "string", "description": "Ledger file for measured runs, e.g. experiments.tsv"},
         "session": {"type": "string", "enum": ["auto", "new", "continue"],
                     "description": "auto (default): a new chat gets a new session; later calls in this chat keep it. "
                                    "new: start a fresh session in this chat (a new try or a new subject). "
                                    "continue: pick up the project's latest session (only when the user asks to resume)."}},
         "required": ["goal", "mode"]}},
    {"name": "mnm_setup", "description": "Save the models the USER named for MnM's reviewers (best first, e.g. 'codex:gpt-6-luna, claude:claude-opus-5-5', or 'opencode:<provider>/<model>'). Only call with the user's own answer, never your choice.",
     "inputSchema": {"type": "object", "properties": {
         "frontier": {"type": "string"}, "cheap": {"type": "string"},
         "cheap_roles": {"type": "string", "description": "Roles the user allowed on the cheap models: 'scout' or 'none'. Reviewers never."},
         "routing": {"type": "string", "enum": ["cross-family", "same"]},
         "user_said": {"type": "string", "description": "The user's words, quoted"}},
         "required": ["frontier", "user_said"]}},
    {"name": "mnm_council", "description": "Run the review team for a stage, in parallel, on the user's models. Every stage has the Socratic Questioner, except rivals, where a Scout argues each hypothesis in the matrix; all but followup have the Scout; gate, claim and appraise add the Reviewer; consult, stall, claim and appraise add the Referee. Returns a job id; then call mnm_wait.",
     "inputSchema": {"type": "object", "properties": {
         "stage": {"type": "string", "enum": list(council.STAGES)},
         "subject": {"type": "string", "description": "What to review: the claim, plan, result or diff, with exact numbers, exp ids and receipt ids"},
         "files": _arr("Project-relative files the reviewers should read"),
         "topic": {"type": "string", "description": "A separate line of work in this chat, e.g. 'speed' or 'optimization'. "
                   "Councils on different topics run in parallel, each with its own questions and followups; one "
                   "council runs per topic. Omit for the chat's main line of work."},
         "stakes": {"type": "string", "enum": ["normal", "high"], "description": "high: the full team even when the config makes councils lazy"}},
         "required": ["stage", "subject"]}},
    {"name": "mnm_wait", "description": "Wait for a council job (default: the latest running) and return every role's findings, questions, sources and verdict.",
     "inputSchema": {"type": "object", "properties": {
         "job": {"type": "string"}, "timeout_s": {"type": "integer", "minimum": 5, "maximum": 600}}}},
    {"name": "mnm_check", "description": "Run a deterministic check and record its receipt. tool=audit (ML data: duplicates, groups, tuned-on, leak-scan, temporal, near-dup, judge-agreement, calibration, significance, suite-check) or checks (lean-check, bench-compare, equivalence, power, multitest, cluster-ci, neff, dsr, referee-anchor, custom, tools = the project's own checks). args = the subcommand and its flags.",
     "inputSchema": {"type": "object", "properties": {
         "tool": {"type": "string", "enum": ["audit", "checks"]}, "args": _arr("e.g. ['bench-compare','--base','a.json','--cand','b.json']")},
         "required": ["tool", "args"]}},
    {"name": "mnm_ledger", "description": "Run ledger.py (init, log, report, ...). The audit log and chat dir are added for you.",
     "inputSchema": {"type": "object", "properties": {"args": _arr("e.g. ['log','--exp','e3','--metric-val','0.41',...]")}, "required": ["args"]}},
    {"name": "mnm_memory", "description": "Run memory.py (add, answer, resolve, check, reopen, retire, list, search, packet). --dir .mnm is added for you. You record as the Builder; --who user needs the user's own words, or --from with the id of their prompt, message or mnm_ask answer. After losing context: ['packet','--role','builder'].",
     "inputSchema": {"type": "object", "properties": {"args": _arr("e.g. ['add','--kind','deadend','--text','...','--files','a.py','--reopen-if','...']")}, "required": ["args"]}},
    {"name": "mnm_ask", "description": "Ask the user in the MnM chat panel (it chimes) and wait for the answer. kind: confirm (yes/no, e.g. 'Does this look good?'), choice (pick one of the options), multi (pick any of the options), text, secret (an API key: saved to the OS vault, never shown to you; use it in commands as $(python <scripts>/vault.py get NAME)), models (which reviewer models). Prefer this to asking in the terminal. If it returns 'waiting', call again with ask_id.",
     "inputSchema": {"type": "object", "properties": {
         "kind": {"type": "string", "enum": ["confirm", "choice", "multi", "text", "secret", "models"]},
         "question": {"type": "string"},
         "options": _arr("Answers to offer (choice, multi; optional for confirm). Recommended first."),
         "name": {"type": "string", "description": "secret only: the key's name, e.g. HF_TOKEN"},
         "ask_id": {"type": "string", "description": "Keep waiting on a question you already asked"},
         "wait_s": {"type": "integer", "minimum": 0, "maximum": 600}}}},
    {"name": "mnm_reply", "description": "Answer the user in the MnM chat panel as the Builder (when they wrote to you there, reply_to their message id).",
     "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}, "reply_to": {"type": "string"}}, "required": ["text"]}},
    {"name": "mnm_research", "description": "The research engine (research.py): token budget and usage, competing hypotheses (ACH matrix, standing nulls, crucial experiments, forecasts, results) and the value-of-information queue. args = the subcommand and its flags, e.g. ['next'], ['hyp','--text','...'], ['pick'], ['tokens'].",
     "inputSchema": {"type": "object", "properties": {"args": _arr("e.g. ['matrix']")}, "required": ["args"]}},
    {"name": "mnm_status", "description": "What MnM still requires before you can finish: models, running councils, unreviewed work, the latest verdict.",
     "inputSchema": {"type": "object", "properties": {}}},
]


def words(args) -> List[str]:
    """The arguments of a script. Some hosts hand the list over as one JSON text, some models write numbers in it."""
    if isinstance(args, str):
        try:
            args = json.loads(args)
        except ValueError:
            pass
    if not isinstance(args, list):
        raise RuntimeError('args is a list of words, e.g. ["status"]')
    return [str(x) for x in args]


def flag(args: List[str], name: str) -> Optional[str]:
    """The value given for --name, as `--name x` or `--name=x`; None when it is not there."""
    for i, x in enumerate(args):
        if x == name:
            return args[i + 1] if i + 1 < len(args) else ""
        if x.startswith(name + "="):
            return x[len(name) + 1:]
    return None


class Server:
    def __init__(self) -> None:
        self.out_lock = threading.Lock()
        self.pending: Dict[int, "queue.Queue[dict]"] = {}
        self.next_id = 1_000_000
        self.client: dict = {}
        self.client_caps: dict = {}
        self.session: Optional[str] = None  # one MnM session per chat (this server process) unless asked otherwise

    # ---------------------------------------------------------- transport
    def send(self, msg: dict) -> None:
        with self.out_lock:
            sys.stdout.write(json.dumps(msg) + "\n")
            sys.stdout.flush()

    def request_client(self, method: str, params: dict, timeout: float = 900) -> dict:
        rid = self.next_id
        self.next_id += 1
        q: "queue.Queue[dict]" = queue.Queue()
        self.pending[rid] = q
        self.send({"jsonrpc": "2.0", "id": rid, "method": method, "params": params})
        try:
            return q.get(timeout=timeout)
        finally:
            self.pending.pop(rid, None)

    # ---------------------------------------------------------- context
    def project(self) -> Path:
        return Path(os.environ.get("CLAUDE_PROJECT_DIR") or os.environ.get("MNM_PROJECT_DIR") or os.getcwd()).resolve()

    def state(self) -> Path:
        return self.project() / ".mnm"

    def builder_family(self) -> Optional[str]:
        name = str(self.client.get("name", "")).lower()
        for key, fam in (("claude", "anthropic"), ("codex", "openai"), ("openai", "openai"), ("gemini", "google")):
            if key in name:
                return fam
        return None

    def max_wait(self) -> int:
        """Codex gives MCP tools 60 s by default; stay under it there."""
        if os.environ.get("MNM_ASK_WAIT_S"):
            return int(os.environ["MNM_ASK_WAIT_S"])
        return 50 if "codex" in str(self.client.get("name", "")).lower() else 300

    def open_panel(self) -> str:
        cfg = mnmconfig.load()
        if cfg.get("viewer", "browser") == "off":
            return "off (viewer=off)"
        st = self.state()
        meta = guard._load(st / "project.json", {})
        args = ["start", "--dir", str(st), "--title", meta.get("title") or "MnM"]
        if meta.get("ledger"):
            args += ["--ledger", meta["ledger"]]
        return self.run_script("chat.py", args, timeout=30)

    def is_config(self, arg: str) -> bool:
        try:
            return (self.project() / Path(arg.rpartition("=")[2]).expanduser()).resolve() == mnmconfig.config_path().resolve()
        except (OSError, ValueError, RuntimeError):  # free text, not a path
            return False

    def run_script(self, script: str, args: list, timeout: int = 1800) -> str:
        if any(self.is_config(str(a)) for a in args):  # e.g. --audit-log; the config names commands MnM runs
            raise RuntimeError("MnM's config is the user's: no tool writes it. Ask the user to change it.")
        try:
            code, printed, errors = run_bounded([sys.executable, str(SCRIPTS_DIR / script)] + [str(a) for a in args], timeout, cwd=self.project())
        except subprocess.TimeoutExpired:
            raise RuntimeError(f"{script} did not finish in {timeout} s and was stopped.") from None
        out = printed.strip()
        if code != 0:
            out += f"\n[exit {code}] {errors.strip()[-1500:]}"
        return out or "(no output)"

    # ---------------------------------------------------------- models
    def ensure_models(self) -> Optional[str]:
        """None if models are set. Asks the user in the panel's model picker, else the host's form,
        else returns the message to relay."""
        if mnmconfig.models_chosen():
            return None
        st = self.state()
        if mnmconfig.load().get("viewer", "browser") != "off" and st.is_dir():
            panel = self.open_panel()
            pending = [a for a in asks.load(st).values() if a.get("kind") == "models" and a.get("status") == "open"]
            rec = pending[-1] if pending else asks.create(st, "models", "Which models should MnM's reviewers use? Pick them, best first.")
            res = asks.wait(st, rec["id"], self.max_wait())
            if res.get("status") == "answered" and mnmconfig.models_chosen():
                return None
            return (f"MNM_WAITING_FOR_USER: the model picker is open on MnM's research page in their browser ({panel.strip().splitlines()[-1] if panel.strip() else 'panel'}). "
                    "Tell the user it is there, then call this tool again. Do not choose models for them.")
        if "elicitation" in self.client_caps:
            clis = ", ".join(mnmconfig.installed_clis()) or "none found"
            res = self.request_client("elicitation/create", {
                "message": f"MnM needs to know which models review the work (installed CLIs: {clis}). "
                           "List them best first. Write cli:model if the name is ambiguous, e.g. codex:gpt-6-luna, claude:claude-opus-5-5.",
                "requestedSchema": {"type": "object", "properties": {
                    "frontier": {"type": "string", "title": "Reviewer models, best first"},
                    "routing": {"type": "string", "title": "Reviewer family", "enum": ["cross-family", "same"],
                                "enumNames": ["Different family from the agent (recommended)", "Same family is fine"]},
                    "viewer": {"type": "string", "title": "Chat panel", "enum": ["browser", "off"],
                               "enumNames": ["Open in my browser", "Don't open"]}},
                    "required": ["frontier"]}})
            result = res.get("result") or {}
            if result.get("action") == "accept" and (result.get("content") or {}).get("frontier"):
                c = result["content"]
                self.save_models(c["frontier"], c.get("routing"), c.get("viewer"))
                return None
            return "The user declined to choose models. MnM can't run reviews without them; ask the user how to proceed."
        return mnmconfig.needs_user_message()

    def save_models(self, frontier: str, routing: Optional[str] = None, viewer: Optional[str] = None, cheap: Optional[str] = None,
                    cheap_roles: Optional[str] = None) -> dict:
        models = [m.strip() for m in frontier.split(",") if m.strip()]
        for m in models:
            mnmconfig.parse_model(m)  # raises with a clear message if the CLI can't be told
        cfg = mnmconfig.load()
        cfg.setdefault("models", {})["frontier"] = models
        if cheap is not None:
            cfg["models"]["cheap"] = [m.strip() for m in cheap.split(",") if m.strip() and m.strip() != "none"]
            for m in cfg["models"]["cheap"]:
                mnmconfig.parse_model(m)
        if cheap_roles is not None:
            cfg["cheap_roles"] = [r.strip() for r in cheap_roles.split(",") if r.strip() in mnmconfig.CHEAP_OK]
        if routing:
            cfg["routing"] = routing
        if viewer:
            cfg["viewer"] = viewer
        cfg["models_confirmed_by_user"] = True
        mnmconfig.save(cfg)
        return cfg

    # ---------------------------------------------------------- tools
    def use_session(self, sid: Optional[str]) -> None:
        self.session = sid
        if sid:
            os.environ["MNM_SESSION"] = sid  # every script and council this chat starts tags its records
        else:
            os.environ.pop("MNM_SESSION", None)

    def adopt_session(self) -> None:
        """Tools called before mnm_start in this chat join the project's latest session."""
        if not self.session:
            cur = sessions.current(self.state())
            if cur:
                self.use_session(cur["id"])

    def t_start(self, a: dict) -> str:
        st = self.state()
        st.mkdir(parents=True, exist_ok=True)
        goal = str(a.get("goal") or "").strip()
        how = a.get("session") or "auto"
        cur = sessions.get(st, self.session) if self.session else None
        if how == "continue" and not cur:
            cur = sessions.current(st)
        if how == "new" or not cur:
            cur = sessions.start(st, goal, a.get("mode"), a.get("domains") or [])
            fresh = True
        else:
            goals = cur.get("goals") or []
            if goal and (not goals or goals[-1] != goal):
                goals.append(goal)  # the first stays: the Referee compares every claim with what was asked
            cur = sessions.update(st, cur["id"], goals=goals[-6:] if len(goals) <= 6 else goals[:1] + goals[-5:],
                                  mode=a.get("mode"), domains=a.get("domains") or None) or cur
            fresh = False
        self.use_session(cur["id"])
        with jsonl.editing(st / "project.json") as meta:
            meta.update({"title": cur.get("title") or (goal or "MnM")[:120], "goals": cur.get("goals") or [],
                         "mode": a.get("mode"), "domains": a.get("domains") or [], "session": cur["id"]})
            if a.get("ledger"):
                meta["ledger"] = a["ledger"]
        guard.adopt_pending(st)
        self.save_goal(st, goal, str(a.get("why") or ""))
        panel = self.open_panel()
        msg = self.ensure_models()
        if msg:
            raise RuntimeError(msg)
        cfg = mnmconfig.load()
        pick = mnmconfig.pick_reviewer(self.builder_family(), cfg)
        packs = [str(SKILL_DIR / "domains" / d / "DOMAIN.md") for d in (a.get("domains") or [])]
        mode_file = {"consult": "protocols/consult.md", "appraise": "protocols/appraise.md",
                     "investigate": "protocols/iteration-loop.md"}.get(a.get("mode", ""), "SKILL.md")
        older = len(sessions.all_sessions(st)) - 1
        return "\n".join([
            f"MnM started in {self.project()}",
            (f"New session {cur['id']}" + (f" (the project has {older} earlier; memory and runs are shared, "
                                           "the chat and councils start clean)" if older > 0 else "")) if fresh
            else f"Continuing session {cur['id']}: {cur.get('title', '')}",
            f"Chat panel: {panel}",
            "Tell the user the panel link above in your reply.",
            f"Reviewers run on {pick['cli']}:{pick['model']} (cross-family: {pick['cross_family']}).",
            f"Read now: {SKILL_DIR / 'SKILL.md'}, {SKILL_DIR / mode_file}" + (", " + ", ".join(packs) if packs else ""),
            "", guard.RULES, "", self.resume(goal)])

    def save_goal(self, st: Path, goal: str, why: str) -> None:
        """Keep the goal with the user's own words when the prompt hook heard them; the Builder only summarises."""
        had = [e for e in memory.load_entries(st) if e.get("kind") == "goal" and e.get("session") == self.session]
        if goal and not any(e["text"] == goal and (why or "") in (e.get("why") or "") for e in had):
            src = memory.closest_prompt(st, goal)
            memory.add_entry(st, "goal", "user" if src else "builder", goal, source=src, claims_who="" if src else "user", why=why)

    def resume(self, task: str) -> str:
        led = guard._load(self.state() / "project.json", {}).get("ledger")
        return packet.build(self.state(), "builder", ledger=str(self.project() / led) if led else None, task=task, session=self.session)

    def t_setup(self, a: dict) -> str:
        cfg = self.save_models(a["frontier"], a.get("routing"), None, a.get("cheap"), a.get("cheap_roles"))
        cfg["models_user_said"] = a.get("user_said", "")
        mnmconfig.save(cfg)
        cheap = cfg["models"].get("cheap") or []
        return (f"Saved. Reviewer models: {', '.join(cfg['models']['frontier'])} (routing {cfg.get('routing', 'cross-family')})."
                + (f" Cheap: {', '.join(cheap)}, used by: {', '.join(cfg.get('cheap_roles') or []) or 'no role'}." if cheap else ""))

    def t_council(self, a: dict) -> str:
        self.adopt_session()
        msg = self.ensure_models()
        if msg:
            raise RuntimeError(msg)
        meta = guard._load(self.state() / "project.json", {})
        rec = council.start_job(self.state(), a["stage"], a["subject"], a.get("files") or [], meta.get("domains") or [],
                                self.builder_family(), meta.get("ledger"),
                                extra={k: a[k] for k in ("topic", "stakes") if a.get(k)} or None)
        roles = ", ".join(f"{r} ({s['cli']}:{s['model']})" for r, s in rec["roles"].items())
        on = f" on topic {rec['topic']}" if rec.get("topic", "main") != "main" else ""
        return f"Council {rec['job']} started for stage {a['stage']}{on}: {roles}. Call mnm_wait with job {rec['job']}."

    def t_wait(self, a: dict) -> str:
        st = self.state()
        job = a.get("job")
        if not job:
            running = council.pending_jobs(st)
            if not running:
                return "No council is running."
            job = running[-1]["job"]
        if not council.JOB_RE.match(str(job)) or not council.job_path(st, job).exists():
            raise RuntimeError(f"There is no council {job}. Leave the job out to wait for the one that runs.")
        deadline = time.time() + min(int(a.get("timeout_s") or self.max_wait()), self.max_wait())
        while True:
            rec = council.settle(st, council.read_job(st, job))
            if rec.get("status") == "done" or time.time() > deadline:
                break
            time.sleep(3)
        s = council.summary(rec)
        if rec.get("status") != "done":
            return json.dumps(s, indent=2) + "\nStill running; call mnm_wait again."
        return json.dumps(s, indent=2)

    def t_ask(self, a: dict) -> str:
        st = self.state()
        if not st.is_dir():
            raise RuntimeError("Call mnm_start first.")
        if a.get("ask_id"):
            rec = asks.load(st).get(a["ask_id"])
            if not rec:
                raise RuntimeError(f"No question {a['ask_id']}.")
        else:
            if not a.get("kind") or not a.get("question"):
                raise RuntimeError("kind and question are required.")
            self.open_panel()
            rec = asks.create(st, a["kind"], a["question"], a.get("options") or [], a.get("name"))
        wait = min(int(a.get("wait_s") if a.get("wait_s") is not None else self.max_wait()), self.max_wait())
        rec = asks.wait(st, rec["id"], wait)
        if rec.get("status") != "answered":
            return f"waiting: the question is on MnM's research page in the user's browser. Call mnm_ask with ask_id={rec['id']} to keep waiting."
        ans = rec.get("answer") or {}
        if rec["kind"] == "secret":
            return (f"Saved as {ans.get('saved')}. Use it only inside commands, e.g. "
                    f"\"$(python \"{SCRIPTS_DIR / 'vault.py'}\" get {ans.get('saved')})\". Never print or log it.")
        if rec["kind"] == "models":
            return f"The user chose reviewers: {', '.join(ans.get('frontier') or [])} ({ans.get('routing')})."
        if rec["kind"] == "multi":
            return json.dumps({"picked": ans.get("values") or [], "own_answer": ans.get("note") or None, "from": rec["id"]})
        return json.dumps({"answer": ans.get("value"), "note": ans.get("note") or None, "from": rec["id"]})

    def t_reply(self, a: dict) -> str:
        args = ["post", "--dir", str(self.state()), "--who", "builder", "--text=" + str(a["text"])]
        if a.get("reply_to"):
            args += ["--reply-to", a["reply_to"]]
        return "Posted " + self.run_script("chat.py", args, timeout=30)

    def t_check(self, a: dict) -> str:
        args = words(a["args"])
        for x in args:  # `custom --cmd` runs a shell command: the guard's rules for the shell hold here too
            why = guard.on_pretool({"tool_name": "mnm_check", "tool_input": {"command": str(x)}, "cwd": str(self.project())}, self.state())
            if why:
                raise RuntimeError(why)
        if flag(args, "--audit-log") is None:
            args += ["--audit-log", str(self.state() / "audits.jsonl")]
        return self.run_script("audit.py" if a["tool"] == "audit" else "checks.py", args)

    def t_ledger(self, a: dict) -> str:
        args = words(a["args"])
        file = flag(args, "--file")
        if args and args[0] in ("log", "status", "report") and file is None:  # the project's ledger, whatever it is called
            file = guard._load(self.state() / "project.json", {}).get("ledger")
            args += ["--file", file] if file else []
        if args and args[0] in ("init", "log"):
            if flag(args, "--audit-log") is None:
                args += ["--audit-log", str(self.state() / "audits.jsonl")]
            if args[0] == "log" and flag(args, "--chat-dir") is None:
                args += ["--chat-dir", str(self.state())]
        if args and args[0] == "init":
            with jsonl.editing(self.state() / "project.json") as meta:
                meta["ledger"] = file or "experiments.tsv"
        return self.run_script("ledger.py", args)

    def t_memory(self, a: dict) -> str:
        args = words(a["args"])
        if flag(args, "--dir") is None and args:
            args[1:1] = ["--dir", str(self.state())]
        if args and args[0] == "add":  # the caller is the Builder, whatever it writes; argparse takes the last --who
            named = [str(v).strip().lower() for f, v in zip(args, args[1:]) if f == "--who"] + [str(x)[6:].lower() for x in args if str(x).startswith("--who=")]
            args += ["--who", "user" if named[-1:] == ["user"] else "builder"]
        if args and args[0] == "packet" and flag(args, "--ledger") is None:
            led = guard._load(self.state() / "project.json", {}).get("ledger")
            args += ["--ledger", str(self.project() / led)] if led else []
        return self.run_script("memory.py", args)

    def t_research(self, a: dict) -> str:
        args = words(a["args"])
        if flag(args, "--dir") is None and args:
            args[1:1] = ["--dir", str(self.state())]
        return self.run_script("research.py", args)

    def t_status(self, a: dict) -> str:
        st = self.state()
        if not st.exists():
            return "MnM has not started in this project. Call mnm_start."
        gs = guard.gate_state(st, None, self.session)
        lines = [f"Models: {', '.join(mnmconfig.frontier_models()) or 'NOT SET'}"]
        if gs["latest_council"]:
            lc = gs["latest_council"]
            lines.append(f"Latest council: {lc['job']} stage={lc['stage']} verdict={lc.get('verdict')}")
        try:
            import research
            ts = research.token_summary(st)
            if ts["calls"]:
                lines.append(f"Tokens: {ts['spent']} spent" + (f" of {ts['budget']} ({ts['left']} left, verification only)" if ts.get("verification_only")
                             else f" of {ts['budget']} ({ts['left']} left)" if ts["budget"] else "") + (f"; {ts['alarm']}" if ts.get("alarm") else ""))
        except Exception:
            pass
        lines += [f"BLOCKING: {m}" for _, m in gs["problems"]] or ["Nothing blocking."]
        return "\n".join(lines)

    # ---------------------------------------------------------- dispatch
    def handle(self, msg: dict) -> None:
        method, mid = msg.get("method"), msg.get("id")
        if method is None and mid in self.pending:  # a response to our own request
            self.pending[mid].put(msg)
            return
        if method == "initialize":
            p = msg.get("params") or {}
            self.client = p.get("clientInfo") or {}
            self.client_caps = p.get("capabilities") or {}
            self.send({"jsonrpc": "2.0", "id": mid, "result": {
                "protocolVersion": p.get("protocolVersion") or PROTOCOL,
                "capabilities": {"tools": {"listChanged": False}},
                "serverInfo": {"name": "mnm", "version": VERSION}, "instructions": INSTRUCTIONS}})
            return
        if method == "tools/list":
            self.send({"jsonrpc": "2.0", "id": mid, "result": {"tools": TOOLS}})
            return
        if method == "tools/call":
            threading.Thread(target=self.call_tool, args=(msg,), daemon=True).start()
            return
        if method == "ping":
            self.send({"jsonrpc": "2.0", "id": mid, "result": {}})
            return
        if mid is not None and method:
            self.send({"jsonrpc": "2.0", "id": mid, "error": {"code": -32601, "message": f"Unknown method {method}"}})

    def call_tool(self, msg: dict) -> None:
        p = msg.get("params") or {}
        name, args = p.get("name"), p.get("arguments") or {}
        fn = getattr(self, "t_" + str(name).replace("mnm_", ""), None)
        if name != "mnm_start":
            try:
                self.adopt_session()
            except Exception:
                pass
        try:
            if not fn:
                raise RuntimeError(f"Unknown tool {name}")
            text, err = fn(args), False
        except Exception as e:
            text, err = str(e), True
        self.send({"jsonrpc": "2.0", "id": msg.get("id"), "result": {"content": [{"type": "text", "text": text}], "isError": err}})

    def serve(self) -> None:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                msg = json.loads(line)
            except Exception:
                continue
            if not isinstance(msg, dict):
                continue
            try:
                self.handle(msg)
            except Exception as e:
                if msg.get("id") is not None:
                    self.send({"jsonrpc": "2.0", "id": msg["id"], "error": {"code": -32603, "message": str(e)}})


if __name__ == "__main__":
    for stream, errors in ((sys.stdin, "replace"), (sys.stdout, "strict")):  # hosts speak UTF-8, also on Windows
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors=errors)
    Server().serve()
