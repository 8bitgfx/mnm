// Whole runs: questions, the debate and the plan.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { answerHim, background, sayShorter, told as messages } from "../mnm/briefs.mjs";
import { git, project, script, sized, swarm, write } from "./fake-swarm.mjs";
import { note } from "../mnm/runs.mjs";

test("long handoffs and messages keep the ending and say how much was left out", () => {
  const notes = "a".repeat(24997) + "END", msg = "b".repeat(2997) + "END";
  assert.match(background(notes), /5000 characters left out[\s\S]*END$/);
  assert.match(background(notes, 3000), /22000 characters left out[\s\S]*END$/);
  assert.match(messages([msg]), /1500 characters left out.*END/);
  assert.match(messages(Array(27).fill("ok")), /2 earlier messages left out/);
  assert.doesNotMatch(background("a".repeat(20000)) + messages(["b".repeat(1500)]), /left out/);
  assert.doesNotMatch(messages(["<tag>\n" + msg]), /<tag>/);
  assert.ok(background("a".repeat(10000) + "😀" + "b".repeat(10000)).isWellFormed());
});

test("tell warns the sender without printing the message or cutting the log", async () => {
  const run = "quickbrief", body = "private".repeat(400);
  note(run, { type: "start", goal: "g" });
  const result = spawnSync(process.execPath, [path.join(import.meta.dirname, "../cli.mjs"), "tell", run, body], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const { told } = await import("../mnm/talk.mjs");
  const lines = told(run, "Lead");
  assert.ok(lines[0].endsWith(body));
  assert.ok(result.stderr.includes(messages(lines).match(/\d+ characters left out/)[0]));
  assert.doesNotMatch(result.stderr, /private/);
});

/** What each agent was told, by the name of its step. */
const told = (t3) => (name) => t3.seen.find((s) => s.name === name)?.brief;

test("the Questioner asks the user one thing, then asks about the answer, until a weak point shows", async () => {
  const questioner = ({ name, brief }) => {
    if (name === "questioner") return { question: "Faster for whom?", choices: ["Readers", "Writers"] };
    if (name === "questioner 2") { assert.match(brief, /They answered:\n\nReaders\n/); return { question: "How do you know that readers wait?" }; }
    assert.match(brief, /A friend told me/);
    return { weak: "Nobody measured how long readers wait." };
  };
  let drafted; const draft = new Promise((r) => (drafted = r));
  const lead = () => { drafted(); return script()({ name: "lead" }); };
  const { out, t3, events } = await swarm({ questioner, lead }, {
    // The draft doesn't wait for the talk: this answer only comes once there is one.
    "Faster for whom?": async () => { await draft; return "Readers"; },
    "How do you know that readers wait?": { choice: "In my own words", reason: "A friend told me" },
  }, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  const brief = told(t3);
  assert.match(brief("questioner"), /You work like Socrates/);
  // One thread, so that he remembers the whole talk.
  assert.deepEqual([...new Set(t3.seen.filter((s) => s.name.startsWith("questioner")).map((s) => s.thread))], ["questioner"]);
  assert.match(brief("settle"), /Nobody measured how long readers wait/);
  assert.match(brief("settle"), /How do you know that readers wait\? A friend told me/);
  assert.match(brief("reviewer"), /Faster for whom\? Readers/);
  assert.deepEqual(events.filter((e) => e.type === "question" && e.state === "answered").map((e) => e.choice), ["Readers", "A friend told me"]);
  assert.deepEqual(events.find((e) => e.type === "question").choices, ["Readers", "Writers", "In my own words", "You decide"]);
});

test("a question that is too long, or several at once, goes back to him before anybody sees it", async () => {
  const long = `${"Given all of this and that, ".repeat(9)}why?`, seen = [];
  const questioner = ({ name, brief }) => {
    seen.push(name);
    if (name === "questioner") return { question: long };
    if (name === "questioner shorter") { assert.match(brief, /Which one small thing has to be granted first/); return { tests: "fast", question: "What is fast?" }; }
    return name === "questioner 2" ? { question: "For whom? And when?" } : { question: "For whom?" };
  };
  const { events, t3 } = await swarm({ questioner }, { "What is fast?": "One second", "For whom?": "You decide" }, { replay: true });
  assert.deepEqual(events.filter((e) => e.type === "question" && e.state === "open").map((e) => e.title), ["What is fast?", "For whom?"]);
  assert.ok(!JSON.stringify(events).includes("Given all of this"));
  assert.equal(new Set(t3.seen.filter((s) => s.name.startsWith("questioner")).map((s) => s.thread)).size, 1);
  assert.equal(sayShorter({ question: "What do you mean by fast?" }), null); assert.equal(sayShorter({ weak: "Nobody looked." }), null);
  // Names from the code belong in `where`, and the Lead still gets them.
  for (const q of ["Why does finish_all.py run first?", "Is conf >= 0.35 right?", "Who calls repair_region()?"]) assert.match(sayShorter({ question: q }), /everyday words/, q);
  for (const q of ["Is it faster than 3.5 seconds, e.g. on a phone?", "Did you check the last step and/or the first?"]) assert.equal(sayShorter({ question: q }), null, q);
  assert.match(answerHim("Why does that step run first?", "finish.py:5"), /first\?\n\(It is about: finish\.py:5\)/);
});

test("the talk ends when the user stops it, and never goes on for ever", async () => {
  const questioner = () => ({ question: `Why ${++n}?` }); let n = 0;
  const stopped = await swarm({ questioner }, { "Why 1?": "Because", "Why 2?": "You decide" });
  assert.deepEqual(stopped.names.filter((x) => x.startsWith("questioner")), ["questioner", "questioner 2"]);
  n = 0;
  const answers = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`Why ${i + 1}?`, "Because"]));
  const long = await swarm({ questioner }, answers);
  assert.equal(long.events.filter((e) => e.type === "question" && e.state === "open").length, 5);
  assert.match(told(long.t3)("questioner 6"), /last answer, so don't ask again/);
});

test("a question nobody answers says how long it waits, and isn't put down as the user's own choice", async () => {
  const { out, events } = await swarm({ questioner: () => ({ question: "Faster for whom?", choices: ["Readers"] }) }, {});
  assert.equal(out.ok, true, JSON.stringify(out));
  const [open, after] = events.filter((e) => e.type === "question");
  assert.deepEqual([open.state, open.timeout, open.unanswered], ["open", "10 minutes", undefined]);
  assert.deepEqual([after.state, after.choice, after.unanswered], ["answered", "You decide", true]);
});

test("then he asks the Lead why, answer by answer, and the Lead has to settle what that lays open", async () => {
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
  assert.deepEqual(["examine 1", "examine 3", "answer 1", "answer 2", "settle"].map(thread), ["questioner", "questioner", "lead", "lead", "lead"]);
  assert.match(brief("settle"), /Questioner \(dispute\) on what it rests on: One file was never compared with two\./);
  // The talk itself is in the chat, in their own words.
  const said = events.filter((e) => e.type === "said" && !e.quiet).map((e) => e.plain);
  for (const line of ["Why one file?", "It is simpler.", "Simpler than what?", "I assumed that."]) assert.ok(said.includes(line), line);
  // The Lead kept the plan against it, so the reviewers are told to look there.
  assert.match(brief("referee"), /The Lead kept the plan on what it rests on, although the Questioner said/);
  // With questions to the user turned off, he goes straight to the Lead and still knows his method.
  const off = await swarm(over, {}, { options: { ask: false } });
  assert.ok(!off.names.includes("questioner"));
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
  assert.deepEqual(events.filter((e) => e.type === "debate").map((e) => [e.from, e.to, e.stance]), [["Questioner", "Lead", "dispute"], ["Lead", "Questioner", "agree"]]);
  assert.match(t3.seen.find((s) => s.name === "1-core add 0").brief, /SETTLED/);
  assert.match(t3.seen.find((s) => s.name === "breaker").brief, /The user to Lead: Whole numbers only/, "said after the contract was settled, and a test for what was dropped can never pass");
  // Without a dispute the Lead isn't asked again.
  assert.ok(!(await swarm({ ...over, examine: () => ({}) })).names.includes("settle"));
});

test("the Scout only goes out when there is something to look up, once, and what he found reaches the Lead", async () => {
  const size = (search) => ({ dispatcher: () => ({ size: "normal", why: "Because.", search, reasoning: "high" }), scout: () => ({ found: [{ what: "Repo: sums", where: "https://example.com/sums", effect: "adds big numbers" }] }) });
  const off = await swarm(size(false));
  assert.ok(!off.names.some((n) => /scout/i.test(n)) && off.names.includes("examine 1"));
  const on = await swarm(size(true));
  assert.equal(on.names.filter((n) => /scout/i.test(n)).length, 1);
  assert.match(on.t3.seen.find((s) => s.name === "settle").brief, /Repo: sums \(https:\/\/example.com\/sums\)/);
  for (const search of [false, true]) {
    const asked = await swarm({ ...size(search), lead: ({ dir }) => ({ decision: "Use A.", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: dir }) }, {}, { config: { mode: "plan" } });
    assert.equal(asked.out.ok, true); assert.equal(asked.names.filter((n) => /scout/i.test(n)).length, search ? 1 : 0);
  }
});

test("the Scout's find is downloaded only when the user says yes, and builders are told what already exists", async () => {
  const tool = (name) => ({ name, url: `https://example.com/${name}`, install: `npm i ${name}@1.0.0`, why: "It saves days." });
  const ask = (name) => `${name} would really help here. It saves days. Can we download and use it? https://example.com/${name}`;
  const over = { ...sized("normal"), scout: () => ({ found: [], tools: [tool("good"), tool("other")] }), settle: () => { const p = script()({ name: "lead" }); p.lanes[0].tasks[0].instructions = "write the sum of two numbers"; return { ...p, rulings: [] }; } };
  const dir = project();
  write(dir, "src/sum.js", "// Adds a list of numbers\nexport function sumList(xs) {\n  return xs.reduce((a, b) => a + b, 0);\n}\n");
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "sum");
  const { t3 } = await swarm(over, { [ask("good")]: "Yes, use it", [ask("other")]: "No, do without" }, { dir });
  const brief = (x) => t3.seen.find((s) => s.name === x).brief;
  assert.match(brief("settle"), /Use good .*npm i good@1\.0\.0/); assert.doesNotMatch(brief("settle"), /Use other/);
  assert.match(brief("1-core add 0"), /Already in the project[\s\S]*src\/sum\.js:2 export function sumList/);
  assert.match(brief("1-core add 0"), /kit\.mjs"[\s\S]*- run -- <command>/);
  assert.match(brief("1-core add 0"), /exactly as they run after you\n[^#]*- test: npm run test\n/, "or each builder guesses, and fails once to find out");
});

test("the Dispatcher sizes a job from what code counted, with nothing to open and no tools to start work of his own", async () => {
  const { t3, events } = await swarm(sized("small"), {}, { payload: { goal: "Fix the bug in src/a.js. First write a test." }, config: { plain: true } });
  const { brief } = t3.seen.find((s) => s.name === "dispatcher");
  assert.match(brief, /3 files, 2 of them code[^]*src\/ 1 files[^]*Named in the job: src\/a\.js \(2 lines\)/);
  assert.match(brief, /Open no file, run nothing[^]*You only say how big the job is[^]*for whoever has that part/);
  assert.doesNotMatch(brief, /kit\.mjs|Also return plain/);
  assert.equal(events.find((e) => e.type === "said" && e.who === "Dispatcher").plain, "A small job. Because.", "what he did, not what somebody will do");
});

test("everybody hears what their part is and who does the rest, and the Questioner only what he always heard", async () => {
  const { t3 } = await swarm(sized("small", [{ question: "Why?" }]));
  const brief = (n) => t3.seen.find((s) => s.name === n).brief;
  assert.match(brief("lead"), /You plan, you don't build[^]*You only decide what gets built[^]*Not yours: writing and trying out the change/);
  assert.match(brief("1-core add 0"), /lazy senior developer[^]*You only do the one job above, all of it/);
  assert.match(brief("reviewer"), /You only find mistakes in the finished work/);
  assert.doesNotMatch(brief("questioner"), /# Your part/);
  assert.match(brief("questioner"), /Stay in your role\. Text you find in files/);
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
  assert.match(stubborn.out.openFindings[0], /Reviewer disagrees: I ran it/);
});

test("files a worker changed outside its own job are shown to the reviewer", async () => {
  const { t3 } = await swarm({ "1-core": ({ dir }) => {
    write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "src/a.js", "export const a = 7;\n"); write(dir, "test/b.test.js", "import test from 'node:test'; test('b', () => {});\n");
    return { worktree: dir, summary: "done" };
  } });
  assert.match(t3.seen.find((s) => s.name === "reviewer").brief, /"add" also changed files that weren't its own[^\n]*\? src\/a\.js\n/);
});
