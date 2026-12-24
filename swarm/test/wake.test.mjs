// The end of a run in the thread of the agent that started it: it arrives mid-turn, falls back to the queue, and doesn't come when the agent read it already.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { note } from "../mnm/run/runs.mjs";
import { sendNow } from "../mnm/contact/steer.mjs";
import { outcome, stuck, wake } from "../mnm/contact/wake.mjs";
import { tmp } from "./fake-swarm.mjs";

/** Plays T3 Code's server: a ticket for the session's token, then one answer on the socket for each command. */
async function fakeServer(answer) {
  const commands = [];
  const server = http.createServer((req, res) => {
    const ok = req.method === "POST" && req.url === "/api/auth/websocket-ticket" && req.headers.authorization === "Bearer tok";
    res.writeHead(ok ? 200 : 401).end(ok ? JSON.stringify({ ticket: "tk" }) : "");
  });
  server.on("upgrade", (req, socket) => {
    const url = new URL(req.url, "http://x");
    const accept = crypto.createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.on("error", () => {});
    socket.on("data", (buf) => {
      if ((buf[0] & 0x0f) !== 1) return socket.end(); // only text, and a close ends it
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) { len = buf.readUInt16BE(2); at = 4; }
      const mask = buf.subarray(at, at + 4), body = buf.subarray(at + 4, at + 4 + len).map((b, i) => b ^ mask[i % 4]);
      const request = JSON.parse(Buffer.from(body).toString());
      commands.push({ query: Object.fromEntries(url.searchParams), request });
      const out = Buffer.from(JSON.stringify({ _tag: "Exit", requestId: request.id, exit: answer(request) }));
      socket.write(Buffer.concat([Buffer.from(out.length < 126 ? [0x81, out.length] : [0x81, 126, out.length >> 8, out.length & 255]), out]));
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const home = fs.mkdtempSync(path.join(tmp, "t3-"));
  fs.mkdirSync(path.join(home, "userdata"));
  fs.writeFileSync(path.join(home, "userdata/server-runtime.json"), JSON.stringify({ origin: `http://127.0.0.1:${server.address().port}` }));
  process.env.T3CODE_HOME = home;
  return { commands, close: () => { server.closeAllConnections(); server.close(); } };
}

/** Plays the t3 command line: a session for `auth session issue`, "ok" for the rest. */
const cli = (calls, issue = () => JSON.stringify({ sessionId: "s1", token: "tok" })) => async (args) => {
  calls.push(args);
  return args[0] === "auth" && args[2] === "issue" ? issue() : "ok";
};

const ended = (run, thread) => {
  note(run, { type: "start", goal: "g", runId: `t3-${run}`, wake: thread });
  note(run, { type: "end", ok: true, answer: { decision: "Use A.", why: "w", claims: [], rejected: [], unsure: [], next: [] } });
};

test("the end of a run steers the agent's turn that is running, the way the user's own Send does, and leaves no session behind", async () => {
  const server = await fakeServer(() => ({ _tag: "Success", value: { sequence: 1 } })), calls = [];
  try {
    ended("w-steer", "a1-b2");
    await wake("a1-b2", "w-steer", cli(calls));
    assert.equal(server.commands.length, 1);
    const [{ query, request }] = server.commands;
    assert.deepEqual(query, { wsTicket: "tk", orchestrationProtocol: "2" });
    assert.equal(request.tag, "orchestration.dispatchCommand");
    const c = request.payload;
    assert.equal(c.type, "message.dispatch"); assert.equal(c.threadId, "a1-b2");
    assert.equal(c.deliveryIntent, "auto", "auto: starts an idle thread, steers a running turn");
    assert.deepEqual(c.dispatchMode, { type: "start_immediately" });
    for (const key of ["commandId", "messageId", "attachments", "createdBy", "creationSource"]) assert.ok(c[key] !== undefined, `T3 Code needs ${key}`);
    assert.match(c.text, /^From MnM, not from the user: run w-steer ended\. Use A\./);
    assert.ok(!calls.some((a) => a[0] === "thread"), "not queued as well");
    assert.deepEqual(calls.at(-1), ["auth", "session", "revoke", "s1"]);
    assert.ok(calls[0].includes("orchestration:operate"));
    await wake("a1-b2", "w-steer", cli(calls));
    assert.equal(server.commands.length, 1, "once");
  } finally { server.close(); }
});

test("a message for one turn goes into that turn or nowhere: it never waits in the queue, and isn't sent once the turn is over", async () => {
  const server = await fakeServer(() => ({ _tag: "Success", value: {} })), calls = [];
  try {
    await sendNow("a1-b2", "hi", { t3: cli(calls), turn: "run:1", still: () => true });
    const c = server.commands[0].request.payload;
    assert.deepEqual(c.dispatchMode, { type: "steer_active", targetRunId: "run:1" });
    assert.equal(c.deliveryIntent, undefined, "auto would queue it");
    await assert.rejects(sendNow("a1-b2", "hi", { t3: cli(calls), turn: "run:1", still: async () => false }), (e) => e.maybeSent === false);
    assert.equal(server.commands.length, 1);
    assert.deepEqual(calls.at(-1), ["auth", "session", "revoke", "s1"]);
  } finally { server.close(); }
});

test("where T3 Code can't steer, the end waits in the queue for the agent's next turn, as before", async () => {
  const server = await fakeServer(() => ({ _tag: "Failure", cause: [{ _tag: "Die", defect: "Expected \"auto\"" }] }));
  try {
    for (const [run, issue] of [["w-old", () => { throw new Error("no such command: auth"); }], ["w-refused", undefined]]) {
      const calls = [];
      ended(run, "a1-b2");
      await wake("a1-b2", run, cli(calls, issue));
      const queued = calls.filter((a) => a[0] === "thread");
      assert.equal(queued.length, 1, run);
      assert.deepEqual(queued[0].slice(0, 3), ["thread", "send", "a1-b2"]);
      assert.match(queued[0][3], new RegExp(`^From MnM, not from the user: run ${run} ended`));
    }
    assert.equal(server.commands.length, 1, "the old T3 never got a session, so it was never asked");
  } finally { server.close(); }
});

test("an agent that read the ending itself with wait or result gets no message about it; another thread's reading doesn't count", async () => {
  const server = await fakeServer(() => ({ _tag: "Success", value: {} }));
  const swarm = (thread, ...args) => spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), ...args], { encoding: "utf8", env: { ...process.env, T3CODE_THREAD_ID: thread } });
  try {
    for (const how of ["result", "wait"]) {
      const run = `w-read-${how}`, calls = [];
      ended(run, "a1-b2");
      assert.match(swarm("someone-else", how, run).stdout, /MNM ANSWER/);
      assert.match(swarm("a1-b2", how, run).stdout, /MNM ANSWER/);
      await wake("a1-b2", run, cli(calls));
      assert.deepEqual(calls, [], how);
    }
    assert.equal(server.commands.length, 0);
    // Read while it was still going on, nothing is known yet: the end still comes.
    note("w-early", { type: "start", goal: "g", runId: "t3-w-early", wake: "a1-b2" });
    assert.match(swarm("a1-b2", "result", "w-early").stdout, /still going on/);
    note("w-early", { type: "end", ok: true, summary: "Done." });
    await wake("a1-b2", "w-early", cli([]));
    assert.equal(server.commands.length, 1);
  } finally { server.close(); }
});

test("outcome keeps the full two-part sentence including next check when decision plus lead exceeds 400 characters", () => {
  const run = "w-long-lead";
  const decision = "The proposed global caching layer did not improve overall page load latency across standard desktop traffic and should not be shipped.";
  const bestLead = {
    finding: "precomputing the first above-the-fold payload reduced median first-byte latency on mobile devices",
    scope: "low-bandwidth mobile sessions during the two weeks of the test",
    effect: "32% faster initial render",
    strength: "suggestive",
    verifyNext: "run a 200-user randomized split test on 3G connections",
  };
  note(run, { type: "start", goal: "Speed up page loads", runId: `t3-${run}` });
  note(run, { type: "end", ok: true, answer: { decision, why: "w", claims: [], rejected: [], unsure: [], next: [], askedStatus: "failed", bestLead } });
  const text = outcome(run);
  assert.ok(text.length > 400, text);
  assert.ok(text.includes(`next check: ${bestLead.verifyNext}.`), text);
});

test("an agent of a run that is done is shut down, unless it works again or somebody wrote to it", async () => {
  const { busy, rest, settle } = await import("../mnm/agents/rest.mjs");
  const server = await fakeServer(() => ({ _tag: "Success", value: { sequence: 1 } })), looked = [];
  const t3 = (thread) => async (args) => { if (args[0] !== "thread") return cli([])(args); looked.push(args[2]); return JSON.stringify({ thread }); };
  const soon = () => new Promise((ok) => setTimeout(ok, 400));
  try {
    rest("w1", { pause: 1, t3: t3({ latestRunId: "r7", activeRunId: null, settled: false }) });
    await soon();
    const { commandId, ...sent } = server.commands[0].request.payload;
    assert.ok(commandId);
    assert.deepEqual(sent, { type: "thread.settle", threadId: "w1", expectedLatestRunId: "r7" }, "T3 Code refuses it when another run came in between");
    rest("w2", { pause: 50, t3: t3({ latestRunId: "r8", activeRunId: null }) }); busy("w2");
    await soon();
    assert.ok(!looked.includes("w2"), "it got more work meanwhile");
    for (const t of [{ latestRunId: "r9", activeRunId: "r9" }, { latestRunId: "r9", settled: true }, {}]) assert.equal(await settle("w3", { t3: t3(t) }), false, JSON.stringify(t));
    assert.equal(server.commands.length, 1);
  } finally { server.close(); }
});

const sql = await import("node:sqlite").catch(() => null);
test("kit long --wake answers at once, and its end reaches only the turn that asked", { skip: !sql }, async () => {
  const server = await fakeServer(() => ({ _tag: "Success", value: { sequence: 1 } })), home = process.env.T3CODE_HOME, P = "orchestration_v2_projection_", dir = path.join(home, "work");
  const db = (f) => { const d = new sql.DatabaseSync(path.join(home, "userdata/statev2.sqlite")); try { return f(d); } finally { d.close(); } }, until = async (f) => { for (let i = 0; i < 200 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); return f(); };
  fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, "slow.mjs"), "setTimeout(() => { console.log('best 42'); process.exit(3); }, 1500);");
  fs.writeFileSync(path.join(home, "t3.mjs"), 'console.log(JSON.stringify({ sessionId: "s1", token: "tok" }));');
  db((d) => d.exec(`CREATE TABLE workflow_runs (run_id, workflow, status, ended_at); CREATE TABLE workflow_steps (run_id, name, kind, status, thread_id, turn_id, ended_at);
    CREATE TABLE ${P}runs (run_id, status, provider_thread_id, payload_json); CREATE TABLE ${P}threads (thread_id, title, payload_json);
    CREATE TABLE ${P}provider_threads (provider_thread_id, provider_session_id); CREATE TABLE ${P}provider_sessions (provider_session_id, payload_json);
    CREATE TABLE ${P}turn_items (run_id, ordinal INTEGER, type, status, payload_json);
    INSERT INTO workflow_runs VALUES ('r', 'mnm-swarm', 'running', NULL); INSERT INTO workflow_steps VALUES ('r', 's', 'agent', 'running', 'th', 'tu', NULL);
    INSERT INTO ${P}runs VALUES ('tu', 'running', 'p', '{"startedAt":"2026-12-20T12:00:00Z"}'); INSERT INTO ${P}threads VALUES ('th', 'x', '{}');
    INSERT INTO ${P}provider_threads VALUES ('p', 'ps'); INSERT INTO ${P}provider_sessions VALUES ('ps', '{"capabilities":{"turns":{"supportsActiveSteering":true}}}');`));
  const { KIT } = await import("../mnm/kit/kit.mjs"), { spawn } = await import("node:child_process");
  const kit = (thread, ...a) => new Promise((done) => {
    const t = Date.now(), p = spawn(process.execPath, [KIT, "long", ...a], { cwd: dir, env: { ...process.env, MNM_HOME: path.join(home, "mnm"), MNM_T3: path.join(home, "t3.mjs"), T3CODE_THREAD_ID: thread, MNM_CHECKS: "9", MNM_HEADROOM: "0", MNM_SLOT_COOLDOWN: "0" } });
    let out = ""; p.stdout.on("data", (b) => { out += b; }).on("end", () => done({ out, ms: Date.now() - t }));
  });
  try {
    const first = await kit("th", "--wake", "--", "node", "slow.mjs");
    assert.match(first.out, /Go on with other work: a message comes/); assert.ok(first.ms < 1500, `${first.ms} ms`);
    assert.ok(await until(() => server.commands.length), "the message came");
    const { payload } = server.commands[0].request;
    assert.equal(payload.threadId, "th"); assert.deepEqual(payload.dispatchMode, { type: "steer_active", targetRunId: "tu" });
    assert.match(payload.text, /has ended, and it FAILED\.\nbest 42\n\[exit 3/);
    assert.match((await kit("nobody", "--wake", "--", "node", "slow.mjs")).out, /no message can reach you here[^]*kit long l\w+/);
    const late = await kit("th", "--wake", "--", "node", "slow.mjs"), id = /kit long (\w+)/.exec(late.out)[1];
    db((d) => d.exec(`UPDATE ${P}runs SET status = 'completed'`));
    assert.match((await kit("th", id)).out, /best 42/);
    await new Promise((r) => setTimeout(r, 1500));
    assert.equal(server.commands.length, 1, "nobody is started again after their turn");
  } finally { server.close(); }
});

test("a message that T3 Code did not take is sent again the next time, not counted as said", async () => {
  const calls = [];
  await stuck("a1-b2", "w-lost", "It stands.", async () => { throw new Error("T3 Code is not running"); });
  await stuck("a1-b2", "w-lost", "It stands.", cli(calls));
  await stuck("a1-b2", "w-lost", "It stands.", cli(calls));
  assert.equal(calls.filter((a) => a[1] === "send").length, 1);
});

test("a message whose time was up may have arrived, so it is not said again", async () => {
  let sent = 0;
  const slow = async () => { sent++; throw Object.assign(new Error("Command failed"), { maybeSent: true }); };
  for (let i = 0; i < 3; i++) await stuck("a1-b2", "w-slow", "It stands.", slow);
  assert.equal(sent, 1);
});

test("a T3 command that ran out of time says that it may have been done", async () => {
  const { t3Async } = await import("../mnm/basics/t3.mjs"), old = process.env.MNM_T3, cmd = path.join(tmp, "slow-t3.mjs");
  fs.writeFileSync(cmd, "if (process.argv[2] === 'fail') process.exit(3); setTimeout(() => {}, 20000);\n");
  process.env.MNM_T3 = cmd;
  try {
    await assert.rejects(t3Async(["thread"], { timeout: 300 }), (e) => e.maybeSent === true);
    await assert.rejects(t3Async(["fail"]), (e) => e.maybeSent === false);
  } finally { process.env.MNM_T3 = old; }
});
