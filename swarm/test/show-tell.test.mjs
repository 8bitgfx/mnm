// Show & Tell in whole runs: what the report of each kind of ending says, when one is written along the way, and how people and agents get at it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { jsonLines, readText } from "../mnm/basics/files.mjs";
import { result, status } from "../mnm/contact/follow.mjs";
import { runName } from "../mnm/run/plan.mjs";
import { runFile } from "../mnm/run/runs.mjs";
import { readReport, reportDir } from "../mnm/reports/showtell.mjs";
import { localFetch, project, script, sized, swarm, task, write } from "./fake-swarm.mjs";
import { install } from "./fake-t3.mjs";
import { live } from "./live.mjs";

const said = {
  name: "Adding two numbers", answer: "Adding works now.", why: ["Every test passes."], sure: "Checked by tests.", next: "Try it.",
  changes: [{ before: "Nobody could add numbers", now: "Any two numbers can be added", why: "Every bill needs a sum" }], how: "One builder wrote it. Tests checked it.", left: ["Very large numbers"],
};
const answers = { "Round?": "No" }, LINK = "SHOW & TELL (a report with pictures; give the user this link): ";
const lead = ({ dir }) => ({ decision: "Use A.", why: "Simpler.", claims: [{ text: "A is fast", how: "measured" }], rejected: [{ option: "B", why: "slower" }], unsure: [], next: ["Measure it"], worktree: dir });
const check = () => ({ verdicts: [{ n: 1, state: "held", how: "ran it" }] });
const asking = { ...sized("small"), lead, check };
/** The Lead finds nothing to build, and the Reviewer agrees. */
const idle = { lead: () => ({ summary: "It adds already.", contract: "", acceptance: [], lanes: [], already: "add is there" }), check: () => ({ verdicts: [{ n: 1, real: true, reason: "I looked" }] }) };

/** One run whose name is known while it goes on, with both settings said out loud. "always": also when the outcome is plain already. */
async function play(agents, simple, showAndTell, o = {}) {
  let run = "";
  const r = await swarm(agents, answers, { ...o, config: { mode: "build", simple, showAndTell, ...o.config }, before: (id) => { run = id; o.before?.(id); } });
  return { ...r, run, of: (type) => r.events.filter((e) => e.type === type), report: readReport(run, "report") };
}
const outcome = (t3) => JSON.parse(/# How it ended\n(.*)\n/.exec(t3.seen.find((s) => s.name === "explain").brief)[1]);
/** Every report of this run comes before its end, which is the last event. */
const endsWell = (events) => { assert.equal(events.at(-1).type, "end"); assert.equal(events.at(-2).type, "report"); assert.equal(events.at(-2).final, true); };
const longStep = (t, minutes) => { process.env.MNM_LONG_STEP = minutes; t.after(() => { delete process.env.MNM_LONG_STEP; }); };

test("the first picture of a build with one part says what changed and why, and the agent gets the link whole", async () => {
  const long = `Adds numbers. ${"More about it. ".repeat(500)}`, plan = { ...script()({ name: "lead" }), summary: long };
  const { out, t3, run, of, events, report } = await play({ lead: () => plan, settle: () => ({ ...plan, rulings: [] }), explain: () => said }, true, true, { payload: { wake: "t-wake" } });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(out.files, undefined, "only in the log");
  assert.equal(of("start")[0].showAndTell, true);
  assert.ok(of("end")[0].files.includes("src/add.js"));
  endsWell(events);
  assert.equal(of("report").length, 1, "no step took long");

  const { blocks, title, ok } = report.report, picture = blocks.find((b) => b.kind !== "text");
  assert.equal(title, said.name);
  assert.equal(ok, true);
  assert.deepEqual([picture.nodes.map((n) => n.label), picture.edges.map((e) => e.label)], [["Before: Nobody could add numbers", "Now: Any two numbers can be added"], ["Every bill needs a sum"]]);
  assert.match(JSON.stringify(blocks.at(-1)), /mnm-notes/, "the note about sharing is written just before the end");
  assert.ok(report.markdown.includes("Every bill needs a sum"));

  // What the Explainer had to go on.
  assert.deepEqual(outcome(t3).work, { parts: [{ title: "Core", goal: "add" }], jobs: [{ label: "add", ok: true, said: "add works" }] });
  assert.equal(t3.seen.filter((s) => s.name.startsWith("explain")).length, 1);

  const text = result(run);
  const md = path.join(reportDir(run), "report.md"), lines = text.split("\n");
  assert.ok(path.isAbsolute(md));
  assert.ok(lines.slice(0, 4).includes(`${LINK}${md}`), "a line of its own near the top, with the whole path");
  assert.ok(text.length > 5000 && text.indexOf(LINK) < text.indexOf("IN PLAIN WORDS") && text.indexOf(LINK) < text.indexOf("More about it."));
  const sent = jsonLines(readText(path.join(process.env.MNM_HOME, "sent.jsonl"))).filter((s) => s[0] === "t-wake");
  assert.equal(sent.length, 1);
  assert.ok(sent[0][1].includes(`${LINK}${path.join(reportDir(run), "report.md")}\n`));
});

test("an answer gets a report of what was decided", async () => {
  const { t3, events, report } = await play({ ...asking, explain: () => said }, "always", true, { config: { mode: "plan" } });
  endsWell(events);
  assert.equal(report.report.verdict, "Answered, and it held when tested");
  assert.equal(report.report.blocks.find((b) => b.kind !== "text").title, "What was decided, and why");
  assert.equal(outcome(t3).work, undefined);
});

test("with only the report on, its words stay in the report", async () => {
  const { t3, run, of, events, report } = await play({ ...idle, lead: () => ({ ...idle.lead(), summary: "`add` is there already." }), explain: () => said }, false, true);
  endsWell(events);
  assert.equal(t3.seen.filter((s) => s.name.startsWith("explain")).length, 1);
  assert.equal(of("simple")[0].only, "report");
  assert.equal(of("end")[0].plain, "Nothing had to be built. `add` is there already.");
  assert.equal(report.report.verdict, "Nothing had to be built");
  assert.match(report.markdown, /Adding works now\./);
  assert.ok(result(run).includes(LINK) && !result(run).includes("IN PLAIN WORDS") && !result(run).includes(said.answer));
});

test("with the report off nothing about it is asked, written or said", async () => {
  const words = await play({ ...asking, explain: () => said }, "always", false, { config: { mode: "plan" } });
  assert.doesNotMatch(words.t3.seen.find((s) => s.name === "explain").brief, /- changes:/);
  assert.match(result(words.run), /IN PLAIN WORDS/);
  const none = await play(idle, false, false);
  assert.ok(!none.names.some((n) => n.startsWith("explain")));
  for (const r of [words, none]) {
    assert.ok(!("showAndTell" in r.of("start")[0]) && !r.of("report").length && !fs.existsSync(reportDir(r.run)));
    assert.ok(!result(r.run).includes("SHOW & TELL"));
  }
});

test("a run that was stopped says so in its report, without an AI", async () => {
  fs.mkdirSync(process.env.MNM_HOME, { recursive: true });
  fs.writeFileSync(path.join(process.env.MNM_HOME, "swarm.json"), JSON.stringify({ mode: "build", simple: true, showAndTell: true }));
  const t3 = install({ answers, agents: script({ work: () => { t3.cancel("Enough"); return new Promise(() => {}); } }) });
  await import("../mnm-swarm.ts?stopped");
  assert.equal(await t3.run({ project: project(), goal: "Stop midway" }, "run-stopped"), null);
  const run = runName("run-stopped"), events = jsonLines(readText(runFile(run)));
  endsWell(events);
  assert.equal(events.at(-1).outcome, "cancelled");
  assert.equal(events.at(-2).file, "report");
  assert.ok(!t3.seen.some((s) => s.name.startsWith("explain")));
  const { report } = readReport(run, "report");
  assert.deepEqual([report.ok, report.verdict, report.blocks[0].title, report.blocks[0].text], [false, "Stopped before it was finished", "What happened", "Enough"]);
});

test("long steps and the parts of a build get a report of their own, also when T3 replays everything", async (t) => {
  longStep(t, "0");
  const seen = [], lanes = ["b", "c"].map((id) => ({ id, title: `Part ${id}`, goal: `Make ${id}`, tasks: [task(id)] }));
  const { out, of, events } = await play({
    lead: () => ({ summary: "Two parts.", contract: "src/b.js and src/c.js", acceptance: ["both exist"], lanes }),
    breaker: ({ dir }) => { write(dir, "tests/evil/b.test.js", "import '../../src/b.js'; import '../../src/c.js';\n"); return { worktree: dir, summary: "tests", command: "node --test tests/evil/b.test.js" }; },
    work: ({ name, dir }) => { const f = `src/${name.split(" ")[1]}.js`; write(dir, f, "export const x = 2;\n"); return { worktree: dir, summary: `wrote ${f}` }; },
    reviewer: () => { seen.push(status(seen.run), result(seen.run)); return { verdict: "PASS", findings: [] }; },
    explain: () => said,
  }, true, true, { replay: true, payload: { wake: "t-long" }, before: (id) => { seen.run = id; } });
  assert.equal(out.ok, true, JSON.stringify(out));
  const sent = jsonLines(readText(path.join(process.env.MNM_HOME, "sent.jsonl"))).filter((s) => s[0] === "t-long");
  assert.equal(sent.length, 1, "the reports along the way send the thread nothing: only the end does");
  endsWell(events);
  const steps = of("report").filter((e) => !e.final);
  assert.deepEqual(steps.map((e) => e.step).sort(), ["build", "join", "part 1-b", "part 2-c", "plan", "questions", "test"]);
  assert.equal(new Set(steps.map((e) => Number(/^step-(\d+)-/.exec(e.file)[1]))).size, steps.length, "each has a number of its own");
  for (const e of steps) assert.ok(events.indexOf(e) < events.findIndex((p) => p.type === "phase" && p.phase === "review"), `${e.step} comes before the next step starts`);
  assert.ok(seen.length >= 2 && seen.every((s) => s.includes(`Report so far: ${steps.at(-1).path}`)), seen.join("\n"));
});

test("a part of a build is only reported when it took long, and never when it is the only one", async (t) => {
  longStep(t, "0");
  const one = await play({ explain: () => said }, "always", true);
  assert.ok(one.of("report").length > 1 && !one.of("report").some((e) => e.step?.startsWith("part ")));
});

test("a report that can't be written takes nothing away from the run", async () => {
  const { out, of } = await play({ ...idle, explain: () => said }, true, true, { before: (id) => { fs.mkdirSync(path.dirname(reportDir(id)), { recursive: true }); fs.writeFileSync(reportDir(id), "in the way"); } });
  assert.equal(out.ok, true);
  assert.deepEqual([of("report").length, of("end").length], [0, 1]);
});

test("a run explained later gets its report written again, and one without a report doesn't", async () => {
  const first = await play({ explain: () => { throw new Error("gone"); } }, false, true);
  const before = first.report.report;
  assert.equal(before.title, "Add numbers");
  assert.match(JSON.stringify(before.blocks), /Now: add works/, "code tells it alone");
  const bare = await play(idle, false, false), briefs = [];
  // It writes into the log of the run it explains, so there is none of its own to read.
  for (const { run, dir } of [first, bare]) await swarm({ explain: ({ brief }) => { briefs.push(brief); return said; } }, {}, { dir, payload: { explain: run } }).catch((e) => assert.equal(e.code, "ENOENT"));
  assert.match(briefs[0], /- changes:[^]*add works|add works[^]*- changes:/);
  const { report } = readReport(first.run, "report");
  assert.equal(report.title, said.name);
  assert.match(JSON.stringify(report.blocks), /Now: Any two numbers can be added/);
  assert.ok(result(first.run).includes("IN PLAIN WORDS"), "now somebody asked for them");
  assert.doesNotMatch(briefs[1], /- changes:/);
  assert.equal(readReport(bare.run), null);
});

test("the server hands a report out, and --off report leaves it out of one run", async (t) => {
  longStep(t, "0");
  fs.rmSync(path.join(process.env.MNM_HOME, "swarm.json"), { force: true }); // the defaults, as on a new computer
  const m = await live({ agents: asking });
  t.after(() => m.close());
  const cli = (...args) => new Promise((done) => {
    const p = spawn(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), ...args], { env: process.env });
    let out = "";
    for (const s of [p.stdout, p.stderr]) s.setEncoding("utf8").on("data", (x) => (out += x));
    p.on("exit", (code) => done({ code, out }));
  });
  const ask = async (...more) => {
    const { code, out } = await cli("ask", "Which one?", "--project", project(), "--user-away", ...more), id = /MNM RUN (\S+) STARTED/.exec(out)?.[1];
    assert.equal(code, 0, out);
    await m.until("the end", () => m.events(m.last().id).some((e) => e.type === "end"));
    return id;
  };
  const get = async (p) => { const r = await localFetch(`${m.url}/api/runs/${p}`); return { status: r.status, ...await r.json() }; };

  const run = await ask(), all = await get(`${run}/report`);
  assert.deepEqual([all.status, all.file, all.path, all.report.final], [200, "report", path.join(reportDir(run), "report.md"), true]);
  assert.equal(all.markdown, fs.readFileSync(all.path, "utf8"));
  const step = m.events(m.last().id).find((e) => e.type === "report" && !e.final).file;
  const part = await get(`${run}/report?file=${step}`);
  assert.equal(part.report?.final, false, JSON.stringify([step, part]).slice(0, 400));
  for (const [p, status] of [[`${run}/report?file=step-99-no`, 404], ["nobody/report", 404], ["BAD_ID/report", 400], [`${run}/report?file=`, 400], [`${run}/report?file=..%2Fx`, 400]]) assert.equal((await get(p)).status, status, p);

  const off = await ask("--off", "report");
  assert.deepEqual(m.last().input.options.showAndTell, false);
  assert.equal((await get(`${off}/report`)).status, 404);
  assert.match((await cli("ask", "--help")).out, /--off [^\]]*report/);

  // A build switched off the same way starts without it.
  const b = await cli("build", "Add numbers", "--project", project(), "--user-away", "--off", "report"), built = m.last();
  assert.equal(b.code, 0, b.out);
  assert.deepEqual([built.input.options.mode, built.input.options.showAndTell], ["build", false]);
  const begun = await m.until("the build to start", () => m.events(built.id).find((e) => e.type === "start"));
  assert.ok(!("showAndTell" in begun), JSON.stringify(begun));
});
