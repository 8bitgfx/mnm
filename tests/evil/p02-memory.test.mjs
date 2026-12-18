import assert from "node:assert/strict";
import { test } from "node:test";
import { dice, fresh, load } from "./help.mjs";

const GiB = 1024 ** 3;

// P2: "rejects with reason "memory" when freeMem - (active + 1) * memBudget < Math.round(totalMem * 0.25) (where default memBudget is
// Math.min(4 * 1024 ** 3, Math.round(totalMem * 0.10))), and admits once freeMem is at or above that threshold"
test("P2 memory is refused one byte under the line and allowed on it", async () => {
  const { canAdmit } = await load("slots");
  const at = (totalMem, freeMem, more) => canAdmit({ active: 1, limit: 9, cores: 8, cooldown: 0, headroom: true, totalMem, freeMem, ...more });
  // 128 GiB: 10% would be 12.8 GiB, so the 4 GiB cap counts. 2 x 4 + 32 = 40 GiB.
  assert.deepEqual(at(128 * GiB, 40 * GiB), { ok: true, reason: "ok" });
  assert.deepEqual(at(128 * GiB, 40 * GiB - 1), { ok: false, reason: "memory" });
  // Sizes that divide evenly, so that the line can be worked out in whole numbers: 10% is 2k, 25% is 5k.
  const roll = dice(7);
  for (let i = 0; i < 300; i++) {
    const k = 1 + roll(2 ** 33), total = 20 * k, active = 1 + roll(4), line = (active + 1) * Math.min(4 * GiB, 2 * k) + 5 * k;
    assert.equal(at(total, line, { active, cpuBudget: 0.01 }).reason, "ok", `total ${total}, active ${active}`);
    assert.equal(at(total, line - 1, { active, cpuBudget: 0.01 }).reason, "memory", `total ${total}, active ${active}`);
  }
  assert.equal(at(1000, 449, { memBudget: 100 }).reason, "memory"); // 2 x 100 + 250
  assert.equal(at(1000, 450, { memBudget: 100 }).reason, "ok");
  assert.equal(at(1000, 200, { memBudget: 100, minFreeRatio: 0 }).reason, "ok");
  assert.equal(at(0, 0).reason, "ok", "contract: only if totalMem > 0");
});

// P2 "with ... headroom enabled". Contract: "headroomOn(): returns process.env.MNM_HEADROOM !== "0"", and budget()'s numbers.
test("P2 headroom counts unless it is switched off with exactly 0", () => fresh({}, async () => {
  const { budget, canAdmit } = await load("slots");
  const full = { active: 1, limit: 4, cores: 8, cooldown: 0, totalMem: 32 * GiB, freeMem: GiB };
  for (const v of [undefined, "", "1", "false"]) {
    if (v === undefined) delete process.env.MNM_HEADROOM; else process.env.MNM_HEADROOM = v;
    assert.deepEqual(canAdmit(full), { ok: false, reason: "memory" }, `MNM_HEADROOM=${v}`);
  }
  process.env.MNM_HEADROOM = "0";
  assert.deepEqual(canAdmit(full), { ok: true, reason: "ok" });
  const b = budget({ totalMem: 20e9, cores: 8 });
  assert.deepEqual([b.cpu, b.mem, b.minFree, Math.round(b.maxCpu * 1e9) / 1e9], [0.4, 2e9, 5e9, 0.8]);
}));
