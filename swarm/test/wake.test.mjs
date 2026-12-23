// The end of a run in the thread of the agent that started it: it arrives mid-turn, falls back to the queue, and doesn't come when the agent read it already.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { note } from "../mnm/run/runs.mjs";
import { outcome, wake } from "../mnm/contact/wake.mjs";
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
