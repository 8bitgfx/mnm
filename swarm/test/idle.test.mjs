// While nobody uses MnM it asks no AI anything: people pay for every question. Whoever adds a new one in the background has to come by here.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { toLearn } from "../app/better-brief.mjs";
import { round } from "../app/improve.mjs";
import { roleOf } from "../mnm/improve/cases.mjs";
import { look } from "../mnm/contact/watch.mjs";
import { all, note } from "../mnm/improve/improve.mjs";
import { hashOf } from "../mnm/improve/override.mjs";
import { beat } from "../mnm/run/pulse.mjs";
import * as shared from "../mnm/tasks/auto.mjs";
import { folder, withHome } from "./helpers.mjs";

const AUTO = { "swarm.json": { contribute: "auto", autoSince: "2026-01-01T00:00:00Z" } };
/** GitHub and the AIs, all of them stand-ins. `asked`: what was asked of an AI. */
const world = (more) => {
  const w = { asked: [], posted: [], pause: 0, read: async () => { w.asked.push("a reading"); throw new Error("no answer"); }, learn: async () => { w.asked.push("a search for a better brief"); },
    async gh(args, input) {
      if (args[3] === "user") return JSON.stringify({ login: "octo", id: 7 });
      if (args[3] === "repos/8bitgfx/MNM-Singularity") return JSON.stringify({ private: true });
      if (args[3].includes("/issues?")) return "[]";
      w.posted.push(input); return JSON.stringify({ html_url: "https://github.com/x/1" });
    }, ...more };
  return w;
};
/** T3 Code without a record of any run, so nobody can say that one is at work. */
const quiet = async (f) => {
  const before = process.env.T3CODE_HOME;
  process.env.T3CODE_HOME = folder({ "userdata/x": "" });
  try { return await withHome(AUTO, f); } finally { if (before === undefined) delete process.env.T3CODE_HOME; else process.env.T3CODE_HOME = before; }
};
/** Six rulings of the Judge, two of them wrong: enough for a search that spends dozens of calls. */
const CASES = ["work", "test", "nobody", "work", "test", "nobody"].map((right, i) => ({ id: `c${i}`, role: "judge", run: "r", at: `2026-12-24T08:0${i}:00Z`, model: "m", brief: hashOf(roleOf("judge").text()), slots: { goal: "g", contract: "c", acceptance: "a", log: "x fails" }, more: "", read: "code",
  labels: [{ test: `P${i} x`, right, proof: "it ran again" }], answer: { wrongTests: right === "test" ? [{ file: "f", test: `P${i} x`, reason: "" }] : [], broken: right === "test" ? [] : ["x"] } }));
const learnable = () => { const dir = path.join(process.env.MNM_HOME, "cases/judge"); fs.mkdirSync(dir, { recursive: true }); for (const c of CASES) fs.writeFileSync(path.join(dir, `${c.id}.json`), JSON.stringify(c)); };

test("idle: the background look asks no AI, however much there is to read and to learn", () => quiet(async () => {
  learnable();
  assert.equal(toLearn(), true, "there is something to learn, so this proves something");
  await note({ kind: "problem", text: "The search never ended.", by: "agent" });
  await note({ kind: "problem", text: "The review at the end took longer than the building", by: "code", key: "k", minutes: 5 });
  const w = world();
  for (let i = 0; i < 3; i++) { await round(w); fs.rmSync(path.join(process.env.MNM_HOME, "improve-look.json"), { force: true }); }
  assert.deepEqual(w.asked, []);
  assert.equal(w.posted.length, 1, "what needs no AI still goes");
  const left = all().find((i) => i.by === "agent");
  assert.deepEqual([left.state, left.readAt, left.why], ["ready", undefined, []], "the other waits, and isn't held against the day's readings");
}));

test("the note is read once an AI of a run is at work", () => quiet(async () => {
  await note({ kind: "problem", text: "The search never ended.", by: "agent" });
  let working = false;
  const w = world({ working: async () => working });
  await round(w); assert.deepEqual(w.asked, []);
  working = true; fs.rmSync(path.join(process.env.MNM_HOME, "improve-look.json"));
  await round(w); assert.deepEqual(w.asked, ["a reading"]);
}));

test("idle: the looks at runs and shared tasks start nothing in T3 Code", () => quiet(async () => {
  const said = [], t3 = async (args) => { said.push(args.slice(0, 2).join(" ")); return "[]"; }, ask = async () => { said.push("an AI"); return {}; };
  await look(t3); await beat({ t3, send: ask, critic: { ask } });
  await shared.round({ projects: [], t3, ask }); await shared.idle();
  assert.deepEqual(said, []);
}));

test("every file that can ask an AI is known, with who sets it off", () => {
  const KNOWN = {
    "app/improve.mjs": "Fix this, the user's click", "app/server.mjs": "a button in the panel", "cli.mjs": "a command",
    "mnm/contact/launch.mjs": "for those that start a run", "mnm/models/ask.mjs": "for those that ask", "mnm/models/direct.mjs": "for swarm check", "mnm/checks/check.mjs": "swarm check, a command",
    "mnm/contact/talk.mjs": "messages to a run", "mnm/contact/wake.mjs": "the end of a run, to whoever started it", "mnm/contact/watch.mjs": "goes on with a paused run",
    "mnm/agents/approver.mjs": "in a run", "mnm/run/critic.mjs": "in a run", "mnm/improve/evolve.mjs": "improve evolve and learn, commands", "mnm/improve/outgoing.mjs": "only while a run is at work",
    "mnm/chat/fitin.mjs": "a project the user connects", "mnm/tasks/asking.mjs": "tasks the user shares", "mnm/tasks/auto.mjs": "projects the user connected", "mnm/tasks/shares.mjs": "goals the user shared", "mnm/tasks/worker.mjs": "projects the user connected",
  };
  const root = fileURLToPath(new URL("../", import.meta.url)), files = ["cli.mjs", ...["app", "mnm"].flatMap((d) => fs.readdirSync(path.join(root, d), { recursive: true }).map((f) => path.join(d, f)))].filter((f) => f.endsWith(".mjs"));
  const asks = /^import .*\b(askT3|askDirect|launch|register)\b.* from|export (async )?function (askT3|askDirect|launch)\b|"thread", "(start|send)"|"workflow", "(start|resume|signal)"/m;
  const found = files.filter((f) => asks.test(fs.readFileSync(path.join(root, f), "utf8"))).map((f) => f.replaceAll("\\", "/")).sort();
  assert.deepEqual(found, Object.keys(KNOWN).sort(), "a new one must not run while MnM is idle. Then add it here");
});
