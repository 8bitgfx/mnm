import assert from "node:assert/strict";
import { test } from "node:test";
import { commit, fakes, folder, hold, load, sleepers } from "./help.mjs";

const project = () => folder({ "package.json": { scripts: { test: "node --test" } } });

// P11: "executes checks with capCommand's capped command and env vars while keeping detect(dir), ciFile(dir), proven cache keys, passed matching,
// and returned result.cmd unchanged"
test("P11 a check runs capped, and everything that names it keeps the plain command", { timeout: 60000 }, () => fakes({ MNM_RUNNER_WORKERS: "3" }, async (calls) => {
  const { ciFile, detect, runChecks } = await load("gates"), dir = project();
  commit(dir);
  const r = await runChecks(dir);
  assert.deepEqual(r.results.map((x) => [x.name, x.cmd, x.ok]), [["test", "npm run test", true]]);
  assert.deepEqual(calls().map((c) => c.args), [["run", "test", "--", "--test-concurrency=3"]]);
  assert.deepEqual(Object.values(calls()[0].env), Array(8).fill("3"));
  assert.deepEqual(detect(dir).checks, [{ name: "test", cmd: "npm run test" }]);
  assert.match(ciFile(dir), /run: npm run test\n/);
  assert.doesNotMatch(ciFile(dir), /test-concurrency|WORKERS/);
  // The same files with another number of workers: what passed before still counts.
  process.env.MNM_RUNNER_WORKERS = "5";
  assert.equal((await runChecks(dir)).results[0].cached, true);
  assert.deepEqual((await runChecks(dir, { real: true, passed: ["npm run test"] })).results, []);
  assert.equal(calls().length, 1);
  assert.equal((await runChecks(dir, { real: true })).ok, true);
  assert.equal(calls()[1].args.at(-1), "--test-concurrency=5");
}));

// P11, contract: "execute each check c.cmd (and pytest fallback c.whole) through capCommand(cmd, dir)"
test("P11 the second try of pytest is capped too", { timeout: 60000 }, () => fakes({ MNM_RUNNER_WORKERS: "3" }, async (calls) => {
  const { runChecks } = await load("gates"), dir = folder({ "pyproject.toml": '[tool.pytest.ini_options]\naddopts = ""\n' });
  const r = await runChecks(dir, { extra: [{ name: "harsh tests", cmd: "python -m pytest -q tests/evil" }] });
  assert.equal(r.ok, true);
  assert.deepEqual(calls().map((c) => c.args.join(" ")).sort(), ["-m pytest -q", "-m pytest -q --ignore=tests/evil", "-m pytest -q tests/evil"]);
  assert.deepEqual(calls().map((c) => c.env.PYTEST_XDIST_AUTO_NUM_WORKERS), ["3", "3", "3"]);
}));

// P11, for real: tests given as a plain node --test command go one file after the other with one worker.
test("P11 a real check with one worker doesn't overlap itself", { timeout: 60000 }, () => fakes({ MNM_RUNNER_WORKERS: "1" }, async () => {
  const { runChecks } = await load("gates"), { dir, files, order } = sleepers();
  const cmd = `node --test ${files.join(" ")}`, r = await runChecks(dir, { only: true, extra: [{ name: "harsh tests", cmd }] });
  assert.deepEqual([r.ok, r.results[0].cmd, r.results[0].counts?.passed], [true, cmd, 3]);
  assert.equal(order(), "sesese");
}));

// P11, contract: "If wait fired while queued, emit now(i, { state: "now" }) when admitted (without emitting a duplicate "now" when no wait occurred)"
test("P11 a check that waited is shown as running again once it runs", { timeout: 60000 }, () => fakes({ MNM_CHECKS: "1" }, async () => {
  const { runChecks } = await load("gates"), { inTurn } = await load("slots");
  const calm = [];
  await runChecks(project(), { tell: (all) => calm.push(all[0].state) });
  assert.deepEqual(calm, ["now", "ok"]);
  const queued = [], release = await hold(inTurn);
  await runChecks(project(), { tell: (all) => { queued.push(all[0].state); if (all[0].state === "wait") release(); } });
  assert.deepEqual(queued.slice(-3), ["wait", "now", "ok"]);
}));
