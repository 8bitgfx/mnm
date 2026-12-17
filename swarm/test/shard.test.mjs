// The parts CI gives to several computers.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { names, pieces, read, split } from "./shard.mjs";

test("every test is in exactly one piece of one part, and CI runs every part", () => {
  const files = read(), inAll = (ps) => ps.flatMap((p) => (p.only ?? names(files[p.file]) ?? [p.file]).map((n) => `${p.file} ${n}`)).sort();
  const want = inAll(Object.keys(files).map((file) => ({ file })));
  assert.ok(want.length > 300);
  for (const n of [1, 2, 6, 99]) assert.deepEqual(inAll(split(pieces(files), n).flat()), want);
  assert.equal(names('test("a", () => {});\ntest(name, () => {});\n'), null, "a name that can't be read: the file stays whole");
  const yml = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  for (const os of ["ubuntu", "windows"]) {
    const parts = [...new Set([...yml.matchAll(new RegExp(`swarm-${os}-\\dof\\d`, "g"))].map((m) => m[0]))], of = Number(parts[0]?.at(-1));
    assert.deepEqual(parts.sort(), Array.from({ length: of }, (_, i) => `swarm-${os}-${i + 1}of${of}`), os);
  }
});
