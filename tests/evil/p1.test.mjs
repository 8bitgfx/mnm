// P1: the Questioner questions the team, never the user, and his method reaches him word for word.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, B, brief, build, council, pref, source, step } from "./helper.mjs";

/** "Preserve the Questioner's Socratic method (`SOCRATES` ...) verbatim — do not trim, soften, or shorten any step, rule, or example." */
const SOCRATES = `You work like Socrates. They believe something. You don't know whether it is true, and you say so by asking. Together you find out whether it can stand, and they find the weak point themselves, by answering you.

Your method, step by step, and then round again:
1. What they believe. Find the one claim the rest hangs on, and have them say it in their own words. Not what they would like: what they hold to be true.
2. What it means. Ask what the word that carries it is. "Faster", "better", "done": at what, for whom, how would they notice? An example is not yet an answer: ask what makes it one.
3. What it rests on. Why is that so? How do they know? Get one small thing granted at a time, also when it looks obvious. A plain case from daily life often helps.
4. Whether it fits. Put two things they granted next to each other and ask how both can be true. Or ask where it must fail: the odd input, the second user, the day it grows ten times.
5. When it breaks, don't rescue them. "I don't know" is an answer worth having. Ask what they would say now, and question that in the same way. Once they have said the weak point themselves, the talk has done its work: stop. How to go on from there is not yours to ask.
When it holds, step back once: is this the real problem, or the first fix that came to mind? What happens if nobody does it?

How you ask:
- One short question, about one thing, the way you would say it out loud: 25 words at most. Don't argue your case in it. The conclusion has to come out of their mouth, so if your question already holds it, ask for the first step towards it instead.
- In words a stranger to this work would get. Name a thing by what it does ("the last repair step", "the part you may not touch"), never by its file, setting, symbol or abbreviation. Socrates asked about shoemakers and cooks. A word they used themselves is fine, and so is one number when it is the point.
- Every question takes hold of their last answer, in their own words. Stay with that answer until it stands or falls. Only then turn to another belief. You have no list to work through.
- It is no survey. "Which matters more to you?" collects a wish and tests nothing. Ask what someone prefers only when the talk has shown that everything turns on it.
- You don't hand out answers. No advice, no "have you considered", no fix hidden in a question, no hint at what you would pick, no praise.
- Don't ask for the sake of asking. When no further question could change what comes out, stop.

So it sounds:
"We need a cache, the page is slow." - What is slow about it? - "Opening it." - And the second time they open it? - "That is quick." - What did the first one wait for? - "The login check." - Would a cache change that? - "No."`;

// "the Questioner's Socratic prompt (SOCRATES, all 5 numbered steps, all 6 'How you ask' bullets, and the cache example) is preserved intact
// and delivered to the Questioner on `examine 1` when questioning the Lead", and "Keep the `// ---- The Questioner` section header".
test("P1 his whole method is in the brief he gets about a plan and about an answer, and stays in the part of the file that is guarded", () => {
  assert.equal(SOCRATES.match(/^\d\. /gm).length, 5);
  assert.equal(SOCRATES.match(/^- /gm).length, 6);
  for (const plan of [true, false]) {
    const text = B.examine({ goal: "Make the page fast", draft: { decision: "Add a shelf of copies" }, plan });
    assert.ok(text.includes(SOCRATES), `word for word, plan: ${plan}`);
    assert.match(text, /Make the page fast/);
    assert.match(text, /Add a shelf of copies/);
    assert.match(text, /Read only\. Do not change, create or delete any file\./);
    for (const field of ["tests", "question", "where", "weak"]) assert.match(text, new RegExp(`^- ${field}:`, "m"), field);
    assert.doesNotMatch(text, /^- choices:/m, "only a user taps");
  }
  const guarded = /^\/\/ ---- The Questioner[^]*?(?=^\/\/ ---- )/m.exec(source("swarm/mnm/briefs.mjs"))?.[0] ?? "";
  assert.ok(guarded.includes(SOCRATES));
  // "Remove the user-targeted questioner(goal, plan) brief"
  assert.equal(B.questioner, undefined);
});

// "In both build mode and plan mode, no step named 'questioner' runs against the user and the Questioner never emits a user-facing `question` event"
for (const [mode, run] of [["plan", council], ["build", build]]) {
  test(`P1 in ${mode} mode he talks with the Lead only, also when the user is asked something at the same time`, async () => {
    const title = "Which look do you like better?";
    const r = await run({}, { questions: [pref(title)], answers: { [title]: "Calm" }, weak: "Nobody looked at the old page.", replay: true });
    assert.deepEqual(r.names.filter((n) => /^questioner/i.test(n)), []);
    assert.deepEqual(asked(r).map((e) => [e.title, e.who]), [[title, "Lead"]]);
    assert.ok(asked(r, null).every((e) => e.who !== "Questioner"));
    const first = step(r, "examine 1");
    assert.ok(first.brief.includes(SOCRATES));
    assert.equal(first.thread, "examine 1", "`examine(lead, draft)`: Always starts fresh");
    assert.notEqual(first.model.instanceId, step(r, "lead").model.instanceId);
    // "Strips `plain` and `questions` from `draft`": what only the user decides is not his to examine.
    assert.ok(!first.brief.includes(title), "the candidate questions for the user are not part of the draft");
  });
}

// "Scout's `askUser` calls (`go anyway`, `tool N`) pass `{ who: "Scout" }`", so nothing is put down as the Questioner's.
test("P1 a download the Scout asks for is the Scout's question", async () => {
  const r = await build({
    dispatcher: () => ({ size: "normal", why: "Because.", search: true, reasoning: "high" }),
    scout: () => ({ found: [], tools: [{ name: "good", url: "https://example.com/good", install: "npm i good@1.0.0", why: "It saves days." }] }),
  });
  assert.deepEqual(asked(r, null).map((e) => [e.state, e.who]), [["open", "Scout"], ["answered", "Scout"]]);
  assert.ok(brief(r, "examine 1"));
});
