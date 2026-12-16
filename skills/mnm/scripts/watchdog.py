#!/usr/bin/env python3
"""Watches a run that is still going (training, benchmark, sweep) and raises alarms, at 0 tokens.

ledger.py judges a result once it is logged; this looks at the run while it costs money. It only warns,
unless you give it a stop command. Guide: protocols/long-runs.md.

  watchdog.py watch --log train.log [--pid 4242] [--done "DONE"] [--metric loss] [--plateau 500 --plateau-on val_loss]
                    [--budget 40 --unit dollars --usage-cmd "<prints one number>"] [--stop-cmd "<ends the run>"] [--exit-on-alarm]
  watchdog.py stage --declare tiny,mid,full     a run begins: its stages (earlier approvals no longer count)
  watchdog.py stage --next full [--why "..."]   exit 0 only once the user approved this stage in the panel
  watchdog.py stage --finish                    the run is over, side jobs may use the machine again
  watchdog.py side --avoid full -- <command>    run a side job; end it when the main run enters that stage

Inside a training loop: `from watchdog import SpikeGuard, Plateau`.
Exit codes of watch: 0 finished, 3 stopped by the watchdog, 4 the run died or an alarm needs you.
Python 3.9+ stdlib only.
"""

import argparse
import json
import math
import os
import re
import signal
import statistics
import subprocess
import sys
import tempfile
import time
from collections import deque
from pathlib import Path
from typing import Callable, Iterator, List, NamedTuple, Optional, Tuple

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import asks  # noqa: E402
import jsonl  # noqa: E402
import sessions  # noqa: E402
from ledger import signed_gain  # noqa: E402

NO_WINDOW = {"creationflags": 0x08000000} if os.name == "nt" else {}  # no console flash on Windows
FINISHED, STOPPED, NEEDS_YOU = 0, 3, 4
# Only lines that mean the run itself is over. A traceback may have been handled; a real crash shows as a death or a hang.
FATAL = r"(?<!non-)\bFATAL\b|Fatal Python error|Segmentation fault|^panic:|^Killed$"


# ---------------------------------------------------------------- policy (pure, no I/O)

class Alarm(NamedTuple):
    kind: str
    text: str
    stop: bool = False  # reason enough to stop the run, if there is a stop command
    over: bool = False  # nothing left to watch


def decide(*, cap: Optional[float] = None, unit: str = "", spent: Optional[float] = None, next_spend: float = 0.0,
           blind: int = 0, max_blind: int = 3, fatal: Optional[str] = None, alive: Optional[bool] = None,
           done: bool = False, knows_done: bool = True, idle_s: float = 0.0, hang_s: float = 0.0) -> List[Alarm]:
    """What is wrong right now. An empty list means: carry on.

    spent: used so far, None when it could not be read (`blind` polls in a row). next_spend: expected until the next
    poll. alive: None when there is no process to look at. knows_done: the caller said what a finished log looks like.
    """
    out = []
    if fatal:
        out.append(Alarm("fatal", f"the log shows a fatal error: {fatal}", stop=True))
    if done:
        return out + [Alarm("done", "the run finished.", over=True)]
    if alive is False:
        if knows_done:
            return out + [Alarm("died", "the process is gone and the log has no line that says it finished.", stop=True, over=True)]
        return out + [Alarm("ended", "the process ended. Nothing said what a finished log looks like (--done), so check the result.", over=True)]
    if cap is not None:
        used = f"{spent or 0:.4g} of {cap:g} {unit}".rstrip()
        if spent is None:
            if blind >= max_blind:
                out.append(Alarm("blind", f"the budget could not be read {blind} times in a row, so nothing guards it.", stop=True))
        elif spent >= cap:
            out.append(Alarm("budget", f"the budget is used up: {used}.", stop=True))
        elif spent + next_spend >= cap:
            out.append(Alarm("budget_next", f"the budget would run out before the next look: {used}, about {next_spend:.4g} more by then.", stop=True))
    if hang_s and idle_s >= hang_s:
        out.append(Alarm("hang", f"the log has not moved for {idle_s / 60:.0f} minutes" + (" but the process is alive." if alive else ".")))
    return out


class SpikeGuard:
    """Catches a loss that blew up: NaN or infinite, or above `factor` x its recent median for `patience` readings in a row.

    `rollback` is your function that goes back to the last good checkpoint. The guard calls it and counts it, so neither
    can be forgotten: the first blow-up returns "rollback" (already done), the next one "fatal". Pass None if you can't
    roll back; then the first one is "fatal". Lower is better: for a score that should rise, pass it negated.
    """

    def __init__(self, rollback: Optional[Callable[[], object]], *, window: int = 1000, factor: float = 2.0,
                 patience: int = 200, min_history: int = 100):
        if rollback is not None and not callable(rollback):
            raise TypeError("rollback must be a function, or None when you can't roll back")
        self.rollback, self.factor, self.patience = rollback, factor, patience
        self.min_history = min(min_history, window)
        self.recent: deque = deque(maxlen=window)  # good readings only, so a long spike can't become the new normal
        self.bad = self.rollbacks = 0

    def check(self, loss: float) -> Optional[str]:
        if math.isfinite(loss):
            if len(self.recent) >= self.min_history and loss > self.limit():
                self.bad += 1
            else:
                self.bad = 0
                self.recent.append(loss)
            if self.bad < self.patience:
                return None
        self.bad = 0
        if self.rollback is None or self.rollbacks:
            return "fatal"
        self.rollbacks += 1
        self.rollback()
        return "rollback"

    def limit(self) -> float:
        mid = statistics.median(self.recent)
        return mid + (self.factor - 1) * abs(mid)  # factor x the median, and still above it when it is negative

    def state(self) -> dict:
        return {"recent": list(self.recent), "rollbacks": self.rollbacks}

    def load(self, state: dict) -> None:
        """Restore from a checkpoint. A rollback loads an older one, which must not erase that it happened."""
        self.recent = deque(state["recent"], maxlen=self.recent.maxlen)
        self.rollbacks = max(self.rollbacks, state["rollbacks"])
        self.bad = 0


class Plateau:
    """True once the best value improved by less than `min_rel` (1%) over the last `window` steps.

    Compares best with best, so one noisy reading decides nothing. The improvement is measured against the size of the
    old best, so negative values work; when that was exactly 0, any improvement counts as progress.
    """

    def __init__(self, window: int, goal: str = "min", min_rel: float = 0.01, start: int = 0):
        if goal not in ("min", "max"):
            raise ValueError("goal must be min or max")
        self.window, self.goal, self.min_rel, self.start = window, goal, min_rel, start
        self._reset()

    def _reset(self) -> None:
        self.recent: deque = deque()
        self.old = self.best = None

    def _better(self, a: Optional[float], b: float) -> float:
        return b if a is None or signed_gain(b, a, self.goal) > 0 else a

    def add(self, step: int, value: float) -> bool:
        if self.recent and step <= self.recent[-1][0]:
            self._reset()  # the run went back to a checkpoint: what came after it no longer counts
        if not math.isfinite(value):
            return False
        self.recent.append((step, value))
        self.best = self._better(self.best, value)
        while self.recent[0][0] <= step - self.window:
            self.old = self._better(self.old, self.recent.popleft()[1])
        if self.old is None or step < self.start:
            return False
        gain = signed_gain(self.best, self.old, self.goal)
        return gain < self.min_rel * abs(self.old) if self.old else gain <= 0


# ---------------------------------------------------------------- looking at the run

def process_alive(pid: int) -> bool:
    if os.name == "nt":  # os.kill(pid, 0) would end the process on Windows
        import ctypes
        from ctypes import wintypes
        k = ctypes.WinDLL("kernel32", use_last_error=True)
        k.OpenProcess.restype = wintypes.HANDLE
        k.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        k.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
        k.CloseHandle.argtypes = (wintypes.HANDLE,)
        h = k.OpenProcess(0x00100000, False, pid)  # SYNCHRONIZE
        if not h:
            return ctypes.get_last_error() == 5  # access denied: it exists, it just isn't ours
        try:
            return k.WaitForSingleObject(h, 0) == 258  # WAIT_TIMEOUT: still running
        finally:
            k.CloseHandle(h)
    try:
        os.kill(pid, 0)
    except PermissionError:
        return True
    except OSError:
        return False
    try:  # a finished child nobody collected still has a pid
        return Path(f"/proc/{pid}/stat").read_text().rpartition(")")[2].split()[0] != "Z"
    except (OSError, IndexError):
        return True


def kill_tree(proc: subprocess.Popen) -> None:
    """End a command and everything it started."""
    if proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                           stderr=subprocess.DEVNULL, timeout=15, **NO_WINDOW)
        else:
            os.killpg(proc.pid, signal.SIGKILL)
        proc.wait(timeout=5)
    except (OSError, subprocess.SubprocessError):
        proc.kill()


OWN_GROUP = {} if os.name == "nt" else {"start_new_session": True}  # so kill_tree reaches the children


def run_command(cmd: str, timeout: float, keep_errors: bool = False) -> Tuple[Optional[int], str]:
    """(exit code, output), or (None, why) when it did not finish. Never raises, and never waits much longer than
    `timeout`: output goes to a file, because a pipe held open by a grandchild would block for ever."""
    try:
        with tempfile.TemporaryFile() as f:
            proc = subprocess.Popen(cmd, shell=True, stdin=subprocess.DEVNULL, stdout=f,
                                    stderr=subprocess.STDOUT if keep_errors else subprocess.DEVNULL, **NO_WINDOW, **OWN_GROUP)
            try:
                code = proc.wait(timeout=timeout)
            except subprocess.TimeoutExpired:
                kill_tree(proc)
                return None, f"no answer after {timeout:g}s"
            f.seek(0)
            return code, f.read().decode("utf-8", "replace").strip()
    except Exception as e:
        return None, str(e)


def run_bounded(cmd, timeout: float, given: Optional[str] = None, cwd=None, env: Optional[dict] = None) -> Tuple[int, str, str]:
    """Run a command (a list, or one line for the shell): (exit code, output, errors). Raises TimeoutExpired once `timeout` is
    over and ends everything it started. subprocess.run would go on waiting for ever on Windows, because a program behind
    a .cmd file outlives it and keeps the pipes open. So input and output are files here."""
    with tempfile.TemporaryFile() as stdin, tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        stdin.write((given or "").encode("utf-8", "replace"))
        stdin.seek(0)
        proc = subprocess.Popen(cmd, shell=isinstance(cmd, str), stdin=stdin, stdout=out, stderr=err,
                                cwd=str(cwd) if cwd else None, env=env, **NO_WINDOW, **OWN_GROUP)
        try:
            code = proc.wait(timeout=timeout)
        except BaseException:
            kill_tree(proc)
            raise
        texts = []
        for f in (out, err):
            f.seek(0)
            texts.append(f.read().decode("utf-8", "replace").replace("\r\n", "\n"))
        return code, texts[0], texts[1]


class LogTail:
    """The new lines of a log that is still being written. A missing or rewritten file is fine."""

    def __init__(self, path: Path):
        self.path, self.pos, self.rest, self.moved = path, 0, b"", False

    def lines(self, last: bool = False) -> Iterator[str]:
        """last: the writer is gone, so a line without a line end is complete too."""
        self.moved = False
        try:
            with open(self.path, "rb") as f:  # the size from stat() can lag on Windows while the file is open
                if f.seek(0, 2) < self.pos:
                    self.pos, self.rest = 0, b""
                f.seek(self.pos)
                while True:
                    chunk = f.read(1 << 20)
                    if not chunk:
                        break
                    self.moved, self.pos = True, self.pos + len(chunk)
                    # PowerShell's `>` writes UTF-16; progress bars end their lines with \r
                    *whole, self.rest = re.split(rb"[\r\n]+", self.rest + chunk.replace(b"\0", b""))
                    for ln in whole:
                        yield ln.decode("utf-8", "replace")
        except OSError:
            pass
        if self.rest and (last or not self.moved):
            ln, self.rest = self.rest, b""
            yield ln.decode("utf-8", "replace")


NUMBER = r"[-+]?(?:nan|inf(?:inity)?|(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)"


def metric_reader(spec: str) -> Callable[[str], Optional[float]]:
    """spec: a key ("loss": read from JSON lines, `loss=0.3` or `loss: 0.3`), or a regex whose first group is the number."""
    is_regex = "(" in spec
    pat = re.compile(spec) if is_regex else re.compile(
        rf"(?<![\w./-])[\"']?{re.escape(spec)}[\"']?\s*[=:]\s*({NUMBER})(?!\w)", re.I)
    if not pat.groups:
        raise ValueError("a --metric regex needs a group around the number, e.g. 'loss ([0-9.]+)'")

    def read(line: str) -> Optional[float]:
        if not is_regex and line.lstrip().startswith("{"):
            try:
                return float(json.loads(line)[spec])
            except (ValueError, KeyError, TypeError):
                pass
        m = pat.search(line)
        try:
            return float(m.group(1)) if m else None
        except (ValueError, TypeError):
            return None
    return read


class Budget:
    """How much of the cap is used. Without a command to read it, the budget is hours since the watch began.

    `saved` is the watch's memory on disk, so restarting the watchdog does not start the budget again.
    """

    def __init__(self, cap: Optional[float], read: Optional[Callable[[], Optional[float]]], left: bool, saved: dict,
                 clock: Callable[[], float]):
        self.cap, self.read, self.left, self.saved, self.clock = cap, read, left, saved, clock
        self.blind, self.first, self.prev, self.rate = 0, None, None, 0.0
        saved.setdefault("started", clock())

    def poll(self) -> Optional[float]:
        if self.cap is None:
            return None
        now = self.clock()
        if self.read is None:
            return (now - self.saved["started"]) / 3600
        value = self.read()
        if value is None or not math.isfinite(value):
            self.blind += 1
            return None
        self.blind = 0
        spent = self._from_balance(value) if self.left else value
        self._learn_rate(now, spent)
        return spent

    def _from_balance(self, value: float) -> float:
        """Add up what went down. A top-up in between neither counts as spending nor hides any."""
        self.saved["spent"] = self.saved.get("spent", 0.0) + max(0.0, self.saved.get("left", value) - value)
        self.saved["left"] = value
        return self.saved["spent"]

    def _learn_rate(self, now: float, spent: float) -> None:
        """Billing often updates in jumps, so use the faster of the last step and the average."""
        self.first = self.first or (now, spent)
        rates = [(spent - s) / (now - t) for t, s in (self.first, self.prev or self.first) if now > t]
        self.rate = max([0.0] + rates)
        self.prev = (now, spent)

    def next_spend(self, seconds: float) -> float:
        return (1 / 3600 if self.read is None else self.rate) * seconds


# ---------------------------------------------------------------- watch

def quote_line(line: str) -> str:
    """A log line inside an alarm: short, and plain text wherever it is shown."""
    return "`" + " ".join(line.replace("`", "'").split())[:200] + "`"


class Watch:
    """One run under watch. `poll()` looks once; `loop()` looks until the run is over."""

    ONCE = {"fatal", "spike", "plateau", "no_metric"}  # these don't clear; the others are raised again if they come back

    def __init__(self, a: argparse.Namespace, *, clock: Callable[[], float] = time.time, sleep: Callable[[float], None] = time.sleep,
                 alive: Callable[[int], bool] = process_alive, command: Callable[..., Tuple[Optional[int], str]] = run_command):
        self.a, self.clock, self.sleep, self.alive, self.command = a, clock, sleep, alive, command
        self.dir = Path(a.dir).resolve()
        self.memory = self.dir / f"watch-{re.sub(r'[^A-Za-z0-9_.-]', '_', a.run)}.json"
        self.saved = self.remember()
        self.on = set(self.saved.get("told", []))  # alarms the user already knows about
        self.tail = LogTail(Path(a.log))
        self.fatal = re.compile(a.fatal)
        self.read_metric = metric_reader(a.metric) if a.metric else None
        self.read_plateau = metric_reader(a.plateau_on or a.metric) if a.plateau else None
        # From outside nobody can roll the run back, so a spike is final here. A training loop uses SpikeGuard itself.
        self.spike = SpikeGuard(None, patience=a.spike_patience, min_history=min(100, a.spike_patience))
        self.plateau = Plateau(a.plateau, a.goal) if a.plateau else None
        self.budget = Budget(a.budget, self.read_usage if a.usage_cmd else None, a.usage_is == "left", self.saved, clock)
        self.moved_at = clock()
        self.found: dict = {}  # alarms from the metric
        self.unsent: List[dict] = []
        self.n_lines = self.n_values = self.n_plateau = self.stop_tries = 0
        self.stopping: Optional[Alarm] = None
        self.stop_ok = False

    # ---- what a restarted watchdog still knows: the budget's count and the alarms already raised
    def remember(self) -> dict:
        log = str(Path(self.a.log).resolve())
        try:
            old = json.loads(self.memory.read_text(encoding="utf-8"))
            same = not self.a.fresh and old["log"] == log and Path(log).stat().st_size >= old["seen"]  # shorter: a new run's log
        except (OSError, ValueError, KeyError, TypeError):
            same = False
        saved = old if same else {"log": log, "seen": 0}
        if saved.get("pid") != self.a.pid:
            saved.update(pid=self.a.pid, told=[])  # the run was started again: same budget, new alarms
        return saved

    def save(self) -> None:
        self.saved.update(seen=self.tail.pos, told=sorted(self.on))
        try:
            self.dir.mkdir(parents=True, exist_ok=True)
            self.memory.write_text(json.dumps(self.saved), encoding="utf-8")
        except OSError:
            pass

    # ---- telling people
    def say(self, text: str) -> None:
        text = f"Run `{self.a.run}`: {text}"
        self.unsent.append({"id": f"k_{time.time_ns() // 1000}_{os.getpid()}_{len(self.unsent)}", "who": "watchdog", "text": text,
                            "time": time.strftime("%H:%M"), "provenance": "deterministic_watchdog"})
        try:
            print(text, flush=True)
        except (OSError, ValueError):
            pass
        self.deliver()

    def deliver(self) -> None:
        """Post to the chat panel. What can't be written now is tried again at the next look."""
        try:
            if self.unsent:
                self.dir.mkdir(parents=True, exist_ok=True)
                jsonl.append(self.dir / "messages.jsonl", self.unsent)
                self.unsent = []
        except Exception:
            pass

    # ---- one look
    def read_usage(self) -> Optional[float]:
        code, text = self.command(self.a.usage_cmd, 60)
        try:
            return float(text.splitlines()[-1].strip().lstrip("$").replace(",", "")) if code == 0 else None
        except (IndexError, ValueError):
            return None

    def read_log(self, last: bool) -> Tuple[Optional[str], bool]:
        """(a fatal line, did it say it finished). Feeds the metric checks on the way."""
        fatal, done = None, False
        for line in self.tail.lines(last):
            self.n_lines += 1
            if not fatal and self.fatal.search(line):
                fatal = quote_line(line)
            done = done or bool(self.a.done and self.a.done in line)
            self.read_numbers(line)
        if self.tail.moved:
            self.moved_at = self.clock()
        if self.read_metric and not self.n_values and self.n_lines >= 200:
            self.found["no_metric"] = Alarm("no_metric", f"no value for `{self.a.metric}` in {self.n_lines} log lines, so spikes go unseen. Check --metric.")
        return fatal, done

    def read_numbers(self, line: str) -> None:
        value = self.read_metric(line) if self.read_metric else None
        if value is not None:
            self.n_values += 1
            if self.spike.check(value if self.a.goal == "min" else -value) and "spike" not in self.found:
                what = f"far off its recent median for {self.a.spike_patience} readings" if math.isfinite(value) else "not a finite number any more"
                self.found["spike"] = Alarm("spike", f"`{self.a.metric}` is {what}: {quote_line(line)}", stop=True)
        value = self.read_plateau(line) if self.read_plateau else None
        if value is not None:
            self.n_plateau += 1
            if self.plateau.add(self.n_plateau, value) and "plateau" not in self.found:
                self.found["plateau"] = Alarm("plateau", f"`{self.a.plateau_on or self.a.metric}` improved by less than 1% over the last {self.a.plateau} readings.")

    def poll(self) -> Optional[int]:
        """Look once. An exit code when there is nothing left to watch."""
        self.deliver()
        if self.stopping:
            return self.try_stop()
        alive = self.alive(self.a.pid) if self.a.pid else None  # before the log: a run writes its last line, then exits
        fatal, done = self.read_log(last=alive is False)
        spent = self.budget.poll()
        alarms = decide(cap=self.a.budget, unit=self.a.unit, spent=spent, next_spend=self.budget.next_spend(self.a.every),
                        blind=self.budget.blind, fatal=fatal, alive=alive, done=done, knows_done=bool(self.a.done),
                        idle_s=self.clock() - self.moved_at, hang_s=self.a.hang_min * 60) + list(self.found.values())
        new = [x for x in alarms if x.kind not in self.on]
        for x in new:
            self.say(x.text)
        self.on = (self.on & self.ONCE) | {x.kind for x in alarms}
        self.save()

        reasons = [x for x in alarms if x.stop or x.kind in self.a.stop_on]
        if self.a.stop_cmd and reasons:
            self.stopping = reasons[0]
            return self.try_stop()
        if any(x.over for x in alarms):
            return FINISHED if all(x.kind in ("done", "ended", "plateau", "no_metric") for x in alarms) else NEEDS_YOU
        return NEEDS_YOU if new and self.a.exit_on_alarm else None

    def gone(self) -> bool:
        return not (self.a.pid and self.alive(self.a.pid))

    def try_stop(self) -> Optional[int]:
        """Run the stop command until it worked and the process is gone. A stop that failed quietly is the worst case."""
        if not (self.stop_ok and self.gone()):
            self.stop_tries += 1
            code, text = self.command(self.a.stop_cmd, 120, keep_errors=True)
            self.stop_ok = code == 0
            if not self.stop_ok and self.stop_tries == 1:
                self.say(f"THE STOP COMMAND FAILED (exit {code}): {quote_line(text or 'no output')} It is tried again at every look.")
            elif self.stop_ok and self.stop_tries == 2 and not self.gone():
                self.say("the stop command ran and the process is still alive. It is tried again at every look.")
        if self.stop_ok and self.gone():
            self.say(f"the stop command ran, because {self.stopping.text}")
            return FINISHED if self.stopping.kind in ("done", "ended") else STOPPED
        if self.a.pid and self.gone() and self.stop_tries >= 3:
            self.say("the process is gone but the stop command keeps failing. If it frees a rented machine, do that by hand.")
            return NEEDS_YOU
        return None

    def loop(self) -> int:
        broken = False
        while True:
            try:
                code = self.poll()
                if code is not None:
                    return code
            except Exception as e:  # whatever breaks, the run stays watched
                if not broken:
                    self.say(f"the watchdog hit a problem and keeps going: {type(e).__name__}: {e}")
                broken = True
            self.sleep(self.a.every)


# ---------------------------------------------------------------- stages

def stage_log(state: Path, run: str) -> List[dict]:
    """This run's records since its stages were last declared."""
    recs = [r for r in jsonl.read(state / "stages.jsonl") if r.get("run") == run]
    starts = [i for i, r in enumerate(recs) if "declared" in r]
    return recs[starts[-1]:] if starts else recs


def note_stage(state: Path, run: str, **what) -> None:
    state.mkdir(parents=True, exist_ok=True)
    jsonl.append(state / "stages.jsonl", [{"run": run, "at": time.time(), **what}])


def current_stage(state: Path, run: str) -> Optional[str]:
    return next((r["stage"] for r in reversed(stage_log(state, run)) if "stage" in r), None)


def stage_question(run: str, stage: str) -> str:
    return f"Start stage `{stage}` of run `{run}`?"


def find_approval(state: Path, run: str, stage: str) -> Optional[dict]:
    """The newest question about this stage. Its words are checked too: a yes to another question is no approval."""
    log = stage_log(state, run)
    since = log[0]["at"] if log and "declared" in log[0] else 0
    asked = [a for a in asks.load(state).values()
             if a.get("name") == f"stage:{run}/{stage}" and a.get("kind") == "confirm" and a.get("options") == ["Yes", "No"]
             and str(a.get("question", "")).startswith(stage_question(run, stage)) and a.get("created", 0) >= since]
    return max(asked, key=lambda a: a["created"]) if asked else None


def cmd_stage(a: argparse.Namespace) -> int:
    state = Path(a.dir).resolve()
    if a.declare:
        names = [s.strip() for s in a.declare.split(",") if s.strip()]
        note_stage(state, a.run, declared=names)
        print(f"Run {a.run}: {', '.join(names)}. Each needs the user's yes: watchdog.py stage --next <name>")
        return 0
    if a.finish:
        note_stage(state, a.run, stage=None)
        print(f"Run {a.run} is marked as finished.")
        return 0
    log = stage_log(state, a.run)
    names = log[0].get("declared") if log else None
    if names and a.next not in names:
        print(f"ERROR: run {a.run} has no stage '{a.next}'. Declared: {', '.join(names)}", file=sys.stderr)
        return 2
    rec = find_approval(state, a.run, a.next)
    refused = rec and rec["status"] == "answered" and rec["answer"]["value"] != "Yes"
    if not rec or (refused and a.again):
        rec = asks.create(state, "confirm", stage_question(a.run, a.next) + (f" {a.why.strip()}" if a.why else ""),
                          name=f"stage:{a.run}/{a.next}")
    if rec["status"] == "open" and a.wait:
        rec = asks.wait(state, rec["id"], a.wait)
    if rec.get("status") != "answered":
        print(f"WAITING: the user has to approve stage '{a.next}' on MnM's research page in the browser. Run this again after they answer.")
        return 3
    note = f" They added: {rec['answer']['note']}" if rec["answer"].get("note") else ""
    if rec["answer"]["value"] != "Yes":
        print(f"NOT APPROVED: the user said {rec['answer']['value']} to stage '{a.next}'.{note} "
              "If something changed, ask again with --again --why \"...\"")
        return 4
    note_stage(state, a.run, stage=a.next, ask=rec["id"])
    print(f"APPROVED: stage={a.next}.{note}")
    return 0


def run_side(cmd: List[str], avoid: List[str], stages: Callable[[], set], every: float) -> int:
    """Run `cmd`, and end it (exit 3) when the main run is in a stage it must not share."""
    def clash() -> Optional[str]:
        now = stages()
        return next((s for s in avoid if s in now), None)

    hit = clash()
    if hit:
        print(f"Not started: the main run is in stage '{hit}'. If that run is over: watchdog.py stage --finish", flush=True)
        return STOPPED
    # 1 and 2 by name: with its console hidden, a Windows child gets our output only when told
    proc = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=1, stderr=2, **NO_WINDOW, **OWN_GROUP)
    try:
        while True:
            try:
                return proc.wait(timeout=every)
            except subprocess.TimeoutExpired:
                hit = clash()
                if hit:
                    print(f"The main run entered stage '{hit}': ending this side job to free the machine.", flush=True)
                    return STOPPED
    finally:
        kill_tree(proc)


def cmd_side(a: argparse.Namespace) -> int:
    cmd = a.command[1:] if a.command[:1] == ["--"] else a.command
    if not cmd:
        print("ERROR: give the side job after --", file=sys.stderr)
        return 2
    state, tail, in_log = Path(a.dir).resolve(), LogTail(Path(a.log)) if a.log else None, [None]

    def stages() -> set:
        for line in tail.lines() if tail else ():
            m = re.search(r"\bstage\s*[=:]\s*([\w-]+)", line)
            in_log[0] = m.group(1) if m else in_log[0]
        return {current_stage(state, a.run), in_log[0]}
    return run_side(cmd, [s.strip() for s in a.avoid.split(",") if s.strip()], stages, a.every)


# ---------------------------------------------------------------- main

def _positive(text: str) -> float:
    value = float(text)
    if not (math.isfinite(value) and value > 0):
        raise argparse.ArgumentTypeError("must be a number above 0")
    return value


def _count(text: str) -> int:
    if int(text) < 1:
        raise argparse.ArgumentTypeError("must be 1 or more")
    return int(text)


def _stop_on(text: str) -> List[str]:
    names = [w.strip() for w in text.split(",") if w.strip()]
    if set(names) - {"hang", "plateau", "done"}:
        raise argparse.ArgumentTypeError("choose from hang, plateau, done")
    return names + (["ended"] if "done" in names else [])


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Watch a run that is still going, at 0 tokens")
    sub = p.add_subparsers(dest="cmd", required=True)

    w = sub.add_parser("watch", help="Raise alarms in the chat panel while a run is going")
    w.add_argument("--log", required=True, help="The run's log file")
    w.add_argument("--pid", type=_count, default=None, help="The run's process on this machine")
    w.add_argument("--done", default=None, help="Text the log shows only when the run finished")
    w.add_argument("--fatal", default=FATAL, help="Regex for a line that means the run is lost")
    w.add_argument("--hang-min", type=float, default=15, help="Alarm when the log stands still this many minutes (0: never)")
    w.add_argument("--metric", default=None, help="The loss to guard: a key, or a regex with a group around the number")
    w.add_argument("--goal", choices=["min", "max"], default="min")
    w.add_argument("--spike-patience", type=_count, default=200, help="Bad readings in a row before a spike counts")
    w.add_argument("--plateau", type=_count, default=None, help="Alarm when the best value gained < 1%% over this many readings")
    w.add_argument("--plateau-on", default=None, help="Metric for --plateau, e.g. val_loss (default: --metric)")
    w.add_argument("--budget", type=_positive, default=None, help="The cap, in hours unless --usage-cmd measures something else")
    w.add_argument("--unit", default=None, help="Name of the budget's unit, for the messages")
    w.add_argument("--usage-cmd", default=None, help="Command whose last line is one number")
    w.add_argument("--usage-is", choices=["used", "left"], default="used", help="What that number means")
    w.add_argument("--fresh", action="store_true", help="Forget this run's budget count and earlier alarms")
    w.add_argument("--stop-cmd", default=None, help="Command that ends the run. Without it the watchdog only warns")
    w.add_argument("--stop-on", type=_stop_on, default=[], help="Also run the stop command on: hang, plateau, done")
    w.add_argument("--exit-on-alarm", action="store_true", help="End at the first alarm, so an agent waiting on this command wakes up")
    w.add_argument("--every", type=_positive, default=60, help="Seconds between looks")

    s = sub.add_parser("stage", help="Ask the user before the next stage")
    what = s.add_mutually_exclusive_group(required=True)
    what.add_argument("--declare", default=None, help="Comma-separated stages; begins a new run")
    what.add_argument("--next", default=None, help="The stage to start")
    what.add_argument("--finish", action="store_true", help="The run is over")
    s.add_argument("--why", default="", help="Cost and reason, shown to the user")
    s.add_argument("--wait", type=float, default=0, help="Seconds to wait for the answer")
    s.add_argument("--again", action="store_true", help="Ask again after a no")

    d = sub.add_parser("side", help="Run a side job that gives way to the main run")
    d.add_argument("--avoid", required=True, help="Comma-separated stages of the main run it must not share")
    d.add_argument("--log", default=None, help="The main run's log, if it prints stage=<name>")
    d.add_argument("--every", type=_positive, default=5)
    d.add_argument("command", nargs=argparse.REMAINDER, help="-- and the side job")

    for x in (w, s, d):
        x.add_argument("--run", default="main", help="Name of the main run")
        x.add_argument("--dir", default=".mnm")
    return p


def parse(argv: Optional[List[str]] = None) -> argparse.Namespace:
    p = build_parser()
    a = p.parse_args(argv)
    if a.cmd == "watch":
        if a.plateau and not (a.plateau_on or a.metric):
            p.error("--plateau needs --metric or --plateau-on")
        if a.usage_cmd and not a.budget:
            p.error("--usage-cmd needs --budget")
        if a.unit is None:
            a.unit = "" if a.usage_cmd else "hours"
        try:
            re.compile(a.fatal)
            for spec in filter(None, (a.metric, a.plateau_on)):
                metric_reader(spec)
        except (re.error, ValueError) as e:
            p.error(str(e))
    return a


def main() -> int:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")
    a = parse()
    if not sessions.tag():  # started from a plain shell: show up in the chat the user is looking at
        cur = sessions.current(Path(a.dir).resolve())
        if cur:
            os.environ["MNM_SESSION"] = cur["id"]
    if a.cmd == "stage":
        return cmd_stage(a)
    if a.cmd == "side":
        return cmd_side(a)
    try:
        return Watch(a).loop()
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
