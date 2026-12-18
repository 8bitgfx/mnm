// Installing test dependencies on demand without racing across parallel test processes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { ensureEffect, folder } from "./helpers.mjs";

const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

test("ensureEffect installs once across concurrent callers and skips once present", async () => {
  const dir = folder({});
  dirs.push(dir);
  let installs = 0;
  const install = async (d) => {
    installs++;
    await new Promise((r) => setTimeout(r, 80));
    fs.mkdirSync(path.join(d, "node_modules/effect"), { recursive: true });
    fs.writeFileSync(path.join(d, "node_modules/effect/package.json"), "{}");
  };
  await Promise.all(Array.from({ length: 5 }, () => ensureEffect({ dir, install })));
  assert.equal(installs, 1);
  await ensureEffect({ dir, install });
  assert.equal(installs, 1);
});
