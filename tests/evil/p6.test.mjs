// P6: at most three questions, each with its context, and an answer is an answer: it is written down and never questioned.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, brief, build, council, DECIDE, keepAll, Notes, OWN, pref } from "./helper.mjs";

// "capped at 3 (TURNS.user), emitted as question events with who: 'Lead', context, title, and choices [...up to 3 choices, 'In my own words', 'You decide']",
// "record answered choices as user decisions in the notebook, and NEVER trigger a follow-up AI turn questioning the user's answer",
// "Normalizes ... { context: trimmed, question: trimmed, choices: trimmed non-empty strings }"
test("P6 five wishes become three clear questions, and no AI asks on about the answers", async () => {
  const t = ["Which look do you like better?", "What should visitors see first?", "Which colour feels right?", "Round or square corners?", "Big or small letters?"], said = "Something my grandmother would enjoy 🐝";
  const r = await council({ "vet questions": keepAll(5) }, {
    questions: [
      pref(`  ${t[0]} `, { choices: [" Calm ", "", "  ", "Bold"] }), pref(t[1], { choices: ["A", "B", "C", "D", "E"] }),
      { question: t[2], context: "  The rest of the page is done. Only the colour is still open.  " }, pref(t[3]), pref(t[4]),
    ],
    answers: { [t[0]]: "Calm", [t[1]]: { choice: OWN, reason: said }, [t[2]]: { choice: OWN, reason: "Green" }, [t[3]]: "Calm", [t[4]]: "Calm" }, replay: true,
  });
  assert.equal(r.out.ok, true, JSON.stringify(r.out));
  const open = asked(r), done = asked(r, "answered");
  assert.deepEqual(open.map((e) => [e.title, e.choices]), [[t[0], ["Calm", "Bold", OWN, DECIDE]], [t[1], ["A", "B", "C", OWN, DECIDE]], [t[2], [OWN, DECIDE]]]);
  assert.deepEqual(open.map((e) => e.wait), ["question 1", "question 2", "question 3"]);
  for (const e of [...open, ...done]) { assert.equal(e.who, "Lead"); assert.ok(e.context && e.context === e.context.trim(), "trimmed, and there"); }
  for (const e of open) assert.ok(e.plain.includes(`${e.context} ${e.title}`), "whoever only reads the line gets the context first");
  assert.deepEqual(done.map((e) => e.choice), ["Calm", said, "Green"]);
  assert.ok(done.every((e) => !e.unanswered));
  // Only who has to act on the answer, or to judge by it, ever hears it.
  const heard = r.t3.seen.filter((s) => s.brief.includes(said)).map((s) => s.name);
  assert.ok(heard.includes("settle"), "the Lead hears it");
  assert.ok(heard.includes("referee again"), "passes askedUser.answers to `referee` on `again` rounds");
  assert.deepEqual(heard.filter((n) => !/^(settle|referee)/.test(n)), []);
  assert.equal(r.names.filter((n) => /^(questioner|vet)/.test(n)).length, 1);
  const kept = Notes.own(r.dir).filter((n) => n.kind === "decision" && n.by === "the user");
  assert.equal(kept.length, 3);
  for (const [what, title] of [["Calm", t[0]], [said, t[1]], ["Green", t[2]]]) assert.ok(kept.some((n) => n.text.includes(what) && n.text.includes(title) && n.proven), what);
});

// The same in a build, where "answers" and "changed" reach whoever settles the plan; next to the Questioner, who goes on with the Lead.
test("P6 in a build the answer changes the plan while the Questioner is busy with the Lead", async () => {
  const title = "Which look do you like better?", { context } = pref("");
  const r = await build({ "examine 1": () => ({ question: "What is it for?" }), "examine 2": () => ({ weak: "Nobody said what it is for." }) }, { questions: [pref(title)], answers: { [title]: "Bold" }, replay: true });
  assert.deepEqual(asked(r, null).map((e) => [e.state, e.who, e.context]), [["open", "Lead", context], ["answered", "Lead", context]]);
  assert.match(brief(r, "settle"), /Which look do you like better\? Bold/);
  assert.match(brief(r, "settle"), /Nobody said what it is for\./);
  assert.equal(r.names.filter((n) => /^examine/.test(n)).length, 2);
  assert.ok(!brief(r, "examine 2").includes("Bold"));
});
