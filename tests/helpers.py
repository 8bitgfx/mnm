"""What the test files share: paths, running scripts, a throwaway project, the live panel, an MCP client.

Importing this also keeps tests away from the user's browser and real ~/.mnm, and puts
skills/mnm/scripts on sys.path, so import it before any MnM module.
"""
import contextlib
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path

os.environ["MNM_NO_BROWSER"] = "1"  # tests must never open the user's browser
# ...or touch the user's real ~/.mnm (config, vault). Tests that need a config set their own.
os.environ["MNM_CONFIG"] = os.path.join(tempfile.mkdtemp(prefix="mnm_test_home_"), "config.json")

REPO_ROOT = Path(__file__).resolve().parent.parent
SKILL_DIR = REPO_ROOT / "skills" / "mnm"
SCRIPTS_DIR = SKILL_DIR / "scripts"
ASKS = SCRIPTS_DIR / "asks.py"
AUDIT = SCRIPTS_DIR / "audit.py"
CHAT = SCRIPTS_DIR / "chat.py"
CHECKS = SCRIPTS_DIR / "checks.py"
COUNCIL = SCRIPTS_DIR / "council.py"
GUARD = SCRIPTS_DIR / "guard.py"
LEDGER = SCRIPTS_DIR / "ledger.py"
MCP = SCRIPTS_DIR / "mcp_server.py"
MEMORY = SCRIPTS_DIR / "memory.py"
SERVER = SCRIPTS_DIR / "chat_server.py"
WATCHDOG = SCRIPTS_DIR / "watchdog.py"
FAKE_MODEL = Path(__file__).resolve().parent / "fake_model.py"

sys.path.insert(0, str(SCRIPTS_DIR))


def run_py(script: Path, *args: str, check: bool = True):
    """Run a script in this process's environment."""
    return subprocess.run([sys.executable, str(script), *args], capture_output=True, text=True, check=check)


def run_json(script: Path, *args: str):
    """Run a script that must succeed, and parse what it prints."""
    return json.loads(run_py(script, *args).stdout)


def read_jsonl(path: Path) -> list:
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


@contextlib.contextmanager
def live_panel(state_dir: Path, port: int, env=None):
    """The real panel server. Yields its server.json (url, token, pid, ...)."""
    proc = subprocess.Popen([sys.executable, str(SERVER), "--dir", str(state_dir), "--port", str(port)], env=env,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        server_file = state_dir / "server.json"
        deadline = time.time() + 15
        while time.time() < deadline and not server_file.exists():
            time.sleep(0.1)
        if not server_file.exists():
            raise AssertionError("server.json was not created")
        yield json.loads(server_file.read_text(encoding="utf-8"))
    finally:
        proc.kill()
        proc.wait()


def panel_request(info: dict, path: str, body: dict, token: bool = True):
    """A POST to the panel, with its session token unless token=False."""
    headers = {"Content-Type": "application/json", **({"X-MnM-Token": info["token"]} if token else {})}
    return urllib.request.Request(info["url"] + path, method="POST", data=json.dumps(body).encode(), headers=headers)


def panel_get(info: dict, path: str):
    with urllib.request.urlopen(info["url"] + path, timeout=5) as resp:
        return json.loads(resp.read())


class McpClient:
    """Talks to a real mcp_server.py over stdin and stdout, as a host does."""

    def __init__(self, project: Path, env: dict):
        self.proc = subprocess.Popen([sys.executable, str(MCP)], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                     stderr=subprocess.PIPE, text=True, cwd=str(project), env=env)
        self.last_id = 0

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.proc.kill()
        for stream in (self.proc.stdin, self.proc.stdout, self.proc.stderr):
            stream.close()
        self.proc.wait()

    def send(self, msg: dict) -> None:
        self.proc.stdin.write(json.dumps({"jsonrpc": "2.0", **msg}) + "\n")
        self.proc.stdin.flush()

    def recv(self) -> dict:
        return json.loads(self.proc.stdout.readline())

    def request(self, method: str, **params) -> dict:
        """Send a request and return the next message: the reply, or a question the server asks first."""
        self.last_id += 1
        self.send({"id": self.last_id, "method": method, "params": params})
        return self.recv()

    def initialize(self, **capabilities) -> dict:
        return self.request("initialize", protocolVersion="2025-06-18", clientInfo={"name": "claude-code"},
                            capabilities=capabilities)

    def call(self, tool: str, **arguments):
        """Call a tool. Returns (is it an error, its text)."""
        result = self.request("tools/call", name=tool, arguments=arguments)["result"]
        return result["isError"], result["content"][0]["text"]


class ProjectTestCase(unittest.TestCase):
    """A throwaway project (self.proj) that uses MnM, with its own config and a fake reviewer model."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)  # detached council workers may still be exiting
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.cfg = self.root / "config.json"
        self.env = dict(os.environ, MNM_CONFIG=str(self.cfg), MNM_COUNCIL_FAKE=str(FAKE_MODEL))
        self.env.pop("MNM_REVIEWER", None)
        self.proj = self.root / "proj"
        self.state = self.proj / ".mnm"
        self.state.mkdir(parents=True)
        (self.state / "project.json").write_text("{}", encoding="utf-8")  # what mnm_start leaves
        (self.proj / "bench.py").write_text("import time\nt = time.time()\n", encoding="utf-8")

    def set_models(self, models):
        self.cfg.write_text(json.dumps({"models": {"frontier": models}, "routing": "cross-family", "viewer": "off"}), encoding="utf-8")

    def py(self, script, *args, stdin=None, env=None, check=True):
        """Run a script inside the project."""
        r = subprocess.run([sys.executable, str(script), *args], input=stdin, capture_output=True, text=True,
                           cwd=str(self.proj), env=env or self.env, timeout=120)
        if check and r.returncode not in (0,):
            raise AssertionError(f"{script.name} {args} failed: {r.stdout}\n{r.stderr}")
        return r

    def start_council(self, stage, subject, *args, **kw):
        """council.py start. Returns the finished process; the council itself may still be running."""
        return self.py(COUNCIL, "start", "--dir", ".mnm", "--stage", stage, "--subject", subject, *args, **kw)

    def run_council(self, stage, subject, *args, env=None):
        """Start a council, wait for it and return its result."""
        return json.loads(self.start_council(stage, subject, *args, "--wait", env=env).stdout)

    def mem(self, command, *args, **kw):
        """memory.py <command>: what it printed as JSON, or the process if it failed or printed text."""
        r = self.py(MEMORY, command, "--dir", ".mnm", *args, **kw)
        return json.loads(r.stdout) if r.returncode == 0 and r.stdout.startswith("{") else r

    def memory_by_id(self):
        import memory
        return {e["id"]: e for e in memory.load_entries(self.state)}

    def packet(self, role, *args):
        return self.py(MEMORY, "packet", "--dir", ".mnm", "--role", role, *args).stdout

    def guard(self, event, host="claude", sid="s1", **payload):
        """Fire a guard hook as the host would and return what it prints."""
        return self.py(GUARD, event, "--host", host, stdin=json.dumps(dict(payload, cwd=str(self.proj), session_id=sid))).stdout

    def hook(self, event, **kw):
        """Same, but returns the hook's specific output."""
        out = self.guard(event, **kw)
        return json.loads(out)["hookSpecificOutput"] if out.strip() else {}
