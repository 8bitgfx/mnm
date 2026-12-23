import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, isAuto, LEVELS, loadConfig, merge, userRules, withLevel } from "../mnm/basics/config.mjs";
import { folder, withHome } from "./helpers.mjs";

test("the user's rules reach the swarm, and a withdrawn one does not", async () => {
  const lines = [{ op: "add", id: "a", kind: "rule", text: "Always use tabs" }, { op: "add", id: "b", kind: "rule", text: "Old" }, { op: "retire", id: "b" }];
  const rules = lines.map((o) => JSON.stringify(o)).join("\n");
  await withHome({ "rules.jsonl": rules }, () => assert.deepEqual(userRules(folder({})), ["Always use tabs"]));
});

test("whoever never chose a level starts at Auto, never at max, and a level somebody saved stays", async () => {
  const open = { council: "auto", manager: "auto", worker: { easy: "auto", medium: "auto", hard: "auto" } };
  for (const files of [{}, { "swarm.json": { workers: 2 } }]) {
    await withHome(files, () => {
      assert.deepEqual(loadConfig().effort, open); assert.ok(isAuto(loadConfig()));
      for (const [level, effort] of Object.entries(LEVELS)) assert.deepEqual(withLevel(loadConfig(), level).effort, effort, "the Dispatcher's pick counts");
    });
  }
  await withHome({ "swarm.json": { effort: LEVELS.max } }, () => {
    const config = loadConfig();
    assert.deepEqual(config.effort, LEVELS.max); assert.equal(withLevel(config, "low"), config);
  });
});

test("a saved setting with only some of the levels is filled in from the council's, so that no model is ever asked for auto", () => {
  const filled = (effort, level) => withLevel(merge(DEFAULTS, { effort }), level).effort;
  assert.deepEqual(filled({ council: "low" }, "max"), LEVELS.low);
  assert.deepEqual(filled({ council: "max" }, "low"), LEVELS.max);
  assert.deepEqual(filled({ council: "xhigh" }, "low"), { ...LEVELS.high, council: "xhigh" }, "a level MnM has no name for");
  assert.deepEqual(filled({ council: "low", worker: { hard: "max" } }, "high"), { ...LEVELS.low, worker: { ...LEVELS.low.worker, hard: "max" } });
  assert.deepEqual(filled({ manager: "low" }, "max"), { ...LEVELS.max, manager: "low" });
});
