// The panel's buttons against the real names: what the workflow calls its questions has to get through the server to T3 Code.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { note } from "../mnm/runs.mjs";
import { answer } from "../mnm/talk.mjs";
import { passOn, stuck } from "../mnm/wake.mjs";
import { startServer } from "../server.mjs";
import { localFetch, sized, swarm } from "./fake-swarm.mjs";

test("every question a run asks can be answered from the panel, with a button and in the user's own words", async () => {
  const sent = [], lead = ({ dir }) => ({ decision: "A", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: dir });
  const { events } = await swarm({
    ...sized("small", [{ question: "Faster at what?", choices: ["Reading", "Writing"] }, { question: "Why that?", choices: ["Users wait"] }]), lead, referee: () => ({ verdicts: [] }),
  }, { "Faster at what?": "Reading", "Why that?": "You decide" }, { config: { mode: "plan" } });
  const asked = events.filter((e) => e.type === "question" && e.state === "open");
  assert.equal(asked.length, 2);
  const server = await startServer(0, { t3: async (a) => { sent.push(a); return "ok"; } });
  const answer = (body) => localFetch(`http://127.0.0.1:${server.address().port}/api/runs/r-real/answer`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify(body) });
  try {
    note("r-real", { type: "start", goal: "g", project: "/p", runId: "run_1" });
    for (const q of asked) {
      note("r-real", q);
      for (const body of [{ choice: q.choices[0] }, { choice: "In my own words", reason: "Both" }]) assert.equal((await answer({ wait: q.wait, ...body })).status, 200, q.wait);
      assert.equal(sent.at(-1).at(-1), q.wait);
      assert.deepEqual(JSON.parse(sent.at(-1)[2]), { choice: "In my own words", reason: "Both" });
    }
    assert.equal((await answer({ wait: "--run", choice: "x" })).status, 400);
    assert.equal((await answer({ wait: "question 99", choice: "x" })).status, 404);
  } finally { server.closeAllConnections(); server.close(); }
});

test("what the user types to the Questioner while he waits is the answer; to anybody else it is a message", async () => {
  const sent = [], q = { type: "question", id: "question-1", wait: "question 1", title: "Why?", choices: ["In my own words", "You decide"] };
  const server = await startServer(0, { t3: async (a) => { sent.push(a); return "ok"; } });
  const say = async (to, text) => (await localFetch(`http://127.0.0.1:${server.address().port}/api/runs/r-chat/tell`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify({ to, text }) })).json();
  try {
    note("r-chat", { type: "start", goal: "g", project: "/p", runId: "run_2" });
    for (const who of ["Questioner", "Scout"]) note("r-chat", { type: "said", who, model: "m", thread: `t-${who}`, text: "x" });
    note("r-chat", { ...q, state: "open" });
    assert.equal((await say("Questioner", "It must look the same")).answered, "question 1");
    assert.deepEqual(sent[0], ["workflow", "signal", JSON.stringify({ choice: "In my own words", reason: "It must look the same" }), "--run", "run_2", "--wait", "question 1"]);
    assert.equal((await say("Scout", "Look again")).answered, undefined);
    note("r-chat", { ...q, state: "answered" });
    assert.equal((await say("Questioner", "One more thing")).answered, undefined);
    assert.match(sent.at(-1).at(-1), /You stay the Questioner: no advice and no opinion/);
    assert.ok(!sent.slice(1).some((a) => a[0] === "workflow"));
  } finally { server.closeAllConnections(); server.close(); }
});

test("a question reaches the chat of the agent that started the run, and what the user says there goes back unchanged", async () => {
  const sent = [], t3 = async (a) => { sent.push(a); return "ok"; };
  const q = { type: "question", id: "question-1", wait: "question 1", title: "Why this one?", choices: ["It is fast", "In my own words", "You decide"], timeout: "10 minutes" };
  // The workflow itself sends it, also when nobody looks at the panel.
  const lead = ({ dir }) => ({ decision: "A", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: dir });
  await swarm({ ...sized("small", [{ question: "Faster at what?", choices: ["Reading"] }]), lead, referee: () => ({ verdicts: [] }) }, { "Faster at what?": "Reading" }, { config: { mode: "plan" }, payload: { wake: "a1-b2" } });
  const told = fs.readFileSync(path.join(process.env.MNM_HOME, "sent.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.deepEqual(told.map((s) => /has a question for the user|ended/.exec(s[1])?.[0]), ["has a question for the user", "ended"]);
  assert.match(told[0][1], /^From MnM, not from the user[^]*Faster at what\?\n- Reading\n[^]*unchanged:\n.* answer \S+ "/);

  note("r-pass", { type: "start", goal: "g", project: "/p", runId: "run_3" });
  await assert.rejects(answer("r-pass", "Yes", t3), /No question is open/);
  note("r-pass", { ...q, state: "open" });
  await answer("r-pass", "it is fast", t3); await answer("r-pass", "It \"feels\" right\nto me", t3); await answer("r-pass", "You decide", t3);
  assert.deepEqual(sent.map((a) => JSON.parse(a[2])), [{ choice: "It is fast" }, { choice: "In my own words", reason: "It \"feels\" right\nto me" }, { choice: "You decide" }]);
  assert.deepEqual(sent[0].slice(3), ["--run", "run_3", "--wait", "question 1"]);
  // A download stays the user's own click, and without a thread nobody is bothered.
  sent.length = 0;
  await passOn("a1-b2", "r-pass", { title: "Can we download it?", choices: ["Yes, use it", "No, do without"], timeout: "10 minutes" }, t3);
  assert.match(sent[0][3], /own click, in the MnM panel/); assert.doesNotMatch(sent[0][3], / answer r-pass/);
  await stuck("a1-b2", "r-pass", "A step broke.", t3); await stuck(undefined, "r-pass", "x", t3);
  assert.equal(sent.length, 2); assert.match(sent[1][3], /stands still. A step broke/);
  note("r-pass", { type: "end", ok: true });
  await assert.rejects(answer("r-pass", "Yes", t3), /over/);
});
