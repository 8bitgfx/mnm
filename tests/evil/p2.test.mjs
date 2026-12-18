// P2: the Lead's draft is questioned on every size, for at most 8 answers, in everyday words, and what that lays open has to be settled.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, B, brief, build, council, fake, steps } from "./helper.mjs";

const turns = (r, who) => r.names.filter((n) => new RegExp(`^${who} \\d+$`).test(n));

// "The Questioner examines the Lead's draft on small, normal, and large jobs whenever council.debate is true", "enforces sayShorter on long or
// code-jargon questions, and feeds any laid-open weak point into settle"
test("P2 a small plan is questioned too, and a question full of code names never reaches the Lead", async () => {
  const odd = "Why does finish_all.py run before repair_region()?";
  let heard = "";
  const r = await council({
    "examine 1": () => ({ question: odd }),
    "examine 1 shorter": () => ({ question: "Why does the last step run first?", where: "finish_all.py:5" }),
    "answer 1": () => ({ answer: "I assumed that it has to." }),
    "examine 2": ({ brief }) => { heard = brief; return { weak: "Nobody tried the other order." }; },
  }, { size: "small", options: { ask: false } });
  assert.equal(r.out.ok, true, JSON.stringify(r.out));
  assert.match(brief(r, "answer 1"), /Why does the last step run first\?/);
  assert.match(brief(r, "answer 1"), /finish_all\.py:5/, "where he looked goes along");
  assert.match(heard, /I assumed that it has to\./);
  assert.ok(r.t3.seen.filter((s) => s.name.startsWith("answer")).every((s) => !s.brief.includes(odd)));
  assert.match(brief(r, "settle"), /Nobody tried the other order\./);
  // "Plan mode: ["plan", ...(config.council.debate ? ["questions"] : []), "review"]" and "No upfront phase("questions", ...) before plan"
  assert.deepEqual(steps(r), ["plan", "questions", "review"]);
  assert.equal(r.events.find((e) => e.type === "phase").phase, "plan");
});

// "... (and into reviewer briefs if the Lead disputes it)"
test("P2 a small build is questioned too, and what the Lead keeps against him is shown to the reviewer", async () => {
  const weak = "Nobody knows who adds numbers.";
  const r = await build({
    settle: () => ({ summary: "Adds numbers.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: [{ id: "core", title: "Core", goal: "add", manager: "", tasks: [fake.task("add")] }], rulings: [{ n: 1, stance: "dispute", text: "Everybody does." }] }),
  }, { size: "small", weak, whole: true, options: { ask: false } });
  assert.equal(r.out.ok, true, JSON.stringify(r.out));
  assert.ok(brief(r, "settle").includes(weak));
  assert.ok(brief(r, "reviewer").includes(weak), "the reviewer hears of it");
  assert.match(brief(r, "reviewer"), /Everybody does\./);
});

// "stops at most after 8 Lead turns (TURNS.lead)"; "`last` ends questioning and asks only for `weak` if laid open"
test("P2 he never goes on for ever on a large job: 8 answers, and the last word still counts", async () => {
  let n = 0;
  const r = await build({ examine: ({ name }) => ({ question: `What is thing ${++n}?`, ...(name === "examine 9" && { weak: "It was never counted." }) }) }, { size: "large", options: { ask: false } });
  assert.deepEqual(turns(r, "answer"), Array.from({ length: 8 }, (_, i) => `answer ${i + 1}`));
  assert.deepEqual(turns(r, "examine"), Array.from({ length: 9 }, (_, i) => `examine ${i + 1}`));
  assert.match(brief(r, "settle"), /It was never counted\./);
  const last = B.why({ answer: "Because.", last: true }), next = B.why({ answer: "Because.", last: false });
  assert.match(last, /\bweak\b/); assert.match(next, /\bquestion\b/); assert.notEqual(last, next);
  for (const x of [last, next]) assert.doesNotMatch(x, /\bchoices\b/, "no user `choices` / `taps`");
});

// "whenever council.debate is true (unless straight is true)"
test("P2 nobody is questioned when the debate is off or the job goes straight to building", async () => {
  const off = await council({}, { weak: "Never said.", options: { ask: false, council: { debate: false } } });
  assert.deepEqual([...turns(off, "examine"), ...asked(off, null)], []);
  assert.deepEqual(steps(off), ["plan", "review"]);
  const straight = await build({}, { weak: "Never said.", options: { straight: true } });
  assert.deepEqual([...turns(straight, "examine"), ...asked(straight, null)], []);
  assert.ok(!straight.names.includes("vet questions"));
  assert.ok(!steps(straight).includes("questions"));
});
