// P8: what happens when the user leaves it to the team, doesn't answer, or isn't there.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, brief, build, council, DECIDE, pref } from "./helper.mjs";

const t = ["Which look do you like better?", "What should visitors see first?", "Which colour feels right?"], questions = t.map((x) => pref(x));
/** Answers with `first` to the first question, and counts who was asked what. */
const answering = (first) => { const heard = []; return { heard, answers: Object.fromEntries(t.map((x, i) => [x, () => { heard.push(x); return i ? "Calm" : first; }])) }; };

// "When config.ask is true and the user answers 'You decide' or times out on preference question 1 (and config.away is false), remaining preference questions are skipped"
test("P8 'You decide' ends the questions", async () => {
  const { heard, answers } = answering(DECIDE), r = await council({}, { questions, answers });
  assert.equal(r.out.ok, true, JSON.stringify(r.out));
  assert.deepEqual(heard, [t[0]]);
  assert.deepEqual(asked(r, null).map((e) => [e.title, e.state, e.choice, e.unanswered]), [[t[0], "open", undefined, undefined], [t[0], "answered", DECIDE, undefined]]);
});

test("P8 no answer ends them too, and the team has to say what it took for granted", async () => {
  const { heard, answers } = answering(null), r = await build({}, { questions, answers });
  assert.deepEqual(heard, [t[0]]);
  assert.deepEqual(asked(r, "answered").map((e) => [e.title, e.choice, e.unanswered]), [[t[0], DECIDE, true]]);
  assert.ok(brief(r, "settle").includes(t[0]));
  assert.ok(!brief(r, "settle").includes(t[2]), "nobody was asked that");
});

// "when config.away is true, every approved preference question is logged as `unanswered: true` without waiting and passed to settle and unheard"
test("P8 with nobody there every question is written down, none is waited for, and the Lead settles them all", async () => {
  const { heard, answers } = answering("Calm"), r = await council({}, { questions, answers, options: { away: true }, replay: true });
  assert.equal(r.out.ok, true, JSON.stringify(r.out));
  assert.deepEqual(heard, []);
  assert.deepEqual(asked(r, null).map((e) => [e.title, e.state, e.unanswered, e.who]), t.map((x) => [x, "answered", true, "Lead"]));
  for (const x of t) assert.ok(brief(r, "settle").includes(x), x);
});
