// P7: with questions to the user switched off, nobody asks, checks or plans one, and the Questioner still does his work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, B, brief, build, council, pref } from "./helper.mjs";

const LEAD = { goal: "g", size: "normal", checks: [], missing: [], menu: "" };
// "When config.ask is false, B.lead and B.advise omit USER_PREFS"
test("P7 the Lead only hears how to ask the user when somebody may be asked", () => {
  for (const [name, on, off] of [["lead", B.lead(LEAD), B.lead({ ...LEAD, ask: false })], ["advise", B.advise({ goal: "g" }), B.advise({ goal: "g", ask: false })]]) {
    // "usually none, at most 3; ONLY when only the user can decide (a preference, a taste, a priority, a trade-off, or feedback ...)"; "Each item has: context, question, choices"
    for (const word of [/\bquestions\b/, /\bcontext\b/, /\bchoices\b/, /usually none/i, /at most (?:3|three)/i, /\bonly\b/i, /prefer/i, /taste/i, /priority/i, /feedback/i]) assert.match(on, word, name);
    assert.doesNotMatch(off, /\bchoices\b/, `${name} without`);
    assert.ok(off.length < on.length);
  }
  // "(when `!ask` or `straight`, state "Nobody asks the user anything.")"; "The Questioner will question your draft with you before anything is built."
  const off = B.lead({ ...LEAD, ask: false }), straight = B.lead({ ...LEAD, straight: true });
  for (const text of [off, straight]) { assert.match(text, /Nobody asks the user anything\./); assert.doesNotMatch(text, /\bchoices\b/); }
  assert.match(B.lead(LEAD), /The Questioner will question your draft with you before anything is built\./);
  for (const text of [B.lead(LEAD), off, straight]) assert.doesNotMatch(text, /talking with the user/);
});

// "neither vet questions nor askUser runs, zero question events are emitted, and examine still runs on the Lead whenever council.debate is true"
for (const [mode, run] of [["plan", council], ["build", build]]) {
  test(`P7 in ${mode} mode a Lead who wants to ask anyway gets nowhere, and is questioned all the same`, async () => {
    let called = 0;
    const title = "Which look do you like better?";
    const r = await run({}, { questions: [pref(title)], answers: { [title]: () => { called++; return "Calm"; } }, weak: "Nobody looked.", options: { ask: false } });
    assert.equal(called, 0);
    assert.deepEqual(asked(r, null), []);
    assert.deepEqual(r.names.filter((n) => /^vet/.test(n)), []);
    assert.doesNotMatch(brief(r, "lead"), /\bchoices\b/, "the setting reaches the Lead's brief");
    assert.match(brief(r, "settle"), /Nobody looked\./);
    assert.ok(brief(r, "examine 1").includes("You work like Socrates."));
    assert.doesNotMatch(brief(r, "settle"), /Which look do you like better/, "a question nobody was asked is no open point either");
  });
}
