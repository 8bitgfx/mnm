// The seams: the real server, command line and workflow together, so that names and data come from the piece that really makes them.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { localFetch, project, sized, tmp } from "./fake-swarm.mjs";
import { live } from "./live.mjs";
import { rules } from "../mnm/rules.mjs";

const lead = ({ dir }) => ({ worktree: dir, decision: "Use A.", why: "Fast.", claims: [{ text: "A is fast", how: "ran it" }], rejected: [], unsure: [], next: [] });
const referee = () => ({ verdicts: [{ n: 1, state: "held", how: "tried" }] });
const agents = {
  ...sized("small", [
    { context: "We found two ways to speed up this page, and your choice sets which one comes first.", question: "Faster at what?", choices: ["Reading", "Writing"] },
    { context: "The two options trade off memory use against startup speed. Pick what matters more to you.", question: "Which matters more here?", choices: ["Lower memory", "Faster startup"] },
  ]),
  lead, referee,
};
const OWN = "In my own words", THINK = { mode: "plan" };

const post = async (m, where, body) => {
  const r = await localFetch(`${m.url}${where}`, { method: "POST", headers: { "Content-Type": "application/json", "X-MnM": "1" }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
/** The real command line, as a process of its own. */
const cli = (...args) => new Promise((done) => {
  const p = spawn(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), ...args], { env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  for (const s of [p.stdout, p.stderr]) s.setEncoding("utf8").on("data", (t) => (out += t));
  p.on("exit", (code) => done({ code, out }));
});
const events = (m, type) => m.events(m.last().id).filter((e) => e.type === type);
const open = (m, wait) => m.until(wait, () => events(m, "question").findLast((e) => e.wait === wait)?.state === "open" && m.last().waits.has(wait));

test("answers reach the run under the names the workflow gives, also after a restart, and one that nobody reads is refused", async (t) => {
  const m = await live({ agents });
  t.after(() => m.close());
  m.held.add("referee");
  const dir = project(), { run } = await post(m, "/api/runs", { project: dir, goal: "Which?", options: THINK });
  const answer = (body) => post(m, `/api/runs/${run}/answer`, body), rule = "Never use \"tabs\" here";
  await open(m, "question 1");
  await m.stop(); await m.start();
  const words = "-- \"quick\"\nand 100% of it 🐝";
  assert.equal((await answer({ wait: "question 1", choice: OWN, reason: words })).status, 200);
  await open(m, "question 2");
  const said = events(m, "question").findLast((e) => e.state === "answered").choice;
  assert.ok(said.includes(words), said);

  const odd = await answer({ wait: "question 2", choice: "Both", reason: rule });
  assert.equal(odd.status, 400); assert.match(odd.error, /one of the question's choices/);
  m.expire(m.last().id, "question 2");
  await m.until("the time to be up", () => events(m, "question").at(-1).unanswered);
  const late = await answer({ wait: "question 2", choice: OWN, reason: rule });
  assert.equal(late.status, 409); assert.match(late.error, /time was up/);
  assert.deepEqual(rules(dir), [], "an answer that was refused leaves no rule behind");
  await m.until("referee at work", () => m.last().t3?.seen.some((s) => s.name === "referee"));
  await m.go("referee");
  await m.until("the end", () => events(m, "end").length);
  assert.match((await answer({ wait: "question 2", choice: "Lower memory" })).error, /job is over/);
});

test("a message says whether an answer follows, and one that nobody answers is still heard", async (t) => {
  const m = await live({ agents, reply: () => { throw new Error("The thread is busy"); } });
  t.after(() => m.close());
  m.held.add("lead"); m.held.add("referee");
  const { run } = await post(m, "/api/runs", { project: project(), goal: "Which?", options: THINK });
  const say = (text) => post(m, `/api/runs/${run}/tell`, { to: "Lead", text });
  await m.until("the Lead at work", () => events(m, "thinking").some((e) => e.who === "Lead") && m.last().t3?.seen.some((s) => s.name === "lead"));
  await say("Use less memory");
  assert.equal(events(m, "steer").at(-1).reply, false);

  await m.go("lead");
  await m.until("the Lead to be done", () => events(m, "said").some((e) => e.who === "Lead"));
  await open(m, "question 1"); await post(m, `/api/runs/${run}/answer`, { wait: "question 1", choice: "Reading" });
  await open(m, "question 2"); await post(m, `/api/runs/${run}/answer`, { wait: "question 2", choice: "Lower memory" });
  await m.until("question 2 answered", () => events(m, "question").findLast((e) => e.wait === "question 2")?.state === "answered");
  assert.equal((await say("Why not B?")).status, 202, "it is in the log, so sending it again would only say it twice");
  assert.equal(events(m, "steer").at(-1).reply, true);
  await m.until("a word about it", () => events(m, "reply").length);
  assert.match(events(m, "reply")[0].text, /No answer came back/);
  const told = await cli("tell", run, "--to", "Lead", "And C?");
  assert.equal(told.code, 0); assert.match(told.out, /No answer came back. The team still reads/);

  await m.until("referee at work", () => m.last().t3?.seen.some((s) => s.name === "referee"));
  await m.go("referee");
  await m.until("the end", () => events(m, "end").length);
  assert.match((await cli("stop", run)).out, /over already/);
  const before = events(m, "steer").length, late = await cli("tell", run, "Check memory too");
  assert.equal(late.code, 1); assert.match(late.out, /run is over/); assert.doesNotMatch(late.out, /PASSED ON/);
  assert.equal((await post(m, `/api/runs/${run}/tell`, { to: "all", text: "Check memory too" })).status, 409);
  assert.equal(events(m, "steer").length, before);
});

test("what an agent hands over reaches the council however long it is", async (t) => {
  let read = "";
  const m = await live({ agents: { ...agents, lead: (c) => { read ||= c.brief; return lead(c); } } });
  t.after(() => m.close());
  const file = path.join(tmp, "what I know.md");
  fs.writeFileSync(file, `The "cache" is in Redis.\n${"More of it. ".repeat(4000)}`);
  const r = await cli("ask", "Which?", "--project", project(), "--notes", file, "--user-away");
  assert.equal(r.code, 0, r.out); assert.match(r.out, /STARTED/);
  await m.until("the end", () => events(m, "end").length);
  assert.match(read, /The "cache" is in Redis\.\nMore of it/);
});

test("go waits for a held agent that has not started work yet", async (t) => {
  const m = await live({ agents: { ...agents, ...sized("small", []) }, slow: 200 });
  t.after(() => m.close());
  m.held.add("lead");
  await post(m, "/api/runs", { project: project(), goal: "Which?", options: THINK });
  await m.go("lead");
  await m.until("the end", () => events(m, "end").length);
});
