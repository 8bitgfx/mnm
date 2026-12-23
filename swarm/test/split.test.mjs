// A pytest suite runs its files side by side, says the same as in one go, and blames nobody for what only fails in company.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { runChecks, tally } from "../mnm/checks/gates.mjs";
import { door, sideBySide } from "../mnm/checks/split.mjs";
import { folder, repo } from "./helpers.mjs";

process.env.MNM_HOME = folder({});
Object.assign(process.env, { MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0", MNM_SLOT_WAIT: "50", MNM_RUNNER_WORKERS: "4" });
const skip = (() => { try { execFileSync("python", ["-m", "pytest", "--version"], { stdio: "ignore" }); return false; } catch { return "pytest isn't installed here"; } })();
const slow = "import time\ndef test_a():\n    time.sleep(2)\ndef test_b():\n    pass\n", cmd = "python -m pytest -q", only = (f) => `${cmd} ${f}`;
const suite = (more) => repo({ ".gitignore": "__pycache__/\nseen*\n", ...Object.fromEntries([1, 2, 3, 4].map((n) => [`tests/test_${n}.py`, slow])), ...more });

test("how many at once follows the cores and the free memory, also while they run", async () => {
  const GB = 1024 ** 3;
  let share = 3, free = 40 * GB, inside = 0;
  const d = door({ share: () => share, free: () => free, apart: 0, every: 5 }), rest = (ms = 60) => new Promise((r) => setTimeout(r, ms));
  const get = async (n, why) => { for (let i = 0; i < 100 && inside < n; i++) await rest(20); await rest(); assert.equal(inside, n, why); }; // a busy computer takes its time, and nobody more may come in
  for (let i = 0; i < 8; i++) void d.enter().then(() => inside++);
  await get(3, "its share");
  share = 5; await get(5, "others are done");
  free = 0; share = 9; await rest(); assert.equal(inside, 5, "no memory left");
  for (let i = 0; i < 4; i++) d.leave(); // one is still in
  await get(6, "two always run");
  free = 40 * GB; await get(8); // nobody is left waiting
});

test("files run side by side, and every test is counted", { skip }, async () => {
  const seen = [], t0 = Date.now(), r = await sideBySide(suite(), cmd, only, { most: 4, hear: (x) => seen.push(x) });
  assert.equal(r.ok, true, r.out); assert.deepEqual(tally(r.out), { passed: 8, failed: 0 }); assert.equal(seen.at(-1), "[100%]");
  assert.ok(Date.now() - t0 < 7900, `4 files of 2 seconds took ${Date.now() - t0} ms`);
});

test("a suite that is only judged as a whole, or can't be listed, stays in one piece", { skip }, async () => {
  for (const more of [{ "pytest.ini": "[pytest]\naddopts = --cov-fail-under=80\n" }, { "pyproject.toml": "[tool.pytest.ini_options]\naddopts = \"-n 4\"\n" }, { "tests/test_5.py": "import nothing_like_this\n" }]) assert.equal(await sideBySide(suite(more), cmd, only, { most: 4 }), null, JSON.stringify(more));
});

test("a real failure stays one, and a test that only fails beside others is named but not blamed", { skip }, async () => {
  const once = "import os\ndef test_shy():\n    if not os.path.exists('seen'):\n        open('seen','w').close()\n        assert False\n";
  const d = suite({ "tests/evil/test_x.py": once, "tests/evil/test_y.py": "def test_y():\n    pass\n" }), o = { real: true, extra: [{ name: "harsh tests", cmd: "python -m pytest tests/evil -q -p no:cacheprovider" }] };
  const shy = (await runChecks(d, o)).results.find((r) => r.name === "harsh tests");
  assert.deepEqual([shy.ok, shy.flaky], [true, ["tests/evil/test_x.py::test_shy"]]);
  fs.writeFileSync(path.join(d, "tests/evil/test_y.py"), "def test_y():\n    assert 0\n");
  const bad = await runChecks(d, o);
  assert.equal(bad.ok, false); assert.deepEqual(bad.results.find((r) => r.name === "harsh tests").failing, ["tests/evil/test_y.py::test_y"]);
});
