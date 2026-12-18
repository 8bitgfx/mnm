// Hidden tests for P9: withLevel returns the same object when nothing is open and never mutates its input.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, LEVELS, merge, withLevel } from "../../swarm/mnm/config.mjs";

const deepFreeze = (obj) => {
  if (obj && typeof obj === "object") {
    Object.freeze(obj);
    for (const v of Object.values(obj)) deepFreeze(v);
  }
  return obj;
};

// Contract: "P9: withLevel returns the same object when council, manager and all worker values are set to something other than auto, and it never changes the config it is given."
test("P9 returns the exact same config reference when no effort field is auto or missing", () => {
  for (const lvl of Object.values(LEVELS)) {
    const cfg = merge(DEFAULTS, { effort: lvl });
    assert.equal(withLevel(cfg, "low"), cfg);
    assert.equal(withLevel(cfg, "max"), cfg);
  }
  const custom = merge(DEFAULTS, {
    effort: { council: "xhigh", manager: "low", worker: { easy: "low", medium: "low", hard: "low" } },
  });
  assert.equal(withLevel(custom, "high"), custom);
});

// Contract: "It never changes its argument."
test("P9 never mutates its input config for auto or partial-auto efforts", () => {
  const autoCfg = deepFreeze(structuredClone(merge(DEFAULTS, {})));
  const beforeAuto = JSON.stringify(autoCfg);
  const resAuto = withLevel(autoCfg, "low");
  assert.notEqual(resAuto, autoCfg);
  assert.equal(JSON.stringify(autoCfg), beforeAuto);

  const partialCfg = deepFreeze(structuredClone(merge(DEFAULTS, { effort: { council: "low" } })));
  const beforePartial = JSON.stringify(partialCfg);
  const resPartial = withLevel(partialCfg, "max");
  assert.notEqual(resPartial, partialCfg);
  assert.equal(JSON.stringify(partialCfg), beforePartial);
  assert.deepEqual(resPartial.effort, LEVELS.low);
});
