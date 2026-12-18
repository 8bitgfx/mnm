import assert from "node:assert/strict";
import { test } from "node:test";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { lead, twoParts } from "./helper.mjs";

const simple = (answer, o = {}) => () => ({ answer, why: ["w"], sure: "s", ...o });
const on = { config: { simple: true, review: false, harshTests: false } }; // without a review the run has a note of its own: "Review is turned off..."
const endOf = (events) => events.findLast((e) => e.type === "end");

// "the Explainer brief receives end.notes ..., and when ok is false, end.plain preserves simple.answer instead of overwriting it with a generic failure string"
test("P7 a build that fails keeps the Explainer's words, and the Explainer read its notes", async () => {
  const over = { work: ({ dir }) => ({ worktree: dir, summary: "no", blocked: "The disk is read-only" }) };
  const { out, t3, events } = await swarm({ ...over, explain: simple("Adding numbers does not work yet.") }, {}, on);
  assert.equal(out.ok, false);
  const brief = t3.seen.find((s) => s.name === "explain").brief;
  assert.ok(brief.includes("Review is turned off in your settings"), "the notes never reached the Explainer");
  assert.ok(endOf(events).plain.startsWith("Adding numbers does not work yet."), endOf(events).plain);
  // Without an Explainer there is nothing to keep, and the user still hears that it isn't finished.
  const alone = await swarm(over, {}, { config: { ...on.config, simple: false } });
  assert.match(endOf(alone.events).plain, /^Finished, but not everything works\./);
});

// Contract: "ok ? (needsLeadHeadline(...) ? `${simple.answer} ${done}` : `${done} ${simple?.answer ?? plan.summary}`)"
test("P7 a build that went well opens with the failure and the lead when there is one to tell, and as before when there isn't", async () => {
  const two = await swarm({ explain: simple("The new index did not help.", { askedStatus: "failed", bestLead: lead() }) }, {}, on);
  assert.equal(two.out.ok, true, JSON.stringify(two.out));
  twoParts(endOf(two.events).plain, "The new index did not help");
  assert.match(endOf(two.events).plain, /Done, (and|but) it /);
  const thin = await swarm({ explain: simple("The new index did not help.", { askedStatus: "failed", bestLead: lead({ strength: "thin" }) }) }, {}, on);
  assert.match(endOf(thin.events).plain, /^Done, (and|but) it [^.]*\. The new index did not help\.$/);
});

// "(and score when beatScore ran)"
test("P7 the Explainer reads the score and the near misses of a build that competed for one", async () => {
  const { write, script } = await import("../../swarm/test/fake-swarm.mjs");
  const set = (dir, n) => write(dir, "answer.json", JSON.stringify({ n }));
  const { out, t3 } = await swarm({
    lead: () => ({ ...script()({ name: "lead" }), measure: { command: "node ruler.mjs", better: "higher", files: ["ruler.mjs"], target: 40 } }),
    work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "ruler.mjs", "import fs from 'node:fs'; console.log(JSON.stringify({ valid: true, score: JSON.parse(fs.readFileSync('answer.json', 'utf8')).n }));\n"); set(dir, 5); return { worktree: dir, summary: "ruler works" }; },
    try: ({ name, dir }) => { set(dir, name.endsWith(".1") ? 40 : 39); return { worktree: dir, summary: name.endsWith(".1") ? "join both tables" : "sort the rows first" }; },
    explain: simple("It is quicker now."),
  }, {}, on);
  assert.equal(out.score?.after, 40, JSON.stringify(out));
  const { brief } = t3.seen.find((s) => s.name === "explain");
  assert.match(brief, /"before":\s*5\b/); assert.match(brief, /"after":\s*40\b/); assert.ok(brief.includes("sort the rows first"));
});

// Contract, idle handoff: "construct idleNotes and idleUnproven before calling simply(...), pass notes: idleNotes, unproven: idleUnproven"
test("P7 when there was nothing to build, the Explainer reads why and that only one AI looked", async () => {
  const { out, t3 } = await swarm({ lead: () => ({ summary: "It is there.", contract: "", acceptance: [], already: "src/a.js has exactly this", lanes: [] }), explain: simple("You have it already.") }, {}, on);
  const { brief } = t3.seen.find((s) => s.name === "explain");
  assert.equal(out.notes.length, 1); assert.equal(out.unproven.length, 1);
  for (const part of ["Nothing was built: src/a.js has exactly this", "Only the Lead looked whether there is anything to build."]) {
    assert.ok([...out.notes, ...out.unproven].includes(part)); assert.ok(brief.includes(part), `the Explainer never saw: ${part}`);
  }
});
