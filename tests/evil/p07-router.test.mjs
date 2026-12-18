// P7: which model the Wildcard gets.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lacking } from "../../swarm/mnm/able.mjs";
import { NEEDS } from "../../swarm/mnm/benchmarks.mjs";
import { DEFAULTS, merge } from "../../swarm/mnm/config.mjs";
import { kindOf, rank } from "../../swarm/mnm/router.mjs";
import { model } from "../../swarm/test/helpers.mjs";
import { rng } from "./help.mjs";

const OPUS = model("c:claude-opus-5-5", 90), NEON = model("g:gemini-4-neon", 90), ASTRA = model("x:gpt-astra-6.3", 90), SONNET = model("c:claude-sonnet-5-5", 90), HYDROGEN = model("g:gemini-4-hydrogen", 90);
const go = (models, config = {}, o = {}) => rank({ role: "wildcard", models, config: merge(DEFAULTS, config), ...o });
const ids = (rows) => rows.map((r) => r.model);

test("P7 with nobody picked it is the council's best for this kind of work, of another maker than the Lead", () => {
  // "ranks role 'wildcard' using NEEDS.wildcard and WEIGHTS.wildcard, maps kindOf('wildcard') to 'council', falls back to config.roles.council when roles.wildcard is empty"
  assert.equal(kindOf("wildcard"), "council");
  assert.deepEqual(NEEDS.wildcard, { arenaHard: 3, intel: 2.5, eng: 2, code: 1.5, gpqa: 1 });
  const avoidFamilies = [OPUS.family];
  // "prefers a different family than Lead when avoidFamilies is set (picking gemini-4-neon ... when available alongside a Claude Lead)"
  assert.equal(go([OPUS, NEON, SONNET], {}, { avoidFamilies })[0].model, "gemini-4-neon");
  assert.deepEqual(new Set(ids(go([OPUS, NEON, SONNET, HYDROGEN]))), new Set(["claude-opus-5-5", "gemini-4-neon"]), "only the council's");
  // "never fails or invents a model when gemini-4-neon is absent"
  assert.equal(go([OPUS, ASTRA], {}, { avoidFamilies })[0].model, "gpt-astra-6.3");
  assert.deepEqual(ids(go([OPUS], {}, { avoidFamilies })), ["claude-opus-5-5"], "the Lead's own maker is better than nobody");
  assert.deepEqual(go([]), []);
  // "!config.roles.wildcard?.length": a config without the list at all
  const { wildcard: _, ...roles } = DEFAULTS.roles;
  assert.equal(rank({ role: "wildcard", models: [NEON], config: { ...DEFAULTS, roles } })[0].model, "gemini-4-neon");
  // "maps kindOf('wildcard') to 'council'", so the council's 30% of a limit is left alone
  assert.deepEqual(ids(go([OPUS, model("g:gemini-4-neon", 29)])), ["claude-opus-5-5"]);
});

test("P7 its own benchmarks count, not the council's", () => {
  // The council counts hallu 2 and arenaHard 1.5; NEEDS.wildcard has arenaHard 3 and no hallu. So the two must disagree here.
  const row = (name, arenaHard, hallu) => ({ name, m: Object.fromEntries(Object.entries({ intel: 60, eng: 60, gpqa: 0.8, arenaHard, hallu, costTask: 1, tps: 100 }).map(([k, v]) => [k, { "": v }])) });
  const aa = { claudeopus55: row("claude-opus-5-5", 1400, 9), gemini4neon: row("gemini-4-neon", 1500, 18), gptastra63: row("gpt-astra-6.3", 1300, 1) };
  const first = (role) => rank({ role, models: [OPUS, NEON, ASTRA], config: DEFAULTS, aa })[0];
  assert.equal(first("council").model, "gpt-astra-6.3");
  assert.equal(first("wildcard").model, "gemini-4-neon");
  // "keeping `need` defaulting to "wildcard" when asked === "wildcard" and `need` is omitted"
  assert.equal(first("wildcard").need, "wildcard");
});

test("P7 what the user picked wins, and whoever is switched off is never used", () => {
  // "honors pinned roles.wildcard and config.only (--models)"
  const all = [OPUS, NEON, ASTRA, SONNET, HYDROGEN];
  assert.deepEqual(ids(go(all, { roles: { wildcard: ["claude-sonnet-5-5"] } })), ["claude-sonnet-5-5"]);
  assert.deepEqual(ids(go(all, { only: ["gpt-astra-6.3"] })), ["gpt-astra-6.3"]);
  assert.deepEqual(ids(go(all, { only: ["gpt-astra-6.3"], roles: { wildcard: ["gemini-4-neon"] } })), ["gpt-astra-6.3"]);
  const r = rng(7);
  for (let i = 0; i < 300; i++) {
    const here = all.filter(() => r.bool()), off = all.filter(() => r.int(4) === 0).map((m) => r.pick([m.id, m.model])), providers = Object.fromEntries(["c", "g", "x"].filter(() => r.int(5) === 0).map((p) => [p, false]));
    const only = r.int(3) ? [] : [r.pick(all).model], config = { off, providers, only }, got = go(here, config), about = JSON.stringify({ here: here.map((m) => m.id), ...config });
    for (const m of got) assert.ok(here.some((h) => h.id === m.id) && !off.includes(m.id) && !off.includes(m.model) && providers[m.instanceId] !== false && (!only.length || only.includes(m.model)), `${m.id} of ${about}`);
    // "falls back to config.roles.council when roles.wildcard is empty": the same people, whatever their order
    assert.deepEqual(new Set(ids(got)), new Set(ids(rank({ role: "council", models: here, config: merge(DEFAULTS, config) }))), about);
  }
});

test("P7 a run is only held up when somebody was picked for it who can't be used", () => {
  // "include { role: "wildcard" } ONLY when config.wildcard !== false && !config.straight && (config.roles.wildcard?.length ?? 0) > 0"
  const all = [OPUS, SONNET, NEON], say = (o) => lacking({ config: merge(DEFAULTS, { mode: "build", ...o }), models: all, all });
  const nobody = { roles: { wildcard: ["gemini-9-nobody"] } };
  assert.equal(say({}), null);
  assert.match(say(nobody) ?? "", /the Wildcard/);
  assert.equal(say({ ...nobody, wildcard: false }), null);
  assert.equal(say({ ...nobody, straight: true }), null);
});
