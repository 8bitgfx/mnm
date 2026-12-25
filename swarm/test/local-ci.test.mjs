// The test run on your own computer (bin/ci.mjs): what it is told, that it does what GitHub did, and that updates look for its mark.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { MARK, options, steps } from "../../bin/ci.mjs";

const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), "utf8");

test("the words behind npm run ci", () => {
  assert.deepEqual(options([]), { what: "HEAD", push: false, release: false, linux: true });
  assert.deepEqual(options(["6", "--no-linux"]), { what: "6", push: false, release: false, linux: false });
  assert.equal(options(["--push"]).push, true);
  assert.deepEqual([options(["--release"]).push, options(["--release"]).release], [true, true]);
  assert.throws(() => options(["--release", "--no-linux"]), /Linux/);
  assert.throws(() => options(["--psuh"]), /--psuh/);
  assert.throws(() => options(["a", "b"]), /b/);
});

test("it leaves the mark that updates look for, and GitHub starts nothing that costs money by itself", () => {
  assert.ok(read("swarm/app/update.mjs").includes(`const MARK = "${MARK}"`));
  assert.match(read(".github/workflows/ci.yml"), /^on:\n {2}workflow_dispatch:\n\n/m);
  assert.equal(steps("/x", true).length, steps("/x", false).length + 1);
});
