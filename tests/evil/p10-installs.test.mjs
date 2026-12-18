import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fakes, folder, hold, load, meanwhile, slotsIn } from "./help.mjs";

const project = () => folder({ "package.json": { dependencies: { left: "1" } } });

// P10: "runs package installs from detect(dir).setup inside inTurn so an install waits while MNM_CHECKS=1 and the slot is held by another job"
test("P10 an install waits for its turn, has a place while it runs and gives it back", { timeout: 60000 }, () => fakes({ MNM_CHECKS: "1" }, async (calls, home) => {
  const { runChecks } = await load("gates"), { inTurn } = await load("slots");
  const release = await hold(inTurn), run = runChecks(project(), { only: true });
  await meanwhile();
  assert.deepEqual(calls(), [], "installed while another job had the only place");
  await release();
  assert.deepEqual(await run, { ok: true, results: [] });
  assert.deepEqual(calls().map((c) => [c.args[0], c.slots]), [["install", ["0"]]]);
  assert.deepEqual(slotsIn(home), []);
  // A failed install still says so, and doesn't keep the place.
  process.env.FAKE_EXIT = "1";
  const bad = await runChecks(project(), { only: true });
  assert.deepEqual([bad.ok, bad.results.map((r) => [r.name, r.ok])], [false, [["install", false]]]);
  assert.deepEqual(slotsIn(home), []);
}));

// P10: "and skips reinstalling if s.unless appeared while waiting"
test("P10 what was installed while it waited isn't installed again", { timeout: 60000 }, () => fakes({ MNM_CHECKS: "1" }, async (calls) => {
  const { runChecks } = await load("gates"), { inTurn } = await load("slots"), dir = project();
  const release = await hold(inTurn), run = runChecks(dir, { only: true });
  fs.mkdirSync(path.join(dir, "node_modules"));
  await release();
  assert.equal((await run).ok, true);
  assert.deepEqual(calls(), []);
  const twice = project(); // two gates on one folder at the same moment
  const both = await Promise.all([runChecks(twice, { only: true }), runChecks(twice, { only: true })]);
  assert.deepEqual(both.map((r) => r.ok), [true, true]);
  assert.equal(calls().length, 1);
}));
