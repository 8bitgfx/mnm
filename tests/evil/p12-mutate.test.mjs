import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { commit, fakes, folder, hold, load, meanwhile, slotsIn } from "./help.mjs";

const AFTER = "export const big = (a, b) => a > b;\n";
/** A git project whose last commit has one line with one thing to flip. */
function project() {
  const dir = folder({ "package.json": { scripts: { test: "node --test" } }, "src.mjs": "export const big = null;\n" });
  commit(dir);
  fs.writeFileSync(path.join(dir, "src.mjs"), AFTER);
  commit(dir);
  return dir;
}

// P12: "survivors runs its check loop inside inTurn and applies capCommand to each test command"
test("P12 every try has a place and is capped, and the answer stays the same", { timeout: 60000 }, () => fakes({ MNM_CHECKS: "1", MNM_RUNNER_WORKERS: "3" }, async (calls, home) => {
  const { survivors } = await load("mutate"), dir = project();
  const left = await survivors(dir, "HEAD~1", [{ name: "more", cmd: "npm run other" }]);
  assert.deepEqual(left.map((l) => l.split(" ")[0]), ["src.mjs:1"], "the stand-in passes whatever the code does");
  const all = calls();
  assert.equal(all.length, 4, "two commands, as it is and with the flip");
  for (const c of all) assert.deepEqual([c.slots, c.env.VITEST_MAX_WORKERS], [["0"], "3"]);
  assert.deepEqual(all.filter((c) => c.args[1] === "test").map((c) => c.args), Array(2).fill(["run", "test", "--", "--test-concurrency=3"]));
  assert.equal(fs.readFileSync(path.join(dir, "src.mjs"), "utf8"), AFTER);
  assert.deepEqual(slotsIn(home), []);
}));

// P12, contract: "after checking if (!cmds.length || !all.length) return [];, wrap the mutation run"
test("P12 it waits while another job has the only place, but not when there is nothing to try", { timeout: 60000 }, () => fakes({ MNM_CHECKS: "1" }, async (calls) => {
  const { survivors } = await load("mutate"), { inTurn } = await load("slots"), dir = project();
  const release = await hold(inTurn);
  assert.deepEqual(await survivors(dir, "HEAD"), []);
  const run = survivors(dir, "HEAD~1");
  await meanwhile();
  assert.deepEqual(calls(), [], "it ran while another job had the only place");
  await release();
  assert.equal((await run).length, 1);
  assert.equal(calls().length, 2);
}));
