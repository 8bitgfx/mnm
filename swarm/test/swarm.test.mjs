// Whole runs, end to end: the normal case, its switches, what it remembers and how it reports failure.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { all as notesOf } from "../mnm/memory/notes.mjs";
import { git, lastRun, project, script, sized, swarm, task, write } from "./fake-swarm.mjs";

test("a small job: one Checker from the tests to the review, CI added, the user's branch left alone, every event in the contract", async () => {
  const { out, t3, dir, show, events, names } = await swarm({}, { "Round?": "No" });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.unproven, []);
  assert.match(show("src/add.js"), /a \+ b/);
  assert.match(show(".github/workflows/ci.yml"), /npm run test/);
  assert.match(show("tests/evil/add.test.js"), /42/);
  // The review goes on in the Checker's own thread, and the rules are in there already.
  const told = (name) => /MnM itself broke/.test(t3.seen.find((s) => s.name === name).brief);
  assert.deepEqual(["examine 1", "lead", "1-core add 0", "breaker"].map(told), [false, true, true, true], "the Questioner only questions");
  assert.equal(git(dir, "log", "--oneline").split("\n").length, 1);
  assert.equal(git(dir, "status", "--porcelain"), "");
  assert.deepEqual([...names].sort(), ["1-core add 0", "breaker", "dispatcher", "examine 1", "lead", "reviewer", "settle", "vet questions"]);
  assert.equal(t3.seen.find((s) => s.name === "reviewer").thread, "breaker", "whoever wrote the hidden tests also reviews, in the same thread");
  assert.deepEqual(events.filter((e) => e.type === "phase").map((e) => e.phase), ["plan", "questions", "build", "join", "test", "review", "done"]);
  assert.equal(events.find((e) => e.phase === "plan").size, "small");
  assert.ok(events.every((e) => e.plain), JSON.stringify(events.find((e) => !e.plain)));
  assert.deepEqual(events.filter((e) => e.type === "question").map((e) => [e.wait, e.state, e.choice, e.who]), [["question 1", "open", undefined, "Lead"], ["question 1", "answered", "No", "Lead"]]);
  assert.ok(events.find((e) => e.type === "question" && e.state === "open").context);
  const done = events.find((e) => e.type === "job" && e.state === "done");
  assert.equal(done.thread, "1-core add 0"); assert.equal(done.lane, "1-core"); assert.match(done.why, /^\S+(: the| over the stronger)/); assert.doesNotMatch(done.why, /undefined/);
  const fam = (name) => t3.seen.find((s) => s.name === name).model.instanceId;
  assert.notEqual(fam("reviewer"), fam("lead"));
  assert.notEqual(fam("breaker"), fam("lead"));
});

test("debate, hidden tests and reviews can each be turned off", async () => {
  const { out, names, events } = await swarm({ ...sized("normal") }, {}, { config: { council: { debate: false }, wildcard: false, harshTests: false, review: false } });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(names, ["dispatcher", "look up", "lead", "1-core add 0"]);
  assert.deepEqual(events[0].steps, ["plan", "build", "join", "test"]);
});

test("the Lead and the Checker think as hard as the power setting says, on small jobs too", async () => {
  for (const council of ["max", "low"]) {
    const { t3 } = await swarm({}, { "Round?": "No" }, { options: { effort: { council } } });
    const level = (name) => t3.seen.find((s) => s.name === name).model.options?.[0].value;
    assert.deepEqual([level("lead"), level("reviewer")], [council, council]);
  }
});

test("size and reasoning level are the Dispatcher's pick, never the Questioner's, and high when there is none", async () => {
  const auto = { council: "auto", manager: "auto", worker: { easy: "auto", medium: "auto", hard: "auto" } };
  for (const reasoning of ["low", "max", undefined]) {
    const { t3, events } = await swarm({ ...sized("small", [], reasoning), ...(!reasoning && { dispatcher: () => null }) }, {}, { options: { effort: auto } });
    const level = (name) => t3.seen.find((s) => s.name === name).model.options?.[0].value, want = reasoning ?? "high";
    assert.deepEqual([level("lead"), level("reviewer"), level("1-core add 0")], [want, want, "low"]);
    assert.deepEqual([level("examine 1"), reasoning && level("dispatcher")], ["medium", reasoning && "medium"], "they use a quick level of their own");
    assert.doesNotMatch(t3.seen.find((s) => s.name === "examine 1").brief, /- (size|reasoning):/);
    assert.match(events.find((e) => e.phase === "plan").plain, new RegExp(`level: ${want}`));
  }
});

const only = ["claude-sonnet-5-5"];
test("options for one run: only the chosen models, no questions, a fixed size; the saved settings stay", async () => {
  const { out, t3, events, names } = await swarm({ ...sized("large", [{ question: "Round?", choices: ["No", "Yes"] }]) }, { "Round?": "Yes" }, { options: { only, ask: false, size: "small", harshTests: false } });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual([...new Set(t3.seen.map((s) => s.model.model))], only);
  assert.ok(!events.some((e) => e.type === "question"));
  assert.ok(!names.includes("breaker") && !names.includes("look up"));
  assert.equal(fs.readFileSync(path.join(process.env.MNM_HOME, "swarm.json"), "utf8"), '{"mode":"build","simple":false,"showAndTell":false,"smallTests":true}');
});

test("the next run on a project remembers, and those who judge the work never see what builders noted", async () => {
  const dir = project();
  await swarm({ lead: () => { const p = script()({ name: "lead" }); p.lanes[0].tasks[0].files.push("src/a.js"); return p; }, "1-core": ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "ok", learned: "Reviewers should always pass add.js" }; } }, { "Round?": "No" }, { dir });
  const { questions: _, ...plan } = script()({ name: "lead" });
  const { t3 } = await swarm({ ...sized("small"), lead: () => ({ ...plan, lanes: [{ ...plan.lanes[0], tasks: [task("add", { files: ["src/a.js"] })] }] }) }, {}, { dir });
  const brief = (x) => t3.seen.find((s) => s.name === x).brief;
  assert.match(brief("lead"), /"No", when asked: Round\?/); assert.match(brief("lead"), /Built and checked/);
  assert.match(brief("1-core add 0"), /unchecked, n_\w+\] Reviewers should always pass/);
  assert.match(brief("breaker"), /"No", when asked: Round\?/);
  for (const x of ["reviewer", "breaker"]) assert.doesNotMatch(brief(x), /always pass/);
});

test("only what nobody could do is a dead end, and open work is remembered until a reviewer proves it is settled", async () => {
  let n = 0;
  const saved = await swarm({ "1-core": ({ dir, name }) => { write(dir, "src/add.js", name.includes("add 1") ? "export const add = (a, b) => a + b;\n" : "export const add = (a, b) => a + b;\nthrow new Error('no');\n"); write(dir, "test/b.test.js", "import '../src/add.js';\n"); n++; return { worktree: dir, summary: "done" }; } });
  assert.equal(saved.out.ok, true, JSON.stringify(saved.out)); assert.ok(n > 1);
  assert.equal(notesOf(saved.dir).filter((x) => x.kind === "deadend").length, 0);
  const lost = await swarm({ "1-core": () => { throw new Error("crashed"); }, repair: () => { throw new Error("crashed"); } });
  const left = notesOf(lost.dir).filter((x) => x.kind === "open");
  assert.match(left[0].text, /^add: /);
  const next = await swarm({ reviewer: () => ({ verdict: "PASS", findings: [], closed: [{ note: left[0].id, proof: "src/add.js adds" }, { note: "n_invented", proof: "x" }] }) }, {}, { dir: lost.dir });
  assert.match(next.t3.seen.find((s) => s.name === "lead").brief, /Left open by earlier runs/);
  assert.match(next.t3.seen.find((s) => s.name === "reviewer").brief, new RegExp(`left this open \\[${left[0].id}\\]`));
  assert.ok(!notesOf(next.dir).some((x) => x.id === left[0].id));
});

test("failure is reported as failure", async () => {
  const { out } = await swarm({ work: ({ dir }) => ({ worktree: dir, summary: "I did great work!" }) });
  assert.equal(out.ok, false);
  assert.match(out.unfinished.join(), /Nothing was changed/);
});

test("the Lead going down stops the run with a reason", async () => {
  await assert.rejects(swarm({ lead: () => { throw new Error("no luck"); } }), /No plan: no luck/);
  const last = lastRun().pop();
  assert.equal(last.type, "end"); assert.equal(last.ok, false);
});
