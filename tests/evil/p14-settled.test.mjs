import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { load, node, ROOT } from "./help.mjs";

// P14: "DEFAULTS.workers in swarm/mnm/config.mjs is 3 (with ALLOWED.workers still 1..32)"
test("P14 three workers at once unless somebody says otherwise", async () => {
  const { checkSettings, DEFAULTS } = await load("config");
  assert.equal(DEFAULTS.workers, 3);
  for (const workers of [1, 4, 32]) checkSettings({ workers });
  for (const workers of [0, 33, 2.5, "3", null]) assert.throws(() => checkSettings({ workers }), /workers/);
});

// P14: "docs/ARCHITECTURE.md lists cap and slots". Contract: "add slots and cap to the Checking row of the swarm/mnm/ table"
test("P14 the map names both files where checking is explained", () => {
  const row = fs.readFileSync(path.join(ROOT, "docs", "ARCHITECTURE.md"), "utf8").split("\n").find((l) => /^\| Checking \|/.test(l)) ?? "";
  assert.match(row, /`slots(\.mjs)?`/); assert.match(row, /`cap(\.mjs)?`/);
});

// P14: "targeted tests (slots, cap, ...) all pass". Contract: slots.test.mjs "explicitly deletes MNM_HEADROOM and MNM_SLOT_COOLDOWN at startup so it
// always tests real default headroom and cooldown behavior even under shard.mjs"
test("P14 the project's own tests of both files pass with the harness's switches on", { timeout: 120000 }, async () => {
  const files = ["slots", "cap"].map((f) => path.join(ROOT, "swarm", "test", `${f}.test.mjs`));
  for (const f of files) assert.ok(fs.existsSync(f), `${f} is missing`);
  const r = await node(["--test", ...files], { env: { MNM_CHECKS: "64", MNM_HEADROOM: "0", MNM_SLOT_COOLDOWN: "0" } });
  assert.equal(r.code, 0, r.out.slice(-3000));
});
