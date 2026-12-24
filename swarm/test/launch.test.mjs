// Starting a run from outside: the folder is one T3 Code knows, nothing starts by accident, and a run that never got going can be found.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { inT3, launch } from "../mnm/contact/launch.mjs";
import { note } from "../mnm/run/runs.mjs";
import { git, project, sized, swarm, tmp } from "./fake-swarm.mjs";
import * as F from "../mnm/contact/follow.mjs";

const same = (a, b) => assert.equal(fs.realpathSync.native(a), fs.realpathSync.native(b));
const cli = (...a) => spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), ...a], { encoding: "utf8", env: process.env, input: "" });

test("a folder that T3 Code doesn't have yet is added first, and from a git worktree that is the main folder", async () => {
  const dir = project(), copy = path.join(tmp, "copy"), asked = [];
  git(dir, "worktree", "add", "-q", "--detach", copy);
  const t3 = async (args) => { asked.push(args); return '{"runId":"0123456789abcdef"}'; };
  const r = await launch({ project: copy, goal: "g" }, { t3 });
  assert.equal(r.run, "456789abcdef");
  assert.deepEqual(asked.map((a) => a.slice(0, 2).join(" ")), ["project add", "workflow start"]);
  same(asked[0][2], dir); same(r.added, dir);
  assert.equal(JSON.parse(asked[1].at(-1)).project, copy, "the question is still about the files in the copy");
});

test("a folder that is there already is fine, and any other trouble stops the start", async () => {
  const dir = project(), says = (text) => async (args) => { if (args[0] === "project") throw new Error(text); return '{"runId":"abc"}'; };
  assert.equal((await launch({ project: dir }, { t3: says("ProjectAlreadyExistsError: An active project already exists for 'x'.") })).added, null);
  await assert.rejects(launch({ project: dir }, { t3: says("[02:11:31.531] ERROR (#2): SomeError: T3 Code is closed\n  at x") }), /^Error: T3 Code is closed$/);
});

test("a question that is too long for a command says what to do", async () => {
  const t3 = async (args) => { if (args[0] === "workflow") throw new Error("spawn ENAMETOOLONG"); return ""; };
  await assert.rejects(launch({ project: project(), goal: "g".repeat(40000) }, { t3 }), /too long.*in a file/);
});

test("--help and a mistyped option start nothing, nor does a folder without git", () => {
  const help = cli("ask", "--help");
  assert.match(help.stdout, /--user-away/); assert.match(help.stdout, /build "<goal>" \[--straight\]/); assert.equal(help.status, 0);
  for (const [args, why] of [[["ask", "--user-awya", "Is it?"], /no option --user-awya. Nothing was started/], [["ask", "Is it?", "--straight"], /Nothing was started. --straight is for build/], [["ask", "Is it?", "--project", tmp], /Nothing was started.*isn't a git project/]]) {
    const r = cli(...args);
    assert.equal(r.status, 1); assert.match(r.stderr, why); assert.doesNotMatch(r.stdout, /STARTED/);
  }
});

test("a run without a log is looked up in T3 Code", async () => {
  const t3 = async () => JSON.stringify([{ workflow: "mnm-swarm", runId: "a27eca67da971aaf398798ebc7cabb4f", status: "paused", detail: "no git" }, { workflow: "other", runId: "98ebc7cabb4f" }]);
  assert.deepEqual(await inT3("98ebc7", { t3 }), { id: "a27eca67da971aaf398798ebc7cabb4f", run: "98ebc7cabb4f", status: "paused", detail: "no git" });
  assert.equal(await inT3("zz", { t3 }), null);
  assert.equal(await inT3("98", { t3: async () => { throw new Error("closed"); } }), null);
});

test("with the user away nothing waits for them, the Lead has to say what it took for granted, and the outcome lists the question", async () => {
  let settled = "", asked = false;
  const answer = { decision: "Use A.", why: "Fast.", claims: [{ text: "A is fast", how: "ran it" }], rejected: [], unsure: [], next: [] };
  const { out, names, events } = await swarm({
    ...sized("small", [{ question: "For whom?", choices: ["Me", "All"] }, { question: "Which format?", choices: ["Short", "Detailed"] }]),
    lead: ({ dir }) => ({ ...answer, worktree: dir }),
    settle: ({ dir, brief }) => { settled = brief; return { ...answer, worktree: dir, rulings: [{ n: 1, stance: "refine", text: "Taken as: me." }, { n: 2, stance: "refine", text: "Taken as: short." }] }; },
    check: () => ({ verdicts: [{ n: 1, state: "held", how: "tried it" }] }),
  }, { "For whom?": () => { asked = true; return "All"; } }, { config: { mode: "plan" }, options: { away: true }, payload: { wake: "a1-b2" } });
  assert.equal(asked, false); assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(!names.includes("questioner") && names.includes("vet questions") && names.includes("examine 1"), names.join());
  assert.match(settled, /"For whom\?" Nobody answered/);
  assert.match(settled, /"Which format\?" Nobody answered/);
  const q = events.filter((e) => e.type === "question");
  assert.deepEqual(q.map((e) => [e.title, e.state, e.unanswered, e.who]), [
    ["For whom?", "answered", true, "Lead"],
    ["Which format?", "answered", true, "Lead"],
  ]);
  const run = fs.readdirSync(path.join(process.env.MNM_HOME, "runs"))[0].slice(0, -6);
  assert.match(F.result(run), /Decided without the user[^\n]*\n- For whom\?/);
  // The agent that started it gets one message: that it is over, with what came out.
  const sent = fs.readFileSync(path.join(process.env.MNM_HOME, "sent.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(sent.map((s) => s[0]), ["a1-b2"]);
  assert.match(sent[0][1], /^From MnM, not from the user: run (\S+) ended\. Use A\.\n\nRead the whole result before you tell the user: .* result \1$/);
  assert.doesNotMatch(sent[0][1], /is open|can still change/);
  // While it was going on, the draft could be read, marked as one.
  note("r-draft", { type: "start", goal: "g" }); note("r-draft", events.find((e) => e.type === "draft"));
  assert.match(F.result("r-draft"), /still going on[^]*DRAFT[^]*Use A\./);
  assert.equal(await F.wait("r-draft", () => {}, 5, 20), null);
});

test("--wake outside a T3 Code thread starts nothing", () => {
  const { T3CODE_THREAD_ID: _, ...env } = process.env;
  const r = spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), "ask", "Is it?", "--wake"], { encoding: "utf8", env, input: "" });
  assert.match(r.stderr, /Nothing was started. --wake/);
});

test("the chat that started a job is written down, so the panel can show that chat its own jobs", async () => {
  const lead = ({ dir }) => ({ decision: "Use A.", why: "Fast.", claims: [], rejected: [], unsure: [], next: [], worktree: dir });
  const { events } = await swarm({ ...sized("small"), lead, check: () => ({ verdicts: [] }) }, {}, { config: { mode: "plan" }, payload: { thread: "chat-7" } });
  assert.equal(events.find((e) => e.type === "start").thread, "chat-7");
});

test("--option=value is the option, not part of the question, and an unknown one starts nothing", () => {
  const dir = project(), free = cli("ask", "Is it?", "--project", dir, "--off=nonsense"), size = cli("ask", "Is it?", `--project=${tmp}`), odd = cli("ask", "Is it?", "--sise=small");
  assert.match(free.stderr, /--off doesn't know "nonsense"/);
  assert.match(size.stderr, /isn't a git project/);
  assert.match(odd.stderr, /no option --sise=small. Nothing was started/);
  for (const r of [free, size, odd]) { assert.equal(r.status, 1); assert.doesNotMatch(r.stdout, /STARTED/); }
});

test("models takes its options in both forms too", () => {
  const r = cli("models", "--for=hard", "--smart=5", "--focus=coding");
  assert.equal(r.status, 0, r.stderr);
});

test("wait takes the start of a run's id at once, as status and result do", () => {
  const id = "feedc0ffee12";
  for (const e of [{ type: "start", runId: "x", goal: "g" }, { type: "end", ok: true, result: "done" }]) note(id, e);
  const r = spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), "wait", "feedc0"], { encoding: "utf8", env: process.env, timeout: 20000 });
  assert.equal(r.status, 0, `${r.signal ?? ""}${r.stderr}`);
  assert.match(r.stdout, new RegExp(id));
});

test("an input that is open but empty is no question, and no crash", { skip: process.platform === "win32" && "needs a nonblocking pipe" }, () => {
  const code = "import os,subprocess,sys; r,w=os.pipe(); os.set_blocking(r,False); p=subprocess.run(sys.argv[1:],stdin=r,capture_output=True,text=True); print(p.stderr)";
  const r = spawnSync("python3", ["-c", code, process.execPath, path.resolve(import.meta.dirname, "../cli.mjs"), "ask", "--project", project()], { encoding: "utf8", env: process.env });
  assert.match(r.stdout, /Say what you want/); assert.doesNotMatch(r.stdout, /EAGAIN/);
});
