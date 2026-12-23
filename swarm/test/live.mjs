// All of MnM at once, as on a user's computer: the real server and page, the real command line, the real workflow. Only the AIs
// and T3 Code are played. T3's commands go through its stand-in command line (fake-cli.mjs) to the engine here, which is as
// strict as the real one: an answer has to be one of the choices, and one that comes too late is only "kept".
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { install } from "./fake-t3.mjs";
import { project, script, tmp } from "./fake-swarm.mjs";
import { runName } from "../mnm/run/plan.mjs";
import { runFile } from "../mnm/run/runs.mjs";
import { startServer } from "../app/server.mjs";

process.env.T3CODE_HOME = path.join(tmp, "t3");
process.env.MNM_CONFIG = path.join(process.env.MNM_HOME, "config.json"); // the vault goes by this one
process.env.MNM_VAULT_BACKEND = "file";
fs.mkdirSync(path.join(process.env.T3CODE_HOME, "userdata"), { recursive: true });
fs.writeFileSync(path.join(process.env.T3CODE_HOME, "userdata/settings.json"), JSON.stringify({ workflowsEnabled: true }));

const ENDED = ["completed", "stopped", "cancelled"];
const nth = { live: 0 }; // each run gets a workflow of its own

/**
 * `agents` as in fake-swarm.mjs. `held` is a Set of agents (by step name) that stay at work until `go(name)`.
 * `reply(thread, text)` is what somebody answers to a message; it may throw. `slow` is how long a run takes to write its first line.
 */
export async function live({ agents = {}, reply = () => "Noted.", slow = 0, server: options } = {}) {
  const runs = new Map(), asked = [], projects = new Set(), held = new Set(), waiting = new Map();
  const say = (code, out) => ({ code, out: typeof out === "string" ? out : JSON.stringify(out) });
  const row = (r) => ({ runId: r.id, workflow: "mnm-swarm", status: r.status, title: "", detail: r.detail ?? null, updatedAt: new Date().toISOString(), resumesAt: null });

  async function begin(r) {
    if (slow) await new Promise((ok) => setTimeout(ok, slow));
    if (r.status === "cancelled") return;
    const play = script({ explain: () => ({ answer: "Use A.", why: ["Fast."], sure: "Checked.", name: "Which one", how: "The council checked it.", left: [] }), ...agents });
    const t3 = install({
      replay: true,
      agents: async (c) => { if (held.has(c.name)) await new Promise((ok) => waiting.set(c.name, ok)); return play(c); },
      onAsk: async (name, o) => { const early = r.kept.get(name); if (o.choices.includes(early?.choice)) return early; return new Promise((ok) => r.waits.set(name, { choices: o.choices, answer: (a) => { r.waits.delete(name); ok(a); } })); },
    });
    r.t3 = t3;
    await import(`../mnm-swarm.ts?live${++nth.live}`);
    r.done = t3.run(r.input, r.id).then(() => { r.status = ENDED.includes(r.status) ? r.status : "completed"; }, (e) => { r.status = "stopped"; r.detail = e.message; });
  }

  const flag = (args, name) => args[args.indexOf(name) + 1];
  async function t3(args) {
    const [what, how, id] = args, r = runs.get(id);
    if (what === "project" && how === "add") return projects.has(id) ? say(1, "ProjectError: a project for this folder already exists") : (projects.add(id), say(0, "Added"));
    if (what === "thread" && how === "send") {
      const wait = args[2] === "--wait";
      try { const out = await reply(args[wait ? 3 : 2], args[wait ? 4 : 3]); return say(0, wait ? out : "Sent"); } catch (e) { return say(1, e.message); }
    }
    if (what === "thread" && how === "show") return say(0, { thread: { id }, messages: [], error: null });
    if (what !== "workflow") return say(1, "Unknown command");
    if (how === "list") return say(0, [...runs.values()].filter((x) => !args.includes("--status") || x.status === flag(args, "--status")).map(row));
    if (how === "start") {
      const next = { id: `run_${crypto.randomUUID()}`, status: "running", input: JSON.parse(flag(args, "--input")), waits: new Map(), kept: new Map() };
      runs.set(next.id, next);
      void begin(next);
      return say(0, { run: row(next), steps: [] });
    }
    if (how === "signal") {
      const to = runs.get(flag(args, "--run")), wait = to?.waits.get(flag(args, "--wait")), value = JSON.parse(id);
      if (!to) return say(1, "No such run");
      if (!wait) { to.kept.set(flag(args, "--wait"), value); return say(0, "Kept until a run waits for it."); }
      if (!wait.choices.includes(value.choice)) return say(1, `The value does not fit what ${flag(args, "--wait")} waits for.`);
      wait.answer(value);
      return say(0, "Delivered.");
    }
    if (!r) return say(1, "No such run");
    if (how === "show") return say(0, { run: row(r), steps: (r.t3?.seen ?? []).map((s) => ({ name: s.name, threadId: s.thread })) });
    if (how === "cancel" && !ENDED.includes(r.status)) { r.status = "cancelled"; r.t3?.cancel(flag(args, "--reason")); }
    return say(0, { run: row(r), steps: [] });
  }

  const engine = http.createServer((req, res) => {
    let text = "";
    req.setEncoding("utf8").on("data", (c) => (text += c)).on("end", async () => {
      const args = JSON.parse(text);
      asked.push(args);
      const no = api.refuse?.(args); // a test lets T3 Code say no
      const out = no ? say(1, no) : await t3(args).catch((e) => say(1, e.message));
      res.end(JSON.stringify(out));
    });
  });
  await new Promise((ok) => engine.listen(0, "127.0.0.1", ok));
  process.env.MNM_TEST_T3 = String(engine.address().port);

  const opts = { pollMs: 50, waits: [50, 200], ...options };
  let server = await startServer(0, opts);
  const port = server.address().port;
  const stop = () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); });
  const until = async (what, look, ms = 60000) => {
    for (const end = Date.now() + ms; ;) {
      const out = await look();
      if (out) return out;
      if (Date.now() > end) throw new Error(`Waited in vain for ${what}`);
      await new Promise((ok) => setTimeout(ok, 25));
    }
  };
  const api = {
    url: `http://127.0.0.1:${port}`, port, project, runs, asked, held, until, stop, refuse: null,
    start: async () => { server = await startServer(port, opts); },
    /** Lets somebody who is held go on. They may still have to start, and are held until then: let go too early, they would never show up here. */
    go: async (name) => { const on = await until(`${name} to be at work`, () => waiting.get(name)); held.delete(name); waiting.delete(name); on(); },
    /** The time for a question is up. */
    expire: (id, wait) => runs.get(id).waits.get(wait).answer(null),
    events: (id) => { try { return fs.readFileSync(runFile(runName(id)), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } },
    last: () => [...runs.values()].at(-1),
    async close() {
      for (const r of runs.values()) { if (!ENDED.includes(r.status) && !api.events(r.id).some((e) => e.type === "end")) r.t3?.cancel("The test is over"); await r.done; }
      await stop();
      engine.closeAllConnections();
      await new Promise((ok) => engine.close(ok));
      delete process.env.MNM_TEST_T3;
    },
  };
  return api;
}
