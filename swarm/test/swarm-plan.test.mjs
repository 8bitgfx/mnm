// Whole runs: questions, the debate and the plan.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { answerHim, checkUserQuestion, askIdea, sayShorter } from "../mnm/agents/briefs.mjs";
import { git, project, provider, script, sized, swarm, write } from "./fake-swarm.mjs";
import { note } from "../mnm/run/runs.mjs";

/** What each agent was told, by the name of its step. */
const told = (t3) => (name) => t3.seen.find((s) => s.name === name)?.brief;

test("vetted user preference questions reach the user with plain context and no follow-up interrogation", async () => {
  const ctx1 = "We can optimize reading or writing first, and your preference decides where the speedup goes.";
  const ctx2 = "Both rounding styles are easy to build, so your preference decides how numbers appear.";
  const questions = [
    { context: ctx1, question: "Faster for whom?", choices: ["Readers", "Writers"] },
    { context: ctx2, question: "Should totals round?", choices: ["Whole numbers", "Keep decimals"] },
  ];
  const { out, t3, events, names } = await swarm(sized("small", questions), {
    "Faster for whom?": "Readers",
    "Should totals round?": { choice: "In my own words", reason: "Whole numbers for totals only" },
  }, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  const brief = told(t3);
  assert.ok(!names.some((n) => n.startsWith("questioner")), "the Questioner never talks to the user");
  assert.match(brief("examine 1"), /You work like Socrates/, "small jobs still run Socratic questioning on the Lead");
  assert.notEqual(t3.seen.find((s) => s.name === "vet questions").model.instanceId, t3.seen.find((s) => s.name === "lead").model.instanceId);
  assert.equal(t3.seen.find((s) => s.name === "vet questions").thread, "dispatcher", "the Dispatcher knows the job already, so nobody new is hired");
  assert.ok(!events.some((e) => e.type === "thinking" && e.step === "vet questions"), "vetting creates no extra stage orb");
  assert.match(brief("settle"), /Faster for whom\? Readers/);
  assert.match(brief("settle"), /Should totals round\? Whole numbers for totals only/);
  assert.match(brief("reviewer"), /Faster for whom\? Readers/);
  const opens = events.filter((e) => e.type === "question" && e.state === "open");
  assert.deepEqual(opens.map((e) => [e.who, e.context, e.title]), [["Lead", ctx1, "Faster for whom?"], ["Lead", ctx2, "Should totals round?"]]);
  assert.deepEqual(events.filter((e) => e.type === "question" && e.state === "answered").map((e) => e.choice), ["Readers", "Whole numbers for totals only"]);
  assert.deepEqual(opens[0].choices, ["Readers", "Writers", "In my own words", "You decide"]);
});

test("a Questioner question that is too long, or several at once, goes back to him before the Lead sees it", async () => {
  const long = `${"Given all of this and that, ".repeat(9)}why?`;
  const examine = ({ name, brief }) => {
    if (name === "examine 1") return { question: long };
    if (name === "examine 1 shorter") { assert.match(brief, /Which one small thing has to be granted first/); return { tests: "fast", question: "What is fast?" }; }
    if (name === "examine 2") return { question: "For whom? And when?" };
    if (name === "examine 2 shorter") return { question: "For whom?" };
    return {};
  };
  const { events, t3 } = await swarm({ ...sized("small"), examine }, {}, { replay: true });
  assert.ok(!JSON.stringify(events).includes("Given all of this"));
  assert.equal(new Set(t3.seen.filter((s) => s.name.startsWith("examine")).map((s) => s.thread)).size, 1);
  assert.equal(sayShorter({ question: "What do you mean by fast?" }), null); assert.equal(sayShorter({ weak: "Nobody looked." }), null);
  // Names from the code belong in `where`, and the Lead still gets them.
  for (const q of ["Why does finish_all.py run first?", "Is conf >= 0.35 right?", "Who calls repair_region()?"]) {
    const redo = sayShorter({ question: q });
    assert.match(redo, /everyday words/, q);
    assert.match(redo, /Return tests, question, where and weak, as before\./, q);
    assert.doesNotMatch(redo, /choices/, q);
  }
  const tooLong = sayShorter({ question: "For whom? And when?" });
  assert.match(tooLong, /Return tests, question, where and weak, as before\./);
  assert.doesNotMatch(tooLong, /choices/);
  for (const q of ["Is it faster than 3.5 seconds, e.g. on a phone?", "Did you check the last step and/or the first?"]) assert.equal(sayShorter({ question: q }), null, q);
  assert.match(answerHim("Why does that step run first?", "finish.py:5"), /first\?\n\(It is about: finish\.py:5\)/);
});

test("preference asking stops when the user leaves it to the team, caps at 3, and Lead Socratic questioning caps at 8", async () => {
  const five = Array.from({ length: 5 }, (_, i) => ({
    context: `We have a genuine taste trade-off on option ${i + 1} that only you can pick.`,
    question: `Preference ${i + 1}?`,
    choices: ["First", "Second"],
  }));
  const stopped = await swarm(sized("small", five), { "Preference 1?": "First", "Preference 2?": "You decide" });
  assert.deepEqual(stopped.events.filter((e) => e.type === "question" && e.state === "open").map((e) => e.title), ["Preference 1?", "Preference 2?"]);
  const answers = Object.fromEntries(five.map((q) => [q.question, "First"]));
  const capped = await swarm(sized("small", five), answers);
  assert.equal(capped.events.filter((e) => e.type === "question" && e.state === "open").length, 3);
  assert.equal(capped.names.filter((x) => x.startsWith("vet")).length, 1, "no follow-up interrogation turns");

  let n = 0;
  const longDebate = await swarm({ ...sized("small"), examine: () => ({ question: `Why ${++n}?` }) });
  assert.equal(longDebate.names.filter((x) => x.startsWith("answer ")).length, 8);
  assert.match(told(longDebate.t3)("examine 9"), /last answer, so don't ask again/);
});

test("vet questions drops team-answerable asks, rewrites context, and checkUserQuestion guards against bad questions even if vetting fails", async () => {
  const okCtx = "We can display results as a compact summary or a full table, depending on how you read them.";
  assert.equal(checkUserQuestion({ context: okCtx, question: "Which layout do you prefer?" }), null);
  assert.equal(checkUserQuestion({ context: "We measured 3.5 seconds on mobile and 0.4 seconds on desktop, so your priority decides our focus.", question: "Should mobile come first?" }), null);
  for (const [bad, label] of [
    [{ context: "", question: "Which layout?" }, "missing context"],
    [{ context: "Too short here.", question: "Which layout?" }, "too short context"],
    [{ context: `${"word ".repeat(61)}end.`, question: "Which layout?" }, "too long context"],
    [{ context: "One sentence. Two sentences. Three sentences. Four sentences.", question: "Which layout?" }, "too many sentences"],
    [{ context: "We updated fake_file.js to handle totals cleanly for everyone.", question: "Which layout?" }, "code jargon in context"],
    [{ context: okCtx, question: "" }, "missing question"],
    [{ context: okCtx, question: `${"word ".repeat(41)}?` }, "too long question"],
    [{ context: okCtx, question: "Compact? Or full?" }, "multi-question"],
    [{ context: okCtx, question: "Should parse_input() stay strict?" }, "code jargon in question"],
    [{ context: okCtx, question: "Why do you want a table?" }, "Socratic why"],
    [{ context: okCtx, question: "How do you know readers want that?" }, "Socratic how do you know"],
    [{ context: okCtx, question: "What do you believe happens next?" }, "Socratic what do you believe"],
    [{ context: okCtx, question: "Suppose traffic grows ten times?" }, "Socratic suppose"],
  ]) assert.notEqual(checkUserQuestion(bad), null, label);

  // Layer 1 drops team-answerable questions and rewrites missing context on a real preference.
  const mixed = [
    { context: "We need to pick a helper module.", question: "Which internal cache strategy should we pick?", choices: ["LRU", "LFU"] },
    { context: "", question: "Should totals be rounded?", choices: ["Whole numbers", "Decimals"] },
  ];
  const vetted = await swarm({
    ...sized("small", mixed),
    vet: () => ({
      verdicts: [
        { n: 1, keep: false, reason: "Engineering judgment; team decides." },
        { n: 2, keep: true, reason: "User display preference.", context: "Totals can show decimals or whole numbers, and your preference decides what users see.", question: "Should totals be rounded?", choices: ["Whole numbers", "Decimals"] },
      ],
    }),
  }, { "Should totals be rounded?": "Whole numbers" });
  const asked = vetted.events.filter((e) => e.type === "question" && e.state === "open");
  assert.deepEqual(asked.map((e) => e.title), ["Should totals be rounded?"]);
  assert.match(asked[0].context, /Totals can show decimals/);

  // Fallback when vet fails: Layer 2 still drops invalid candidates and lets valid ones through.
  const fallback = await swarm({
    ...sized("small", [
      { context: "", question: "No context here?", choices: ["A", "B"] },
      { context: okCtx, question: "Why do you want this?", choices: ["A", "B"] },
      { context: okCtx, question: "Which layout do you prefer?", choices: ["Compact", "Full"] },
    ]),
    vet: () => { throw new Error("vet unavailable"); },
  }, { "Which layout do you prefer?": "Compact" });
  assert.deepEqual(fallback.events.filter((e) => e.type === "question" && e.state === "open").map((e) => e.title), ["Which layout do you prefer?"]);
});

test("a question nobody answers says how long it waits, and isn't put down as the user's own choice", async () => {
  const { out, events } = await swarm(sized("small", [{ question: "Faster for whom?", choices: ["Readers"] }]), {});
  assert.equal(out.ok, true, JSON.stringify(out));
  const [open, after] = events.filter((e) => e.type === "question");
  assert.deepEqual([open.state, open.timeout, open.unanswered, open.who], ["open", "10 minutes", undefined, "Lead"]);
  assert.ok(open.context);
  assert.deepEqual([after.state, after.choice, after.unanswered, after.who], ["answered", "You decide", true, "Lead"]);
});

test("the Questioner asks the Lead why, answer by answer, and the Lead has to settle what that lays open", async () => {
  const over = {
    ...sized("normal", [{ question: "Faster for whom?", choices: ["Readers"] }]),
    "examine 1": () => ({ question: "Why one file?" }), "answer 1": () => ({ answer: "It is simpler." }),
    "examine 2": ({ brief }) => { assert.match(brief, /It is simpler\./); return { question: "Simpler than what?" }; },
    "answer 2": () => ({ answer: "I assumed that." }), "examine 3": () => ({ weak: "One file was never compared with two." }),
    settle: () => ({ ...script()({ name: "lead" }), rulings: [{ n: 1, stance: "dispute", text: "It stays small." }] }),
  };
  const { out, t3, events } = await swarm(over, { "Faster for whom?": "Readers" }, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  const thread = (name) => t3.seen.find((s) => s.name === name).thread, brief = told(t3);
  assert.deepEqual(["examine 1", "examine 3", "answer 1", "answer 2", "settle"].map(thread), ["examine 1", "examine 1", "lead", "lead", "lead"]);
  assert.match(brief("examine 1"), /You work like Socrates/);
  assert.match(brief("settle"), /Questioner \(dispute\) on what it rests on: One file was never compared with two\./);
  assert.match(brief("settle"), /came out of your own answers:/);
  // The talk itself is in the chat, in their own words.
  const said = events.filter((e) => e.type === "said" && !e.quiet).map((e) => e.plain);
  for (const line of ["Why one file?", "It is simpler.", "Simpler than what?", "I assumed that."]) assert.ok(said.includes(line), line);
  // The Lead kept the plan against it, so the Checker is told to look there.
  assert.match(brief("reviewer"), /The Lead kept the plan on what it rests on, although the Questioner said/);
  // With questions to the user turned off, vetting and asking are skipped while he still debates with the Lead.
  const off = await swarm(over, {}, { options: { ask: false } });
  assert.ok(!off.names.includes("questioner") && !off.names.includes("vet questions"));
  assert.ok(!off.events.some((e) => e.type === "question"));
  assert.match(told(off.t3)("lead"), /Nobody asks the user anything\./);
  assert.doesNotMatch(told(off.t3)("lead"), /- questions: usually none/);
  assert.match(told(off.t3)("examine 1"), /You work like Socrates/);
});

test("a dispute is settled by the Lead with a reason, and the settled plan is what gets built", async () => {
  const plan = script()({ name: "lead" });
  const decide = () => { const at = path.join(process.env.MNM_HOME, "runs"), last = fs.readdirSync(at).filter((f) => /^run-\d+\./.test(f)).sort((a, b) => Number(b.match(/\d+/)) - Number(a.match(/\d+/)))[0]; note(last.slice(0, -6), { type: "steer", from: "The user", to: "Lead", text: "Whole numbers only" }); };
  const over = {
    ...sized("normal"),
    examine: () => ({ weak: "it must take strings" }),
    settle: () => (decide(), { ...plan, contract: "SETTLED", rulings: [{ n: 1, stance: "agree", text: "true, changed" }] }),
  };
  const { out, t3, events } = await swarm(over);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(events.filter((e) => e.type === "debate" && !e.push).map((e) => [e.from, e.to, e.stance]), [["Questioner", "Lead", "dispute"], ["Lead", "Questioner", "agree"]]);
  assert.match(t3.seen.find((s) => s.name === "1-core add 0").brief, /SETTLED/);
  assert.match(t3.seen.find((s) => s.name === "breaker").brief, /The user to Lead: Whole numbers only/, "said after the contract was settled, and a test for what was dropped can never pass");
  // With nothing to settle, the Lead isn't asked again.
  assert.ok(!(await swarm({ ...over, examine: () => ({}) }, {}, { config: { pushes: [] } })).names.includes("settle"));
});

test("a Helper looks for existing work only when there is something to look up, once, and what was found reaches the Lead", async () => {
  const size = (search) => ({ dispatcher: () => ({ size: "normal", why: "Because.", search, reasoning: "high" }), look: () => ({ found: [{ what: "Repo: sums", where: "https://example.com/sums", effect: "adds big numbers" }] }) });
  const off = await swarm(size(false));
  assert.ok(!off.names.some((n) => /^look up/.test(n)) && off.names.includes("examine 1"));
  const on = await swarm(size(true));
  assert.equal(on.names.filter((n) => /^look up/.test(n)).length, 1);
  assert.match(on.t3.seen.find((s) => s.name === "settle").brief, /Repo: sums \(https:\/\/example.com\/sums\)/);
  for (const search of [false, true]) {
    const asked = await swarm({ ...size(search), lead: ({ dir }) => ({ decision: "Use A.", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: dir }) }, {}, { config: { mode: "plan" } });
    assert.equal(asked.out.ok, true); assert.equal(asked.names.filter((n) => /^look up/.test(n)).length, search ? 1 : 0);
  }
});

test("a tool that nobody could look up is downloaded only when the user says yes, and builders are told what already exists", async () => {
  const tool = (name) => ({ name, url: `https://www.npmjs.com/package/${name}`, registry: "npm", package: name, version: "1.0.0", as: "dependency", why: "It saves days." });
  const ask = (name) => `${name} 1.0.0 would really help here. It saves days. Can we download and use it? https://www.npmjs.com/package/${name}`;
  const over = { ...sized("normal"), look: () => ({ found: [], tools: [tool("good"), tool("other")] }), settle: () => { const p = script()({ name: "lead" }); p.lanes[0].tasks[0].instructions = "write the sum of two numbers"; return { ...p, rulings: [] }; } };
  const dir = project();
  write(dir, "src/sum.js", "// Adds a list of numbers\nexport function sumList(xs) {\n  return xs.reduce((a, b) => a + b, 0);\n}\n");
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "sum");
  const { t3, events } = await swarm(over, { [ask("good")]: "Yes, use it", [ask("other")]: "No, do without" }, { dir });
  assert.equal(events.find((e) => e.type === "question" && e.wait === "tool 1").who, "Helper");
  const brief = (x) => t3.seen.find((s) => s.name === x).brief;
  assert.match(brief("settle"), /Use good .*The user allowed.*: npm install --save-exact --ignore-scripts good@1\.0\.0/); assert.match(brief("settle"), /Not allowed: other/); assert.doesNotMatch(brief("settle"), /Use other/);
  assert.match(brief("1-core add 0"), /Already in the project[\s\S]*src\/sum\.js:2 export function sumList/);
  assert.match(brief("1-core add 0"), /kit\.mjs"[\s\S]*- run .*-- <command>/);
  assert.match(brief("1-core add 0"), /Checks that run after you\n[^#]*- test: npm run test\n/, "or each builder guesses, and fails once to find out");
});

test("the Dispatcher sizes a job from what code counted, with nothing to open and no tools to start work of his own", async () => {
  const { t3, events } = await swarm(sized("small"), {}, { payload: { goal: "Fix the bug in src/a.js. First write a test." }, config: { plain: true } });
  const { brief } = t3.seen.find((s) => s.name === "dispatcher");
  assert.match(brief, /3 files, 2 of them code[^]*src\/ 1 files[^]*Named in the job: src\/a\.js \(2 lines\)/);
  assert.match(brief, /Open no file, run nothing[^]*You only say how big the job is[^]*for whoever has that part/);
  assert.doesNotMatch(brief, /kit\.mjs|Also return plain/);
  assert.equal(events.find((e) => e.type === "said" && e.who === "Dispatcher").plain, "A small job. Because.", "what he did, not what somebody will do");
});

test("everybody hears what their part is and who does the rest, including the Questioner", async () => {
  const { t3 } = await swarm(sized("small"));
  const brief = (n) => t3.seen.find((s) => s.name === n).brief;
  assert.match(brief("lead"), /You plan, you don't build[^]*You only decide what gets built[^]*Not yours: writing and trying out the change/);
  assert.match(brief("1-core add 0"), /lazy senior developer[^]*You only do the one job above, all of it/);
  assert.match(brief("breaker"), /You only check work you had no part in: write its hidden tests, and find what is false/);
  assert.match(brief("examine 1"), /# Your part, and nothing else[^]*You only question the team's goal, plan and claims with the Socratic method[^]*Not yours: asking the user directly/);
});

test("nothing to build is a good end once somebody else agrees, and otherwise the Lead plans again", async () => {
  const plan = { summary: "It is there already.", contract: "", acceptance: [], already: "src/a.js has it, node --test passes", lanes: [] };
  const look = (real) => () => ({ verdicts: [{ n: 1, real, reason: "I ran it." }] });
  const done = await swarm({ lead: () => plan, "check nothing to do": look(true) }, {}, { replay: true });
  assert.equal(done.out.ok, true, JSON.stringify(done.out));
  assert.deepEqual([done.out.branch, done.out.unproven, done.events.at(-1).idle], ["", [], true]);
  assert.ok(!done.names.some((n) => n.startsWith("1-") || n === "breaker"));
  const normal = script()({ name: "lead" });
  const wrong = await swarm({ lead: () => plan, "check nothing to do": look(false), settle: () => ({ ...normal, rulings: [{ n: 1, stance: "agree", text: "Right." }] }) });
  assert.equal(wrong.out.ok, true, JSON.stringify(wrong.out));
  assert.ok(wrong.out.branch && wrong.names.includes("1-core add 0"));
  const stubborn = await swarm({ lead: () => plan, "check nothing to do": look(false), settle: () => ({ ...plan, rulings: [{ n: 1, stance: "dispute", text: "No." }] }) });
  assert.equal(stubborn.out.ok, false);
  assert.match(stubborn.out.openFindings[0], /Checker disagrees: I ran it/);
});

test("files a worker changed outside its own job are shown to the Checker", async () => {
  const { t3 } = await swarm({ "1-core": ({ dir }) => {
    write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "src/a.js", "export const a = 7;\n"); write(dir, "test/b.test.js", "import test from 'node:test'; test('b', () => {});\n");
    return { worktree: dir, summary: "done" };
  } });
  assert.match(t3.seen.find((s) => s.name === "reviewer").brief, /"add" also changed files that weren't its own[^\n]*\? src\/a\.js\n/);
});

test("the Questioner goes on after a weak point, and may not stop with the goal or the idea never questioned", async () => {
  const over = {
    ...sized("large"),
    "examine 1": () => ({ question: "Why would one file help them?", about: "goal" }), "answer 1": () => ({ answer: "I assumed it would." }),
    "examine 2": () => ({ weak: "Nobody knows whether one file helps.", question: "Why this way and no other?", about: "idea" }), "answer 2": () => ({ answer: "It was the first that came up." }),
    "examine 3": () => ({ weak: "No other way was looked at." }),
    "examine 4": ({ brief }) => { assert.match(brief, /nothing you asked went into this:\n- evidence:/); assert.doesNotMatch(brief, /- (?:goal|idea):/); return { question: "How do you know it adds up?", about: "evidence" }; },
    "answer 4": () => ({ answer: "I ran it." }), "examine 5": () => ({}),
  };
  const { t3, names, events } = await swarm(over, {}, { replay: true });
  assert.equal(names.filter((x) => /^examine \d+$/.test(x)).length, 5, "one weak point doesn't end the talk, and stopping with everything asked does");
  const settle = told(t3)("settle");
  assert.match(settle, /on whether it reaches the goal: Nobody knows whether one file helps\. \(Asked: "Why would one file help them\?" The answer: "I assumed it would\."\)/);
  assert.match(settle, /on the idea itself: No other way was looked at\./);
  assert.equal(events.filter((e) => e.type === "debate" && e.from === "Questioner" && !e.push).length, 2);
  // With nothing to ask after a second look he stops for good, and a small job isn't stretched.
  assert.equal((await swarm(sized("normal"))).names.filter((x) => x.startsWith("examine")).length, 2);
  assert.equal((await swarm(sized("small"))).names.filter((x) => x.startsWith("examine")).length, 1);
});

test("the Questioner asks: a verdict before any answer, or a question about how one piece is made, goes back to him", async () => {
  assert.match(askIdea({ weak: "The watchdog has no guard." }, true), /You don't tell them, you ask/);
  assert.equal(askIdea({ weak: "Nobody looked." }), null, "after an answer it is what the answer laid open");
  assert.match(askIdea({ question: "What stops the last call from hanging?", about: "detail" }), /for the Checker to look at/);
  assert.match(askIdea({ question: "How do you know it is quick?", about: "evidence" }, true), /why would this get the person what they want/);
  for (const about of ["goal", "idea"]) assert.equal(askIdea({ question: "Why this way?", about }, true), null);
  assert.equal(askIdea({ question: "How do you know it is quick?", about: "evidence" }), null);
  const { names } = await swarm({ ...sized("small"), "examine 1": () => ({ question: "What stops the last call?", about: "detail" }), "examine 1 shorter": () => ({ question: "Why this way?", about: "idea" }) });
  assert.ok(names.includes("examine 1 shorter"));
});

test("what the Lead turns down is questioned once more, and a reason that doesn't hold goes back to it", async () => {
  const plan = script()({ name: "lead" }), idea = { idea: "Use the sum that is there already", shown: "node -e printed 5" };
  const over = {
    ...sized("normal"), wildcard: () => idea,
    settle: ({ name }) => ({ ...plan, contract: name === "settle 2" ? "SECOND" : "FIRST", rulings: name === "settle 2" ? [{ n: 1, stance: "agree", text: "true" }] : [{ n: 1, stance: "dispute", text: "Too risky." }] }),
    "kept 1": ({ brief }) => { assert.match(brief, /Wildcard[^]*the sum that is there already[^]*Their reason to keep it: Too risky\./); return { question: "What is the risk?", about: "evidence" }; },
    "kept answer 1": () => ({ answer: "I never looked." }), "kept 2": () => ({ weak: "The risk was never looked at." }),
  };
  const { t3, names } = await swarm(over, {}, { replay: true });
  const seen = (name) => t3.seen.find((s) => s.name === name);
  assert.equal(seen("kept 1").thread, "examine 1", "in the thread he already has");
  assert.match(told(t3)("settle 2"), /The risk was never looked at\./);
  assert.match(seen("1-core add 0").brief, /SECOND/);
  assert.equal(names.filter((x) => x.startsWith("kept")).length, 3);
  const agreed = await swarm({ ...over, settle: () => ({ ...plan, rulings: [{ n: 1, stance: "agree", text: "yes" }] }) });
  assert.ok(!agreed.names.some((x) => x.startsWith("kept")), "nothing turned down, nothing to question");
});

test("the Questioner is never the Lead's own kind of AI while another can be had, also one short of quota", async () => {
  provider("google", ["gemini-4-neon"], { usageLimits: { windows: [{ id: "weekly", label: "Weekly", usedPercent: 89 }] } });
  try {
    const { t3 } = await swarm(sized("small")), by = (name) => t3.seen.find((s) => s.name === name).model.instanceId;
    assert.deepEqual([by("lead"), by("examine 1")], ["claude", "google"]);
  } finally { provider("google", ["gemini-4-neon"]); }
});
