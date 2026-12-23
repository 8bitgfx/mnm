// Who is missing for a run, and that the sentence names the role and the real number.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lacking } from "../mnm/models/able.mjs";
import { DEFAULTS, merge } from "../mnm/basics/config.mjs";
import { model } from "./helpers.mjs";

const roles = { council: ["claude-*"], reviewer: ["claude-*"], manager: ["gpt-*"], worker: ["gemini-*"] };
const say = (left, over = {}) => {
  const all = [model("c:claude-opus-5-5", left.claude ?? 90), model("o:gpt-5.6-sol", left.gpt ?? 90), model("g:gemini-4-neon", left.gemini ?? 90)];
  return lacking({ config: merge(DEFAULTS, { roles, mode: "build", ...over }), models: all.filter((m) => m.quota.left > 0), all });
};

test("says which role has nobody with enough left, with the number from the settings", () => {
  assert.equal(say({}), null);
  assert.equal(say({ claude: 29 }), "No AI for the council has enough of its limit left (it needs 30%). Switch on another one in Settings, or wait until the limit resets.");
  assert.match(say({ claude: 29 }, { quotaFloor: { council: 40 } }), /needs 40%/);
  assert.match(say({ gpt: 19 }), /No AI for the strong workers .*needs 20%/);
  assert.match(say({ claude: 0 }), /the council has enough/, "a provider at its limit is short, not switched off");
});

test("only stops what can't start: workers wait for a limit by themselves", () => {
  assert.equal(say({ gemini: 2 }), null);
  assert.equal(say({ gpt: 2 }, { mode: "plan", ask: false, size: "small", effort: { council: "high" } }), null, "no strong worker at work in a small plan");
});

test("somebody switched off is another story than a limit", () => {
  assert.match(say({}, { providers: { g: false } }), /^No AI for the workers is switched on/);
  assert.equal(say({}, { providers: { g: false }, mode: "plan" }), null, "nothing gets built");
});

test("AIs picked by hand work until nothing is left, and the message is about those", () => {
  assert.equal(say({ claude: 3 }, { only: ["claude-*"] }), null);
  assert.match(say({ claude: 0 }, { only: ["claude-*"] }), /^The AIs picked for this job have used up their limit/);
  assert.match(say({}, { only: ["nobody"] }), /^None of the AIs picked/);
});
