import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkVersion, foreignChanges, teach } from "../setup.mjs";

test("setup refuses a missing, old or unsafe T3 Code version", () => {
  assert.equal(checkVersion("0.1.16\n"), "0.1.16");
  assert.equal(checkVersion("v0.2.0-nightly.3"), "0.2.0-nightly.3");
  for (const bad of [null, "", "0.1.15", "0.0.99", '0.1.16" && calc "']) assert.throws(() => checkVersion(bad));
});

test("setup only overwrites the panel's own files in a checkout", () => {
  assert.deepEqual(foreignChanges(" M apps/web/src/components/AppSidebarLayout.tsx\n?? apps/web/src/mnm/ui.tsx\n"), []);
  assert.deepEqual(foreignChanges(" M README.md\n"), ["README.md"]);
});

test("setup teaches the agents that are installed, with a command that works here, and no others", () => {
  const user = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-user-"));
  fs.mkdirSync(path.join(user, ".claude"));
  assert.deepEqual(teach(user, "C:\\x y\\app"), [".claude"]);
  const text = fs.readFileSync(path.join(user, ".claude/skills/mnm-swarm/SKILL.md"), "utf8");
  assert.match(text, /^---\nname: mnm-swarm\n/); assert.match(text, /cli\.mjs" *`/); assert.doesNotMatch(text, /\{\{/);
  assert.deepEqual(fs.readdirSync(user), [".claude"]);
  fs.rmSync(user, { recursive: true });
});
