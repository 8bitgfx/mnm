import assert from "node:assert/strict";
import { test } from "node:test";
import { asks, swarm } from "../../swarm/test/fake-swarm.mjs";
import { firstSentence, lead, twoParts } from "./helper.mjs";

const decided = (dir, text, o = {}) => ({ decision: "The new index did not help. Keep the old one.", why: "It was slower.", claims: [{ text, how: "ran it" }], rejected: [], unsure: [], next: [], worktree: dir, ...o });
const says = (state) => () => ({ verdicts: [{ n: 1, state, how: "tried it" }] });
const simple = (answer) => ({ answer, why: ["It was slower."], sure: "Somebody checked it." });
const one = (events, type) => { const all = events.filter((e) => e.type === type); assert.equal(all.length, 1, `${type} once`); return all[0]; };
const plan = { config: { mode: "plan", simple: true } };

// "In a live plan-mode run with stand-ins (simple: true) that has askedStatus 'failed' ..., a suggestive ... bestLead, and partial-result notes (including a 'less' helper experiment),
// the Explainer brief contains both ..., the logged simple event and end.plain open with the two-part non-spin first sentence, and out.answer preserves askedStatus and bestLead."
test("P5 a partial result of an experiment and the lead reach the Explainer, and the failure and the lead open what the user reads", async () => {
  const more = { askedStatus: "failed", bestLead: lead() };
  const { out, t3, events } = await swarm({
    questioner: asks([]), lead: ({ dir }) => decided(dir, "A"), referee: says("broken"), "referee again": says("held"),
    settle: ({ dir }) => ({ ...decided(dir, "B", more), rulings: [], tests: [{ ask: "Is it quicker on big files?", steps: ["Run it"], against: "It is slower" }] }),
    "try 1": ({ dir }) => ({ result: "less", weight: "solid", found: "8 percent quicker where 10 was hoped", worktree: dir }),
    explain: () => simple("The new index did not help."),
  }, {}, { ...plan, replay: true });
  assert.ok(out.notes.some((n) => n.includes("8 percent quicker where 10 was hoped")), out.notes.join());
  const brief = t3.seen.find((s) => s.name === "explain").brief;
  for (const part of ["8 percent quicker where 10 was hoped", lead().finding, lead().effect, lead().scope, lead().verifyNext]) assert.ok(brief.includes(part), `the Explainer never saw: ${part}`);
  assert.match(brief, /"askedStatus":\s*"failed"/);
  assert.equal(out.answer.askedStatus, "failed"); assert.deepEqual(out.answer.bestLead, lead());
  const said = one(events, "simple"), end = one(events, "end");
  twoParts(said.answer, "The new index did not help");
  twoParts(said.plain, "The new index did not help");
  assert.equal(said.askedStatus, "failed"); assert.deepEqual(said.bestLead, lead());
  assert.ok(end.plain.startsWith(firstSentence(said.answer)), end.plain);
  assert.equal(end.answer.askedStatus, "failed"); assert.deepEqual(end.answer.bestLead, lead());
});

// Contract: "put any caveat after leadLine (... ok ? ' Not everything is confirmed yet.' : ' Part of this did not hold.')"
test("P5 a warning about the answer comes after the two-part sentence, not before it", async () => {
  const run = (state, askedStatus, strength) => {
    const full = ({ dir }) => decided(dir, "A", { askedStatus, bestLead: lead({ strength }) });
    return swarm({ questioner: asks([]), lead: full, settle: (c) => ({ ...full(c), rulings: [] }), referee: says(state), explain: () => simple("The new index did not help.") }, {}, plan);
  };
  for (const [state, status, strength, caveat] of [["unclear", "mixed", "established", "Not everything is confirmed yet."], ["broken", "failed", "suggestive", "Part of this did not hold."]]) {
    const { out, events } = await run(state, status, strength), { plain } = one(events, "end");
    assert.equal(out.ok, state !== "broken");
    twoParts(plain, "The new index did not help", lead({ strength }));
    assert.ok(plain.indexOf(caveat) >= firstSentence(plain).length, plain);
  }
  // "otherwise keep existing prefix order", and a thin lead stays in the answer only
  const thin = await run("unclear", "failed", "thin");
  assert.equal(one(thin.events, "end").plain, "Not everything is confirmed yet. The new index did not help.");
  assert.deepEqual(thin.out.answer.bestLead, lead({ strength: "thin" }));
});

// Contract: "simple?.answer ?? withLead(d.decision, d.askedStatus, d.bestLead)"
test("P5 without an Explainer the decision itself says both, and the stored decision keeps its words", async () => {
  const { out, events } = await swarm({ questioner: asks([]), lead: ({ dir }) => decided(dir, "A", { askedStatus: "failed", bestLead: lead() }), referee: says("held"), explain: () => { throw new Error("gone"); } }, {}, plan);
  twoParts(events.findLast((e) => e.type === "end").plain, "The new index did not help");
  assert.equal(out.answer.decision, "The new index did not help. Keep the old one.");
});

// Contract, Prompts: DECISION and explain name askedStatus and bestLead with all their values
test("P5 the Lead and the Explainer are asked for the status, the lead, its grade and the next check", async () => {
  const B = await import("../../swarm/mnm/briefs.mjs");
  const briefs = { advise: B.advise({ goal: "g", left: [] }), redecide: B.redecide({ points: [], broken: [], changed: [], claims: [] }), explain: B.explain("g", {}) };
  for (const [name, text] of Object.entries(briefs)) for (const word of ["askedStatus", "bestLead", "mixed", "failed", "suggestive", "established"]) assert.ok(text.includes(word), `${name} doesn't say ${word}`);
  for (const name of ["advise", "redecide"]) for (const word of ["finding", "scope", "effect", "strength", "verifyNext", "supported", "thin"]) assert.ok(briefs[name].includes(word), `${name} doesn't say ${word}`);
});
