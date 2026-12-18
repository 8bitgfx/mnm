import assert from "node:assert/strict";
import { test } from "node:test";
import { fresh, load } from "./help.mjs";

// P4: "cooldownMs() defaults to 3000 and returns 0 when MNM_SLOT_COOLDOWN="0"". Contract: "non-empty, and parses to a finite number >= 0" is floored,
// "otherwise returns DEFAULT_COOLDOWN_MS".
test("P4 the cooldown setting takes zero and refuses nonsense", () => fresh({}, async () => {
  const { cooldownMs } = await load("slots");
  assert.equal(cooldownMs(), 3000);
  for (const [raw, ms] of [["0", 0], ["", 3000], ["abc", 3000], ["-5", 3000], ["Infinity", 3000], ["NaN", 3000], ["250.9", 250], ["0.4", 0], ["60000", 60000]]) {
    process.env.MNM_SLOT_COOLDOWN = raw;
    assert.equal(cooldownMs(), ms, `MNM_SLOT_COOLDOWN=${raw}`);
  }
}));

// P4: "with active >= 1, canAdmit rejects with reason "cooldown" while sinceLaunch < cooldown and admits once sinceLaunch >= cooldown"
test("P4 a second launch waits out the cooldown to the millisecond", () => fresh({}, async () => {
  const { canAdmit } = await load("slots");
  const why = (more) => canAdmit({ active: 1, limit: 4, cores: 8, headroom: true, totalMem: 64e9, freeMem: 64e9, ...more }).reason;
  assert.deepEqual([0, 2999, 3000, 3001, Infinity].map((sinceLaunch) => why({ sinceLaunch })), ["cooldown", "cooldown", "ok", "ok", "ok"], "the default is 3000");
  assert.equal(why({ sinceLaunch: 0, cooldown: 0 }), "ok");
  assert.equal(why({ sinceLaunch: 10, cooldown: 20, headroom: false }), "cooldown", "switching headroom off leaves the cooldown on");
  assert.equal(why({}), "ok", "no launch known means no cooldown");
  // Contract: "evaluated strictly in this order": slots, cooldown, cpu, memory.
  const all = { cores: 1, freeMem: 0, cooldown: 5, sinceLaunch: 0 };
  assert.deepEqual([why({ ...all, limit: 1 }), why(all), why({ ...all, sinceLaunch: 5 }), why({ ...all, sinceLaunch: 5, cores: 8 })], ["slots", "cooldown", "cpu", "memory"]);
}));
