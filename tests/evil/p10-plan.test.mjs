// P10: the Wildcard in a question to the council, with stand-ins for every AI.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { swarm, write } from "../../swarm/test/fake-swarm.mjs";
import { BOLD, read, turns } from "./help.mjs";

const answer = (dir, o = {}) => ({ worktree: dir, decision: "Use A.", why: "It is faster.", claims: [{ text: "A is fast", how: "ran it" }], rejected: [{ option: "B", why: "slow" }], unsure: [], next: ["Switch to A"], ...o });
const lead = ({ dir }) => answer(dir), referee = () => ({ verdicts: [{ n: 1, state: "held", how: "tried it" }] });
const plan = { config: { mode: "plan" } }, ask = { "Round?": "You decide" };
const fromWild = (events) => events.filter((e) => e.type === "debate" && e.from === "Wildcard");

test("P10 the bold alternative comes from another maker at medium reasoning, and the Lead has to rule on it", async () => {
  let asked = "", calls = 0;
  const { out, t3, names, events } = await swarm({
    lead, referee,
    wildcard: ({ dir }) => { calls++; write(dir, "mnm-proof/bold.mjs", "console.log('forty times');\n"); return { ...BOLD, worktree: dir }; },
    settle: ({ dir, brief }) => { asked = brief; return answer(dir, { decision: "Use the table.", rulings: [{ n: 1, stance: "agree", text: "The table wins." }] }); },
  }, ask, { ...plan, replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  // "Wildcard is cast by default (1 turn at medium reasoning, preferring another family than Lead)"
  assert.deepEqual([turns(names), calls], [["wildcard"], 1]);
  assert.ok(events.find((e) => e.type === "start").team.includes("Wildcard"));
  const of = (name) => t3.seen.find((s) => s.name === name);
  assert.equal(of("lead").model.instanceId, "claude"); assert.equal(of("wildcard").model.model, "gemini-4-neon");
  assert.equal(of("wildcard").model.options?.[0].value, "medium");
  // "presents the goal, user answers, Lead's draft decision (JSON.stringify(draft)), WILDCARD_PROMPT"
  for (const text of ["Add numbers", '"decision":"Use A."', read("swarm/mnm/wildcard.md").trim()]) assert.ok(of("wildcard").brief.includes(text), `the brief has: ${text.slice(0, 60)}`);
  // "its bold proposal reaches the Lead's settle/redecide step with a debate event from 'Wildcard' to 'Lead'"
  for (const text of Object.values(BOLD)) assert.ok(asked.includes(text), `the Lead hears: ${text}`);
  const said = fromWild(events);
  assert.deepEqual(said.map((e) => [e.to, e.stance, e.about]), [["Lead", "refine", "a bold alternative"]]);
  assert.ok(said[0].text.includes(BOLD.idea)); assert.ok(said[0].plain);
  assert.ok(events.some((e) => e.type === "debate" && e.from === "Lead" && e.to === "Wildcard" && e.text === "The table wins."), "the ruling is told");
  assert.equal(out.answer.decision, "Use the table.");
  // "If `w?.value?.worktree`, adds it to `theirs` so `keepScripts` keeps any `mnm-proof/` script"
  assert.ok(out.answer.proof && fs.existsSync(path.join(out.answer.proof, "bold.mjs")));
});

test("P10 who passes, says only spaces, or breaks down costs the Lead no second round", async () => {
  // "passing (empty idea) triggers no extra settle round", "If !hasIdea(w?.value) (passed or failed): returns [] and does NOT trigger settle"
  for (const [how, wildcard] of Object.entries({ passes: () => ({}), spaces: () => ({ ...BOLD, idea: " \n " }), "breaks down": () => { throw new Error("boom"); } })) {
    const { out, names, events } = await swarm({ lead, referee, wildcard, settle: () => { throw new Error("nobody should ask the Lead again"); } }, ask, plan);
    assert.equal(out.ok, true, `${how}: ${JSON.stringify(out)}`);
    assert.equal(out.answer.decision, "Use A.", how);
    assert.deepEqual(turns(names), ["wildcard"], how);
    assert.deepEqual([names.some((n) => n.startsWith("settle")), fromWild(events).length], [false, 0], how);
  }
});

test("P10 switched off, the Wildcard doesn't come at all", async () => {
  // "wildcard: false skips Wildcard completely (0 turns)"
  const { out, names, events } = await swarm({ lead, referee, wildcard: () => BOLD }, ask, { ...plan, options: { wildcard: false } });
  assert.equal(out.ok, true, JSON.stringify(out));
  const start = events.find((e) => e.type === "start");
  assert.deepEqual([turns(names), start.team.includes("Wildcard"), start.team.includes("Lead")], [[], false, true]);
  assert.ok(!events.some((e) => [e.who, e.from].includes("Wildcard")), "nor does the log speak of one");
});
