import assert from "node:assert/strict";
import { test } from "node:test";
import { fresh, load, sleep, slotsIn } from "./help.mjs";

const roomy = { limit: 4, cooldown: 0, headroom: true, totalMem: 64e9, freeMem: 64e9 };

// P3: "with limit 4 and 8 cores, active 1 is admitted (0.80 <= 0.80) and active 2 is rejected with reason "cpu" (1.20 > 0.80);
// with 2 cores, active 1 is rejected with reason "cpu" (1.00 > 0.80)"
test("P3 processor room is counted by what was reserved", async () => {
  const { canAdmit } = await load("slots");
  const why = (active, cores, more) => canAdmit({ ...roomy, active, cores, ...more }).reason;
  assert.deepEqual([why(1, 8), why(2, 8), why(1, 2)], ["ok", "cpu", "cpu"]);
  // "Math.max(0.40, 1 / Math.max(1, cores))": 3 cores still reserve 0.40, 1 or 0 cores reserve everything, 128 cores no less than 0.40.
  assert.deepEqual([why(1, 3), why(1, 1), why(1, 0), why(1, 128), why(2, 128)], ["ok", "cpu", "cpu", "ok", "cpu"]);
  assert.equal(why(2, 8, { headroom: false }), "ok");
  // Contract: "(active + 1) * cpuPer > maxCpu + 1e-9". 2 x 0.05 is exactly the room here, but 1 - 0.9 falls just short of 0.1.
  assert.equal(why(1, 8, { cpuBudget: 0.05, minCpuHeadroom: 0.9 }), "ok");
  assert.equal(why(1, 8, { cpuBudget: 0.051, minCpuHeadroom: 0.9 }), "cpu");
  // Contract: "evaluated strictly in this order", so cpu is named before memory.
  assert.equal(why(2, 8, { freeMem: 0 }), "cpu");
});

// P3, through inTurn: with 8 cores a limit of 4 still gives two at once, and everyone gets a turn.
test("P3 eight jobs at once with four places run two at a time", { timeout: 20000 }, () => fresh({}, async (home) => {
  const { inTurn } = await load("slots");
  let now = 0, peak = 0;
  const job = (i) => inTurn(async () => { peak = Math.max(peak, ++now); await sleep(30); now--; return i; },
    { every: 3, limit: 4, cores: () => 8, cooldown: 0, headroom: true, mem: () => ({ free: 64e9, total: 64e9 }) });
  process.env.MNM_CHECKS = "4";
  assert.deepEqual(await Promise.all(Array.from({ length: 8 }, (_, i) => job(i))), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(peak, 2);
  assert.deepEqual(slotsIn(home), []);
}));
