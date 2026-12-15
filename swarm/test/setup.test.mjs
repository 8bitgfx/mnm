import assert from "node:assert/strict";
import { test } from "node:test";
import { checkVersion, foreignChanges } from "../setup.mjs";

test("setup refuses a missing, old or unsafe T3 Code version", () => {
  assert.equal(checkVersion("0.1.16\n"), "0.1.16");
  assert.equal(checkVersion("v0.2.0-nightly.3"), "0.2.0-nightly.3");
  for (const bad of [null, "", "0.1.15", "0.0.99", '0.1.16" && calc "']) assert.throws(() => checkVersion(bad));
});

test("setup only overwrites the panel's own files in a checkout", () => {
  assert.deepEqual(foreignChanges(" M apps/web/src/components/AppSidebarLayout.tsx\n?? apps/web/src/mnm/ui.tsx\n"), []);
  assert.deepEqual(foreignChanges(" M README.md\n"), ["README.md"]);
});
