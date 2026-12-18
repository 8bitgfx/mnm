// Only a few heavy checks run at once on one computer, whichever jobs they come from, and a dead owner's place frees up.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.MNM_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-slots-"));
process.env.MNM_CHECKS = "2";
const { inTurn, most } = await import("../mnm/slots.mjs");

test("no more checks run at once than the limit, and every one runs", async () => {
  assert.equal(most(), 2);
  let now = 0, peak = 0, waited = 0;
  const job = () => inTurn(async () => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 40)); now--; return "done"; }, { every: 5, wait: () => waited++ });
  assert.deepEqual(await Promise.all(Array.from({ length: 6 }, job)), Array(6).fill("done"));
  assert.equal(peak, 2);
  assert.ok(waited >= 1);
  assert.deepEqual(fs.readdirSync(path.join(process.env.MNM_HOME, "slots")), [], "every place is given back");
});

test("a place left by a process that died is taken over", async () => {
  const dir = path.join(process.env.MNM_HOME, "slots");
  fs.writeFileSync(path.join(dir, "0"), "999999"); fs.writeFileSync(path.join(dir, "1"), "999998");
  assert.equal(await inTurn(async () => "ran", { every: 5 }), "ran");
});
