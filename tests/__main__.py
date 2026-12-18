"""Runs the skill's tests side by side: `python -m tests`, or `python -m tests test_council` for one file.

Each test class gets its own process, so they can't get in each other's way. Those that fight over
the chat panel's port run alone, at the end. One after the other works too: python -m unittest discover -s tests
"""
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
ALONE = {"test_chat"}


def parts(only):
    for f in sorted(HERE.glob("test_*.py")):
        if only and f.stem not in only:
            continue
        classes = re.findall(r"^class (Test\w+)", f.read_text(encoding="utf-8"), re.M)
        yield from ((f.stem, f"tests.{f.stem}.{c}") for c in classes) if f.stem not in ALONE else [(f.stem, f"tests.{f.stem}")]


def run(name):
    t = time.time()
    r = subprocess.run([sys.executable, "-m", "unittest", name], cwd=HERE.parent, stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding="utf-8", errors="replace")
    n = re.search(r"^Ran (\d+) test", r.stderr, re.M)
    ok = r.returncode == 0 and n is not None and int(n.group(1)) > 0
    print(f"{'ok ' if ok else 'BAD'} {time.time() - t:5.1f}s {name}" + ("" if ok else f"\n{r.stdout}{r.stderr}"), flush=True)
    return ok, int(n.group(1)) if n else 0


def jobs():
    """How many classes run at once: MNM_TEST_JOBS, or a quarter of the cores, as for the swarm's tests (swarm/test/shard.mjs)."""
    try:
        return max(1, int(os.environ["MNM_TEST_JOBS"]))
    except (KeyError, ValueError):
        return max(2, (os.cpu_count() or 2) // 4)


def below_normal():
    """So that the tests leave the computer usable. What they start inherits it."""
    try:
        if os.name == "nt":
            import ctypes
            ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)  # BELOW_NORMAL_PRIORITY_CLASS
        else:
            os.nice(10)
    except Exception:
        pass


def main():
    t, todo = time.time(), list(parts([a.replace(".py", "") for a in sys.argv[1:]]))
    below_normal()
    with ThreadPoolExecutor(jobs()) as pool:
        done = list(pool.map(run, [n for f, n in todo if f not in ALONE]))
    done += [run(n) for f, n in todo if f in ALONE]
    bad = sum(not ok for ok, _ in done)
    print(f"{sum(n for _, n in done)} tests in {time.time() - t:.0f}s, " + (f"{bad} groups FAILED" if bad else "all passed"))
    return 1 if bad or not done else 0


if __name__ == "__main__":
    sys.exit(main())
