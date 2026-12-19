// The parts CI gives to several computers.
import assert from "node:assert/strict";
import fs from "node:fs";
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

test("one local worker unless the developer or CI explicitly requests parallel jobs", () => {
  for (const value of [undefined, "", "0", "-1", "nonsense", "Infinity"]) assert.equal(jobs({ MNM_TEST_JOBS: value }), 1);
  assert.equal(jobs({ MNM_TEST_JOBS: "4" }), 4);
});

test("a serial suite loads each file and its fixtures just once", () => {
  const files = read(), serial = pieces(files, false);
  assert.deepEqual(serial.map((p) => p.file), Object.keys(files));
  assert.ok(serial.every((p) => !p.only));
  assert.ok(pieces(files).length > serial.length);
});
