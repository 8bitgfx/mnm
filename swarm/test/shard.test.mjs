// The parts CI gives to several computers.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { split } from "./shard.mjs";

test("every test file is in exactly one part, and CI runs every part", () => {
  const files = fs.readdirSync(import.meta.dirname).filter((f) => f.endsWith(".test.mjs"));
  for (const n of [1, 2, 6, 99]) assert.deepEqual(split(files, n).flat().sort(), [...files].sort());
  const yml = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  for (const os of ["ubuntu", "windows"]) {
    const parts = [...new Set([...yml.matchAll(new RegExp(`swarm-${os}-(\\d)of(\\d)`, "g"))].map((m) => m[0]))], of = Number(parts[0]?.at(-1));
    assert.deepEqual(parts.sort(), Array.from({ length: of }, (_, i) => `swarm-${os}-${i + 1}of${of}`), os);
  }
});
