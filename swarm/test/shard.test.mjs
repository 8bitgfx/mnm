// The parts CI gives to several computers.
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { jobs, names, pieces, read, split } from "./shard.mjs";

test("every test is in exactly one piece of one part, and CI runs every part", () => {
  const files = read(), inAll = (ps) => ps.flatMap((p) => (p.only ?? names(files[p.file]) ?? [p.file]).map((n) => `${p.file} ${n}`)).sort();
  const want = inAll(Object.keys(files).map((file) => ({ file })));
  assert.ok(want.length > 300);
  for (const n of [1, 2, 6, 99]) assert.deepEqual(inAll(split(pieces(files), n).flat()), want);
  assert.equal(names('test("a", () => {});\ntest(name, () => {});\n'), null, "a name that can't be read: the file stays whole");
  assert.deepEqual(names('click("a", {}, f);\ntest("b", f);\n'), ["a", "b"], "the browser tests are cut in pieces too");
  const yml = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  for (const os of ["ubuntu", "windows"]) {
    const parts = [...new Set([...yml.matchAll(new RegExp(`swarm-${os}-\\dof\\d`, "g"))].map((m) => m[0]))], of = Number(parts[0]?.at(-1));
    assert.deepEqual(parts.sort(), Array.from({ length: of }, (_, i) => `swarm-${os}-${i + 1}of${of}`), os);
  }
});

test("the tests take about half the computer, or as many at once as MNM_TEST_JOBS says", () => {
  assert.equal(jobs({}, 28), 7);
  assert.equal(jobs({}, 4), 2);
  assert.equal(jobs({ MNM_TEST_JOBS: "3" }, 28), 3);
  assert.equal(jobs({ MNM_TEST_JOBS: "nonsense" }, 28), 7);
});

test("with file names only those run, and an unknown one is an error", () => {
  const go = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL("shard.mjs", import.meta.url)), ...a], { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  const r = go("swarm/test/plan.test.mjs");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok\s+\d+s plan\.test\.mjs, \d+ tests\n\d+ tests in \d+ s, all passed\n$/);
  assert.match(go("nope.test.mjs").stderr, /No test file nope\.test\.mjs/);
});
