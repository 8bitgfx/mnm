import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fresh, load, slotsIn } from "./help.mjs";

// P1: "canAdmit({ active: 0, freeMem: 0, totalMem: 32e9, cores: 1, sinceLaunch: 0, cooldown: 60000 }) returns { ok: true, reason: "first" }"
test("P1 one check is always admitted, whatever the memory, cores, cooldown or limit", async () => {
  const { canAdmit } = await load("slots");
  assert.deepEqual(canAdmit({ active: 0, freeMem: 0, totalMem: 32e9, cores: 1, sinceLaunch: 0, cooldown: 60000 }), { ok: true, reason: "first" });
  // Contract: "If active <= 0: return { ok: true, reason: "first" }", evaluated before everything else.
  for (const active of [0, -1]) for (const limit of [0, 1, 4]) for (const cpuBudget of [undefined, 5]) for (const headroom of [true, false]) {
    assert.deepEqual(canAdmit({ active, limit, cpuBudget, headroom, freeMem: 0, totalMem: 1, memBudget: 1e15, cores: 0, sinceLaunch: 0, cooldown: 1e9 }), { ok: true, reason: "first" });
  }
});

// P1: "inTurn runs a first job immediately without waiting even when free memory is below 25% of total and cooldown is large"
test("P1 the first job runs without waiting on a full computer right after another launch", { timeout: 15000 }, () => fresh({}, async (home) => {
  await load("cap"); // new with this feature: the old inTurn didn't look at memory at all
  const { inTurn } = await load("slots");
  fs.writeFileSync(path.join(home, "slots.last"), String(Date.now()));
  fs.mkdirSync(path.join(home, "slots"));
  fs.writeFileSync(path.join(home, "slots", "0"), "2147483644"); // its owner is dead, so nobody is running
  let waited = 0;
  const opts = { wait: () => waited++, every: 60000, cooldown: 1e9, headroom: true, limit: 2, cores: 1, mem: () => ({ free: 0, total: 32e9 }) };
  assert.equal(await inTurn(async () => "ran", opts), "ran");
  assert.equal(await inTurn(() => "again", opts), "again", "nor does the next one wait, once the first is over");
  assert.equal(waited, 0);
  assert.deepEqual(slotsIn(home), []);
}));
