import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { retire, startServer } from "../app/server.mjs";
import { folder, repo } from "./helpers.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-srv-"));
process.env.MNM_HOME = dir;
let server, port;
before(async () => { server = await startServer(0, { pollMs: 20 }); port = server.address().port; });
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const call = (method, url, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: "127.0.0.1", port, method, path: url, headers: { "X-MnM": "1", ...headers } }, (res) => {
    let text = ""; res.on("data", (c) => (text += c)); res.on("end", () => resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null }));
  });
  req.on("error", reject); req.end(body === undefined ? undefined : JSON.stringify(body));
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("wrong Origin or Host is refused, a missing X-MnM is refused, a good Origin works", async () => {
  assert.equal((await call("GET", "/api/health", { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await call("GET", "/api/health", { headers: { Origin: "http://localhost.evil.example" } })).status, 403);
  assert.equal((await call("GET", "/api/health", { headers: { Host: "evil.example" } })).status, 403);
  assert.equal((await call("PUT", "/api/config", { headers: { "X-MnM": "0" }, body: {} })).status, 403);
  assert.equal((await call("GET", "/api/health", { headers: { Origin: "t3code://app" } })).status, 200);
  assert.equal((await call("OPTIONS", "/api/config", { headers: { Origin: `http://127.0.0.1:${port}` } })).status, 204, "its own page");
  for (const Origin of ["http://localhost:5173", "http://127.0.0.1:3000", "http://127.0.0.1", "null", "file://"]) {
    assert.equal((await call("OPTIONS", "/api/config", { headers: { Origin } })).status, 403, `${Origin} is some other app on this computer`);
    assert.equal((await call("GET", "/api/runs", { headers: { Origin } })).status, 403, Origin);
  }
  assert.equal((await call("OPTIONS", "/api/config", { headers: { Origin: "https://evil.example" } })).status, 403);
});

test("a second server says whether the first one is MnM's, and doesn't call that a failure", async () => {
  await assert.rejects(startServer(port), (e) => e.ours === true && /MnM's server is running already/.test(e.message));
  const other = http.createServer((req, res) => res.end("hello")).listen(0, "127.0.0.1");
  await new Promise((r) => other.once("listening", r));
  await assert.rejects(startServer(other.address().port), (e) => e.ours === false && /another program/.test(e.message));
  other.closeAllConnections(); other.close();
});

test("an older server that is busy is still asked to make way", async () => {
  let quit = false;
  const old = http.createServer((req, res) => {
    if (req.url.endsWith("/quit")) { quit = true; res.end("{}"); old.close(); return old.closeAllConnections(); }
    setTimeout(() => res.end('{"ok":true,"build":"older"}'), 1500);
  }).listen(0, "127.0.0.1");
  await new Promise((r) => old.once("listening", r));
  await retire(old.address().port);
  assert.equal(quit, true);
});

test("T3 Code's window can read every answer, though it takes its own Origin off the request", async () => {
  for (const url of ["/api/stream", "/api/health", "/api/runs"]) {
    const res = await fetch(`http://127.0.0.1:${port}${url}`);
    assert.equal(res.headers.get("access-control-allow-origin"), "t3code://app", url);
    await res.body.cancel();
  }
});

test("config: unknown keys and wrong types are rejected, only overrides are stored", async () => {
  for (const bad of [{ nope: 1 }, { workers: "4" }, { quotaFloor: { council: 101 } }, { roles: { council: "x" } }, { effort: { worker: { easy: 1 } } }, [1]])
    assert.equal((await call("PUT", "/api/config", { body: bad })).status, 400, JSON.stringify(bad));
  const r = await call("PUT", "/api/config", { body: { workers: 2, roles: { worker: ["*deepseek*"] } } });
  assert.equal(r.status, 200);
  assert.equal(r.json.workers, 2);
  assert.deepEqual(r.json.roles.worker, ["*deepseek*"]);
  assert.ok(r.json.roles.council.length > 0);
  assert.deepEqual(r.json.roles.reviewer, r.json.roles.council);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, "swarm.json"), "utf8")), { workers: 2, roles: { worker: ["*deepseek*"] } });
});

test("a run's own settings are checked before it starts, and go along with it", async () => {
  const caches = path.join(dir, "caches"), sent = [];
  fs.mkdirSync(caches);
  fs.writeFileSync(path.join(caches, "c.json"), JSON.stringify({ enabled: true, status: "ready", instanceId: "c", models: [{ slug: "claude-opus-5-5" }] }));
  process.env.MNM_T3_CACHES = caches;
  const own = await startServer(0, { t3: async (a) => { if (a[0] === "workflow") sent.push(JSON.parse(a.at(-1))); return '{"runId":"r1"}'; } });
  const project = repo({ a: "1" });
  const start = (options) => fetch(`http://127.0.0.1:${own.address().port}/api/runs`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify({ project, goal: "g", options }) }).then((r) => r.status);
  assert.equal(await start({ only: ["nobody"] }), 400);
  assert.equal(await start({ nope: true }), 400);
  assert.equal(await start({ only: ["claude-opus-5-5"], harshTests: false }), 202);
  assert.equal(await start(), 202);
  assert.deepEqual(sent.map((s) => s.options), [{ only: ["claude-opus-5-5"], harshTests: false }, undefined]);
  own.closeAllConnections(); own.close();
});

test("a finished job can be gone on with: the tap starts a run that knows it, and the list says whose continuation it is", async () => {
  const caches = path.join(dir, "caches-go-on");
  fs.mkdirSync(caches, { recursive: true });
  fs.writeFileSync(path.join(caches, "c.json"), JSON.stringify({ enabled: true, status: "ready", instanceId: "c", models: [{ slug: "claude-opus-5-5" }] }));
  process.env.MNM_T3_CACHES = caches;
  const sent = [], own = await startServer(0, { t3: async (a) => { if (a[0] === "workflow") sent.push(JSON.parse(a.at(-1))); return '{"runId":"r0000000000child"}'; } });
  const project = repo({ a: "1" }), runs = path.join(dir, "runs"), line = (e) => JSON.stringify({ at: "2026-01-01T00:00:00Z", ...e });
  fs.mkdirSync(runs, { recursive: true });
  fs.writeFileSync(path.join(runs, "older.jsonl"), [line({ type: "start", goal: "Which cache?", mode: "plan", project, thread: "t-1" }), line({ type: "end", ok: true, summary: "Redis.", answer: { decision: "Redis.", why: "Fast.", claims: [], rejected: [], unsure: ["Cost at scale"], next: [] } }), ""].join("\n"));
  fs.writeFileSync(path.join(runs, "going.jsonl"), line({ type: "start", goal: "g", project }) + "\n");
  fs.writeFileSync(path.join(runs, "child.jsonl"), line({ type: "start", goal: "g", project, parent: "older" }) + "\n");
  const goOn = (id, text) => fetch(`http://127.0.0.1:${own.address().port}/api/runs/${id}/continue`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify({ text }) }).then(async (r) => [r.status, await r.json()]);
  assert.equal((await goOn("older", ""))[0], 400);
  assert.equal((await goOn("nothing", "more"))[0], 404);
  assert.match((await goOn("going", "more"))[1].error, /still going/);
  assert.deepEqual(await goOn("older", "But the cost turned out low"), [202, { ok: true, run: "0000000child", parent: "older" }]);
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].parent, sent[0].thread, sent[0].from, sent[0].options], ["older", "t-1", "user", { mode: "plan" }]);
  assert.match(sent[0].goal, /^But the cost turned out low/); assert.match(sent[0].notes, /Left open\n- Cost at scale/);
  const { json } = await call("GET", "/api/runs");
  fs.rmSync(runs, { recursive: true });
  assert.equal(json.find((r) => r.id === "child").parent, "older"); assert.equal(json.find((r) => r.id === "older").parent, null);
  own.closeAllConnections(); own.close();
});

test("a job that can't start says why", async () => {
  let says = null;
  const own = await startServer(0, { t3: async () => { if (says) throw new Error(says); return '{"runId":"r1"}'; } });
  const start = (project) => fetch(`http://127.0.0.1:${own.address().port}/api/runs`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify({ project, goal: "g" }) }).then(async (r) => [r.status, await r.json()]);
  assert.deepEqual(await start(folder({ a: "1" })), [400, { error: "This folder isn't a git project. Choose another one.", advice: true }]);
  const bare = folder({ a: "1" });
  execFileSync("git", ["init", "--quiet"], { cwd: bare });
  assert.match((await start(bare))[1].error, /no commits yet/);
  const project = repo({ a: "1" });
  assert.equal((await start(project))[0], 202);
  says = "T3 Code isn't open";
  assert.deepEqual(await start(project), [502, { error: "T3 Code isn't open" }]);
  own.closeAllConnections(); own.close();
});

test("the panel can ask for a newer version without installing it, and hears why an update can't start", async () => {
  const did = [], now = { commit: "a".repeat(40), current: false, newer: null };
  const update = {
    state: () => now, ask: async (o) => { did.push(["look", o.again]); now.current = true; },
    updateNow: async () => { did.push(["install"]); throw Object.assign(new Error("A job is going on."), { status: 409 }); },
  };
  const own = await startServer(0, { update }), to = (method, path, headers = { "X-MnM": "1" }) => fetch(`http://127.0.0.1:${own.address().port}/api/update${path}`, { method, headers, ...(method === "POST" && { body: "{}" }) }).then(async (r) => [r.status, await r.json()]);
  const { version } = JSON.parse(fs.readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  assert.deepEqual(await to("GET", ""), [200, { ...now, version }]);
  assert.deepEqual(did, [], "opening Settings asks nobody");
  assert.equal((await to("POST", "/check"))[1].current, true);
  assert.deepEqual(await to("POST", ""), [409, { error: "A job is going on." }]);
  assert.deepEqual(did, [["look", true], ["install"]]);
  assert.equal((await to("POST", "", {}))[0], 403);
  own.closeAllConnections(); own.close();
});

test("a run id cannot leave the runs folder", async () => {
  fs.writeFileSync(path.join(dir, "secret.jsonl"), '{"type":"start"}\n');
  for (const id of ["..%2Fsecret", "%2e%2e%2fsecret", "a.b", "A", "x".repeat(65), "%ZZ"])
    assert.equal((await call("GET", `/api/runs/${id}`)).status, 400, id);
  assert.equal((await call("GET", "/api/runs/nothing-here")).status, 404);
});

test("the list of runs says which ones have a question open", async () => {
  const runs = path.join(dir, "runs"), q = (id, state) => JSON.stringify({ type: "question", id, state });
  fs.mkdirSync(runs);
  fs.writeFileSync(path.join(runs, "asks.jsonl"), [q("a", "open"), q("b", "open"), q("a", "answered"), ""].join("\n"));
  const { json } = await call("GET", "/api/runs");
  fs.rmSync(runs, { recursive: true });
  assert.deepEqual(json.map((r) => [r.id, r.waiting]), [["asks", 1]]);
});

test("the stream waits for half-written lines and picks up new files and a missing folder", async () => {
  const got = [];
  const req = http.get({ host: "127.0.0.1", port, path: "/api/stream" }, (res) => {
    res.on("data", (c) => got.push(...[...c.toString().matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]))));
  });
  await wait(100);
  fs.mkdirSync(path.join(dir, "runs"));
  const f = path.join(dir, "runs", "r1.jsonl");
  fs.writeFileSync(f, '{"type":"phase","phase":"plan"}\n{"type":"ph');
  await wait(150);
  assert.deepEqual(got.map((g) => g.event.phase), ["plan"]);
  fs.appendFileSync(f, 'ase","phase":"build"}\n');
  await wait(150);
  req.destroy();
  assert.deepEqual(got.map((g) => [g.run, g.event.phase]), [["r1", "plan"], ["r1", "build"]]);
  assert.equal((await call("GET", "/api/runs/r1")).json.events.length, 2);
});

test("finds the thread of an agent that is still at work, once, and says so in the log", async () => {
  const asked = [];
  const t3 = async (args) => { asked.push(args.join(" ")); return JSON.stringify({ steps: [{ name: "lead", threadId: "workflow:abc" }, { name: "start", threadId: null }] }); };
  const own = await startServer(0, { t3, pollMs: 20, waits: [5, 5] }), file = path.join(dir, "runs", "findthread.jsonl");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const write = (...events) => fs.appendFileSync(file, events.map((e) => JSON.stringify(e) + "\n").join(""));
  const threads = () => fs.readFileSync(file, "utf8").split("\n").filter((l) => l.includes('"type":"thread"')).map((l) => JSON.parse(l));
  const look = () => fetch(`http://127.0.0.1:${own.address().port}/api/runs/findthread`).then((r) => r.json());
  try {
    write({ type: "start", runId: "t3run" }, { type: "thinking", who: "Lead", step: "lead" });
    await look();
    for (let i = 0; i < 100 && !threads().length; i++) await new Promise((r) => setTimeout(r, 10));
    assert.deepEqual(threads().map((e) => [e.step, e.thread]), [["lead", "workflow:abc"]]);
    assert.equal(asked[0], "workflow show t3run --json");
    await look();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(threads().length, 1);
    write({ type: "said", who: "Lead" }, { type: "end" });
    await look();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(asked.length, 1);
  } finally { own.closeAllConnections(); own.close(); }
});

test("reviewers follow the council until the user gives them a list of their own", async () => {
  const { loadConfig } = await import("../mnm/basics/config.mjs"), { rank } = await import("../mnm/models/router.mjs");
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-roles-")), "swarm.json");
  const models = ["claude-opus-5-5", "gemini-4-neon"].map((model) => ({ id: `x:${model}`, model, instanceId: "x", family: model.split("-")[0], efforts: ["high"] }));
  const who = (role) => rank({ role, models, config: loadConfig(file) }).map((m) => m.model);
  fs.writeFileSync(file, JSON.stringify({ roles: { council: ["claude-opus-5-5"] } }));
  assert.deepEqual(who("reviewer"), ["claude-opus-5-5"]);
  fs.writeFileSync(file, JSON.stringify({ roles: { council: ["claude-opus-5-5"], reviewer: ["gemini-4-neon"] } }));
  assert.deepEqual([who("council"), who("reviewer")], [["claude-opus-5-5"], ["gemini-4-neon"]]);
});

test("the first-run screen sees what is missing, and looking saves nothing", async () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-first-")), old = { ...process.env };
  const put = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(data)); };
  const settings = path.join(at, "t3/userdata/settings.json"), look = async () => (await call("GET", "/api/setup")).json;
  Object.assign(process.env, { MNM_HOME: path.join(at, "mnm"), T3CODE_HOME: path.join(at, "t3"), MNM_T3_CACHES: path.join(at, "t3/caches"), AA_API_KEY: "" });
  try {
    assert.deepEqual(await look(), { fresh: true, set: [], workflows: null, usage: [], scoresKey: false });
    put(settings, { workflowsEnabled: false });
    put(path.join(at, "t3/caches/c.json"), { enabled: true, displayName: "Claude", usageLimits: { needsUsageAccess: true } });
    assert.deepEqual(await look(), { fresh: true, set: [], workflows: false, usage: ["Claude"], scoresKey: false });
    assert.equal(fs.existsSync(process.env.MNM_HOME), false);
    put(settings, { workflowsEnabled: true });
    await call("PUT", "/api/config", { body: { roles: { reviewer: ["claude-opus-5-5"] } } });
    const then = await look();
    assert.deepEqual([then.fresh, then.set, then.workflows], [false, ["roles", "roles.reviewer"], true]);
    for (const key of [undefined, "short", "two words here", "x".repeat(201)])
      assert.equal((await call("POST", "/api/setup/scores-key", { body: { key } })).status, 400);
  } finally {
    for (const k of ["MNM_HOME", "T3CODE_HOME", "MNM_T3_CACHES", "AA_API_KEY"]) if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k];
    fs.rmSync(at, { recursive: true, force: true });
  }
});

test("what the user says about MnM is noted, and sending needs the version they saw and the setting", async () => {
  const post = (what, body) => call("POST", `/api/improve${what}`, { body });
  assert.equal((await post("", { text: " " })).status, 400);
  const { json } = await post("", { text: "Please let me sort the history by project", wish: true });
  const [item] = json.items;
  assert.deepEqual([item.kind, item.by, item.state], ["wish", "user", "new"]);
  assert.equal((await post("/send", { id: item.id })).status, 400);
  assert.equal((await call("GET", "/api/config")).json.contribute, "ask", "nothing is sent by itself before it is chosen");
  await call("PUT", "/api/config", { body: { contribute: "off" } });
  assert.equal((await post("/fix", {})).status, 400);
  assert.equal((await post("/fix", { id: item.id })).status, 409);
  const off = await post("/send", { id: item.id, print: "x" });
  assert.deepEqual([off.status, /off/.test(off.json.error)], [409, true]);
  assert.equal((await call("PUT", "/api/config", { body: { contribute: "always" } })).status, 400);
  assert.deepEqual((await post("/drop", { id: item.id })).json.items, []);
  assert.deepEqual((await call("GET", "/api/improve")).json.items, []);
});

test("a waiting panel: a panel that puts it in by itself is told so, an older one is told to restart", async () => {
  fs.mkdirSync(path.join(dir, "t3-next"), { recursive: true }); fs.writeFileSync(path.join(dir, "t3-next/index.html"), "new");
  try {
    const now = (await call("GET", "/api/health?v=2")).json, old = (await call("GET", "/api/health")).json;
    assert.equal(now.waiting, true); assert.match(now.news, /by itself/); assert.match(old.news, /Restart T3 Code/);
  } finally { fs.rmSync(path.join(dir, "t3-next"), { recursive: true, force: true }); }
  assert.deepEqual([(await call("GET", "/api/health?v=2")).json.waiting, (await call("GET", "/api/health?v=2")).json.news], [false, null]);
});

test("report route validates run id and file name and returns 404 when missing", async () => {
  const runs = path.join(dir, "runs");
  fs.mkdirSync(runs, { recursive: true });
  fs.writeFileSync(path.join(runs, "r-rep.jsonl"), '{"type":"start"}\n');
  try {
    assert.equal((await call("GET", "/api/runs/missing-run/report")).status, 404);
    assert.equal((await call("GET", "/api/runs/BAD_ID/report")).status, 400);
    assert.equal((await call("GET", "/api/runs/r-rep/report")).status, 404);
    for (const bad of ["", "../x", "BAD", "a.b"]) {
      assert.equal((await call("GET", `/api/runs/r-rep/report?file=${encodeURIComponent(bad)}`)).status, 400, bad);
    }
  } finally {
    fs.rmSync(runs, { recursive: true, force: true });
  }
});

test("a limit window that has started over is no longer shown as used up", async () => {
  const caches = path.join(dir, "caches-reset");
  fs.mkdirSync(caches);
  const w = (id, usedPercent, hours) => ({ id, label: id, usedPercent, resetsAt: new Date(Date.now() + hours * 3600000).toISOString() });
  fs.writeFileSync(path.join(caches, "c.json"), JSON.stringify({ enabled: true, status: "ready", instanceId: "c", models: [{ slug: "claude-opus-5-5" }],
    usageLimits: { windows: [w("five_hour", 100, -1), w("seven_day", 30, 48)] } }));
  const old = process.env.MNM_T3_CACHES;
  process.env.MNM_T3_CACHES = caches;
  try {
    const { quota } = (await call("GET", "/api/models")).json.providers[0];
    assert.deepEqual([quota.left, quota.label], [70, "seven_day"]);
  } finally { if (old === undefined) delete process.env.MNM_T3_CACHES; else process.env.MNM_T3_CACHES = old; }
});

test("runs cancelled in T3 Code without an end event show as stopped in the API once settled", async () => {
  const sql = await import("node:sqlite").catch(() => null);
  if (!sql) return;
  const t3 = folder({ "userdata/x": "" }), prev = process.env.T3CODE_HOME, runs = path.join(dir, "runs");
  const db = new sql.DatabaseSync(path.join(t3, "userdata/statev2.sqlite"));
  db.exec("CREATE TABLE workflow_runs (run_id, status, detail, ended_at)");
  const old = new Date(Date.now() - 60000).toISOString(), fresh = new Date(Date.now() - 1000).toISOString();
  db.prepare("INSERT INTO workflow_runs VALUES (?, 'cancelled', 'Nobody asked for this', ?)").run("wf-stale", old);
  db.prepare("INSERT INTO workflow_runs VALUES (?, 'cancelled', 'Just stopped', ?)").run("wf-fresh", fresh);
  db.close();
  fs.mkdirSync(runs, { recursive: true });
  fs.writeFileSync(path.join(runs, "stale-run.jsonl"), `${JSON.stringify({ type: "start", runId: "wf-stale", goal: "Old" })}\n${JSON.stringify({ type: "phase", phase: "review" })}\n`);
  fs.writeFileSync(path.join(runs, "fresh-run.jsonl"), `${JSON.stringify({ type: "start", runId: "wf-fresh", goal: "New" })}\n${JSON.stringify({ type: "phase", phase: "review" })}\n`);
  process.env.T3CODE_HOME = t3;
  try {
    const list = (await call("GET", "/api/runs")).json;
    const stale = list.find((r) => r.id === "stale-run"), just = list.find((r) => r.id === "fresh-run");
    assert.equal(stale.phase, "done");
    assert.equal(stale.endedAt, old);
    assert.equal(stale.ok, false);
    assert.equal(just.phase, "review");
    assert.equal(just.endedAt, null);

    const detail = (await call("GET", "/api/runs/stale-run")).json;
    const end = detail.events.findLast((e) => e.type === "end");
    assert.equal(end.summary, "Nobody asked for this");
    assert.match(end.plain, /Stopped before it was finished\. Nobody asked for this/);
  } finally {
    if (prev === undefined) delete process.env.T3CODE_HOME; else process.env.T3CODE_HOME = prev;
    fs.rmSync(runs, { recursive: true, force: true });
  }
});
