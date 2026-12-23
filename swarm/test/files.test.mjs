// Finding MnM's own files, also in folders: what installing, the server's fingerprint and the privacy gate all go by.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { filesIn } from "../mnm/basics/files.mjs";
import { place } from "../mnm/computer/versions.mjs";
import { folder } from "./helpers.mjs";

test("files in folders are found in one order, without the READMEs, and go into T3 Code's folder as they are", async () => {
  const mnm = folder({ "b.mjs": "1", "runs/a.mjs": "2", "runs/README.md": "x" }), at = folder({ "mnm-swarm.ts": 'import { a } from "./mnm/runs/a.mjs";\nexport default workflow("mnm-swarm", { version: 1 });\n' }), to = folder({});
  assert.deepEqual(filesIn(mnm), ["b.mjs", "runs/a.mjs"]);
  await place(to, { flow: path.join(at, "mnm-swarm.ts"), helpers: Object.fromEntries(filesIn(mnm).map((f) => [f, path.join(mnm, f)])) }, async () => "[]");
  const own = fs.readdirSync(to).find((f) => !f.endsWith(".ts"));
  assert.equal(fs.readFileSync(path.join(to, own, "runs/a.mjs"), "utf8"), "2");
  assert.match(fs.readFileSync(path.join(to, "mnm-swarm.ts"), "utf8"), new RegExp(`"\\./${own}/runs/a\\.mjs"`));
});
