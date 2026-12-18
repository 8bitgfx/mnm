// P4: no question reaches the user before another AI and plain code have both let it through.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, B, build, council, decode, fake, pref, Shape, step } from "./helper.mjs";

const titles = (r) => asked(r).map((e) => e.title);

// "keeps ONLY candidates whose verdict has `keep === true`"; "from another model family when available"; "(in Shape.Plan and Shape.Decision, not
// Shape.Settled or Shape.Final)"; "passes through BOTH ... before askUser can be called"
test("P4 a question somebody else turned down, or said nothing about, is never asked", async () => {
  const [good, no, forgotten] = ["Which look do you like better?", "Which of the two ways is quicker?", "Should the page greet people by name?"];
  let before;
  const r = await council({
    "vet questions": () => {
      before = fake.lastRun().filter((e) => e.type === "question").length;
      return { verdicts: [{ n: 0, keep: true, reason: "x" }, { n: -1, keep: true, reason: "x" }, { n: 99, keep: true, reason: "x" }, { n: 2, keep: false, reason: "The team can measure that." }, { n: 1, keep: true, reason: "Taste." }] };
    },
  }, { questions: [pref(good), pref(no), pref(forgotten)], answers: { [good]: "Calm", [no]: "Calm", [forgotten]: "Calm" }, replay: true });
  assert.equal(r.out.ok, true, JSON.stringify(r.out));
  assert.deepEqual(titles(r), [good]);
  assert.equal(before, 0, "the check comes first");
  const vet = step(r, "vet questions"), lead = step(r, "lead");
  assert.notEqual(vet.model.instanceId, lead.model.instanceId, "another AI than the one who wants to ask");
  assert.equal(vet.thread, "vet questions", "with a fresh head");
  for (const text of [good, no, forgotten, "Use A.", "Add numbers"]) assert.ok(vet.brief.includes(text), text);
  // The Lead's settled answer (our stand-in repeats its questions there) opens no second round.
  assert.ok(r.names.includes("settle"));
  assert.equal(r.names.filter((n) => n.startsWith("vet questions")).length, 1);
});

// "applying vetted context ?? orig.context, question ?? orig.question, choices ?? orig.choices" and then "Filters surviving candidates with
// B.checkUserQuestion(q) === null. Any rejected item is dropped and NEVER reaches askUser."
test("P4 a yes from the other AI doesn't help a question that plain code turns down, and the better wording is what is asked", async () => {
  const why = "Why do you want a page at all?", better = { context: "The page can be calm or loud. Visitors see that first.", question: "Which feeling fits you best?", choices: ["Quiet", "Loud"] };
  const r = await council({
    "vet questions": () => ({ verdicts: [{ n: 1, keep: true, reason: "ok" }, { n: 2, keep: true, reason: "ok", question: "Is conf >= 0.35 what you like?" }, { n: 3, keep: true, reason: "clearer", ...better }] }),
  }, { questions: [pref(why), pref("How picky should it be?"), { context: "See page.tsx", question: "theme_mode: dark or light?" }], answers: { [better.question]: "Loud" } });
  assert.deepEqual(asked(r).map((e) => [e.title, e.context, e.choices.slice(0, 2)]), [[better.question, better.context, better.choices]]);
  const all = JSON.stringify(asked(r, null));
  for (const bad of [why, "0.35", "theme_mode", "page.tsx"]) assert.ok(!all.includes(bad), bad);
});

// "If no model is available or the turn fails, falls through to Layer 2 with the normalized candidates."
test("P4 when the check itself breaks, plain code still stands between the team and the user", async () => {
  const good = "Which look do you like better?";
  const r = await build({ "vet questions": () => { throw new Error("no answer"); } }, {
    questions: [pref("What do you believe people want?"), pref(good), pref("Dark or light?", { context: "" })], answers: { [good]: "Bold" },
  });
  assert.ok(r.names.includes("vet questions"));
  assert.deepEqual(titles(r), [good]);
});

// The shapes: "Do NOT add `questions` to `Settled` or `Final`", "Ask ... (no `choices`)", and `Vetted`.
test("P4 only a first draft can carry questions for the user, each with its context", () => {
  const plan = { summary: "s", contract: "c", acceptance: [], lanes: [] }, decision = { decision: "d", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: "/w" };
  const questions = [pref("Which look do you like better?")];
  assert.deepEqual(decode(Shape.Plan, { ...plan, questions }).questions, questions);
  assert.deepEqual(decode(Shape.Decision, { ...decision, questions }).questions, questions);
  assert.equal(decode(Shape.Plan, plan).questions, undefined);
  assert.equal(decode(Shape.Settled, { ...plan, rulings: [], questions }).questions, undefined);
  assert.equal(decode(Shape.Final, { ...decision, rulings: [], questions }).questions, undefined);
  assert.throws(() => decode(Shape.Plan, { ...plan, questions: [{ question: "No context?" }] }));
  assert.equal(decode(Shape.Ask, { question: "Is it?", choices: ["Yes"] }).choices, undefined);
  assert.ok(Shape.Vetted, "there is a shape for the verdicts");
  assert.equal(decode(Shape.Vetted, { verdicts: [{ n: 1, keep: false, reason: "r" }] }).verdicts[0].keep, false);
  assert.throws(() => decode(Shape.Vetted, { verdicts: [{ n: 1, keep: "yes", reason: "r" }] }));
  assert.throws(() => decode(Shape.Vetted, { verdicts: [{ n: 1, keep: true }] }));
  // "it decides whether ONLY the user can answer it"; "For each numbered candidate question"
  const text = B.vetUserQuestions({ goal: "Make it nice", summary: "A calm page", questions: [pref("Dark or light?"), pref("Big or small?")] });
  for (const word of ["Make it nice", "A calm page", "Dark or light?", "Big or small?", questions[0].context]) assert.ok(text.includes(word), word);
  for (const word of [/\bonly\b/i, /keep/, /reason/, /context/, /prefer|taste/i]) assert.match(text, word);
  assert.ok(text.indexOf("Dark or light?") < text.indexOf("Big or small?"), "in the order the numbers stand for");
});
