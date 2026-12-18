import assert from "node:assert/strict";
import { test } from "node:test";
import { carried } from "../../swarm/mnm/carry.mjs";
import * as E from "../../swarm/mnm/entries.mjs";
import { look, result } from "../../swarm/mnm/follow.mjs";
import { note } from "../../swarm/mnm/runs.mjs";
import { outcome } from "../../swarm/mnm/wake.mjs";
import { lead, ownHome, twoParts } from "./helper.mjs";

ownHome();
let n = 0;
const PARTIAL = "8 percent quicker where 10 was hoped";
const decided = (o = {}) => ({ decision: "The new index did not help. Keep the old one.", why: "It was slower.", claims: [], rejected: [], unsure: [], next: [], ...o });
const ended = (end) => { const run = `evil-${++n}`; note(run, { type: "start", goal: "Make the page quick" }); note(run, { type: "end", ok: true, notes: [PARTIAL], unproven: [], ...end }); return run; };
/** From where the decision starts. */
const from = (text) => { const at = text.indexOf("The new index did not help"); assert.ok(at >= 0, text); return text.slice(at); };

// "without a simple event both result and outcome still lead with the two-part non-spin first sentence when askedStatus is failed/mixed with a suggestive or established lead", "preserve bestLead and notes"
test("P10 what an agent reads says the failure and the lead in one sentence, and drops no partial result, short or full", () => {
  for (const [askedStatus, strength] of [["failed", "suggestive"], ["mixed", "established"]]) {
    const l = lead({ strength }), run = ended({ answer: decided({ askedStatus, bestLead: l }) });
    for (const text of [result(run), result(run, true)]) {
      twoParts(from(text), "The new index did not help", l);
      assert.ok(text.includes(PARTIAL), "the partial result is missing"); assert.match(text, /Promising lead/i);
    }
    twoParts(outcome(run), "The new index did not help", l);
  }
});

// Contract, wake.mjs: "place 'Part of it did not hold.' after said instead of before it" only with such a lead
test("P10 the message that ends a run opens with the failure and the lead; the warning comes after, and before as ever without one", () => {
  const ok = false, warn = "Part of it did not hold.";
  const both = outcome(ended({ ok, answer: decided({ askedStatus: "failed", bestLead: lead() }) }));
  twoParts(both, "The new index did not help"); assert.ok(both.indexOf(warn) > both.indexOf(lead().verifyNext), both);
  for (const o of [{}, { askedStatus: "failed", bestLead: lead({ strength: "thin" }) }, { askedStatus: "supported", bestLead: lead() }]) {
    assert.equal(outcome(ended({ ok, answer: decided(o) })), `${warn} The new index did not help. Keep the old one.`);
  }
});

// Contract: a Promising lead is displayed "when a.bestLead is present", but a thin one never in the headline
test("P10 a thin lead is told, but not in the decision, and an old run reads as it did", () => {
  const thin = result(ended({ answer: decided({ askedStatus: "failed", bestLead: lead({ strength: "thin" }) }) }));
  assert.match(thin, /The new index did not help\. Keep the old one\./); assert.ok(thin.includes(lead().finding));
  const old = result(ended({ notes: [], answer: decided() }));
  assert.match(old, /The new index did not help\. Keep the old one\./); assert.doesNotMatch(old, /Promising lead|\nNotes\n|undefined/i);
});

// Contract: entries.mjs answer "include a.askedStatus and a.bestLead (if present) in full text"; carry.mjs carried "include a.bestLead (if present) and end.notes (if present)"
test("P10 the notebook and the run that goes on from this one get the lead, its grade, its next check and the notes", () => {
  const answer = decided({ askedStatus: "mixed", bestLead: lead({ effect: "from 4.2 to 2.1 seconds" }) });
  const { full } = E.answer({ goal: "g", answer, unproven: [], ok: true, sure: true });
  const run = ended({ answer }), next = carried(run, look(run));
  for (const part of [lead().finding, lead().strength, lead().verifyNext]) for (const [who, text] of Object.entries({ notebook: full, next })) assert.ok(text.includes(part), `${who} lost: ${part}`);
  assert.match(full, /mixed/); assert.ok(next.includes(PARTIAL), "the next run lost the notes");
  const build = ended({ summary: "Built, but slower." });
  assert.ok(carried(build, look(build)).includes(PARTIAL), "the next run lost a build's notes");
  const bare = decided(), old = { start: { goal: "g" }, end: { ok: true, answer: bare } };
  for (const text of [E.answer({ goal: "g", answer: bare, unproven: [], ok: true, sure: true }).full, carried("evil-none", old)]) assert.doesNotMatch(text, /undefined|null|\[object/);
});
