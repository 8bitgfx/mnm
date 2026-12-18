import assert from "node:assert/strict";
import { test } from "node:test";
import { folder, KEYS, load, sleepers } from "./help.mjs";

// P8: "returns cmd "node --test --test-concurrency=2 a.test.mjs b.test.mjs" (flag before file paths)". Contract: "immediately after --test",
// and "returns cmd unchanged, still returning env" when the command is chained.
test("P8 node --test gets its limit before the files, and nothing else is touched", async () => {
  const { capCommand } = await load("cap");
  const dir = folder(), cap = (c, workers = 2) => capCommand(c, dir, { workers, env: {} });
  const r = cap("node --test a.test.mjs b.test.mjs");
  assert.equal(r.cmd, "node --test --test-concurrency=2 a.test.mjs b.test.mjs");
  assert.equal(r.workers, 2);
  assert.deepEqual({ ...r.env }, Object.fromEntries(KEYS.map((k) => [k, "2"])));
  for (const [from, to] of [
    ["node --test", "node --test --test-concurrency=2"],
    ["node --test-reporter=spec --test a.mjs", "node --test-reporter=spec --test --test-concurrency=2 a.mjs"],
    ["node --import ./x.mjs --test --test-reporter=spec a--test.mjs", "node --import ./x.mjs --test --test-concurrency=2 --test-reporter=spec a--test.mjs"],
  ]) assert.equal(cap(from).cmd, to);
  for (const same of ["node --test --test-concurrency=8 a.mjs", "node --test-reporter=spec a.mjs", "node run.mjs", "nodemon --test a.mjs", "deno --test", "",
    "node --test a.mjs && node --test b.mjs", "node --test a.mjs || true", "node --test a.mjs; echo x", "node --test a.mjs | tee x", "node --test a.mjs & x",
    "node --test a.mjs\necho x", "node --test `ls`", "node --test $(ls)"]) {
    const s = cap(same);
    assert.equal(s.cmd, same);
    assert.equal(s.env.VITEST_MAX_WORKERS, "2", "the environment is capped all the same");
  }
  assert.deepEqual([cap("node --test", 0).cmd, cap("node --test", 3.7).workers], ["node --test --test-concurrency=1", 3]);
});

// P8: "running a real node --test command capped to workers: 1 on multiple sleeping test files executes them serially rather than in parallel"
test("P8 a real run with one worker takes the files one after the other", { timeout: 60000 }, async () => {
  const { capCommand } = await load("cap"), { sh } = await load("shell");
  const { dir, files, order } = sleepers();
  const c = capCommand(`node --test ${files.join(" ")}`, dir, { workers: 1 });
  const r = await sh(c.cmd, dir, { env: c.env });
  assert.equal(r.ok, true, r.out);
  assert.equal(order(), "sesese");
});
