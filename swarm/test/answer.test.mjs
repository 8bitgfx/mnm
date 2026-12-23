// The panel's buttons against the real names: what the workflow calls its questions has to get through the server to T3 Code.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { note } from "../mnm/run/runs.mjs";
import { answer, tell, told } from "../mnm/contact/talk.mjs";
import { stuck } from "../mnm/contact/wake.mjs";
import { startServer } from "../app/server.mjs";
import { localFetch, sized, swarm } from "./fake-swarm.mjs";

test("every question a run asks can be answered from the panel, with a button and in the user's own words", async () => {
  const sent = [], lead = ({ dir }) => ({ decision: "A", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: dir });
  const { events } = await swarm({
    ...sized("small", [{ question: "Faster at what?", choices: ["Reading", "Writing"] }, { question: "Which matters more here?", choices: ["Lower memory", "Faster startup"] }]), lead, check: () => ({ verdicts: [] }),
  }, { "Faster at what?": "Reading", "Which matters more here?": "You decide" }, { config: { mode: "plan" } });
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

test("what the user types to whoever asked an open question is the answer; to anybody else it is a message", async () => {
  const sent = [], legacy = { type: "question", id: "question-1", wait: "question 1", title: "Which output style?", choices: ["In my own words", "You decide"] };
  const byLead = { type: "question", id: "question-2", wait: "question 2", title: "Round totals?", choices: ["In my own words", "You decide"], who: "Lead" };
  const server = await startServer(0, { t3: async (a) => { sent.push(a); return "ok"; } });
  const say = async (to, text) => (await localFetch(`http://127.0.0.1:${server.address().port}/api/runs/r-chat/tell`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify({ to, text }) })).json();
  try {
    note("r-chat", { type: "start", goal: "g", project: "/p", runId: "run_2" });
    for (const who of ["Questioner", "Lead", "Scout"]) note("r-chat", { type: "said", who, model: "m", thread: `t-${who}`, text: "x" });
    // Legacy question without `who` still answers when messaging Questioner.
    note("r-chat", { ...legacy, state: "open" });
    assert.equal((await say("Questioner", "It must look the same")).answered, "question 1");
    assert.deepEqual(sent[0], ["workflow", "signal", JSON.stringify({ choice: "In my own words", reason: "It must look the same" }), "--run", "run_2", "--wait", "question 1"]);
    assert.equal((await say("Scout", "Look again")).answered, undefined);
    note("r-chat", { ...legacy, state: "answered" });
    // New question with `who: "Lead"` answers when messaging Lead, not Questioner.
    note("r-chat", { ...byLead, state: "open" });
    assert.equal((await say("Questioner", "One more thing")).answered, undefined);
    assert.match(sent.at(-1).at(-1), /You stay the Questioner: no advice and no opinion/);
    assert.match(sent.at(-1).at(-1), /Socratic questioning is for the team, not the user: do not ask the user a question/);
    assert.equal((await say("Lead", "Whole numbers please")).answered, "question 2");
    assert.deepEqual(sent.at(-1), ["workflow", "signal", JSON.stringify({ choice: "In my own words", reason: "Whole numbers please" }), "--run", "run_2", "--wait", "question 2"]);
    note("r-chat", { ...byLead, state: "answered" });
    assert.equal((await say("Lead", "Thanks")).answered, undefined);
    assert.equal(sent.filter((a) => a[0] === "workflow").length, 2);
  } finally { server.closeAllConnections(); server.close(); }
});

test("a question stays in the panel, the chat of the agent that started the run only hears the outcome, and what the user says there goes back unchanged", async () => {
  const sent = [], t3 = async (a) => { sent.push(a); return "ok"; };
  const q = { type: "question", id: "question-1", wait: "question 1", title: "Why this one?", choices: ["It is fast", "In my own words", "You decide"], timeout: "10 minutes" };
  // The chat is the user's own: MnM doesn't ask through it.
  const lead = ({ dir }) => ({ decision: "A", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: dir });
  await swarm({ ...sized("small", [{ question: "Faster at what?", choices: ["Reading"] }]), lead, check: () => ({ verdicts: [] }) }, { "Faster at what?": "Reading" }, { config: { mode: "plan" }, payload: { wake: "a1-b2" } });
  const told = fs.readFileSync(path.join(process.env.MNM_HOME, "sent.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(told.length, 1);
  assert.match(told[0][1], /^From MnM, not from the user: run \S+ ended/);
  assert.doesNotMatch(told[0][1], /question for the user/);

  note("r-pass", { type: "start", goal: "g", project: "/p", runId: "run_3" });
  await assert.rejects(answer("r-pass", "Yes", t3), /No question is open/);
  note("r-pass", { ...q, state: "open" });
  await answer("r-pass", "it is fast", t3); await answer("r-pass", "It \"feels\" right\nto me", t3); await answer("r-pass", "You decide", t3);
  assert.deepEqual(sent.map((a) => JSON.parse(a[2])), [{ choice: "It is fast" }, { choice: "In my own words", reason: "It \"feels\" right\nto me" }, { choice: "You decide" }]);
  assert.deepEqual(sent[0].slice(3), ["--run", "run_3", "--wait", "question 1"]);
  // Without a thread nobody is bothered.
  sent.length = 0;
  await stuck("a1-b2", "r-pass", "A step broke.", t3); await stuck(undefined, "r-pass", "x", t3);
  await stuck("a1-b2", "r-pass", "A step broke again.", t3);
  assert.equal(sent.length, 1, "once for each stall"); assert.match(sent[0][3], /stands still. A step broke/);
  await stuck("a1-b2", "r-pass", "Stuck once more.", t3, 1);
  assert.equal(sent.length, 2, "it went on, and stands still again");
  note("r-pass", { type: "end", ok: true });
  await assert.rejects(answer("r-pass", "Yes", t3), /over/);
});

test("after the end only an existing thread can answer, and it speaks for itself", async () => {
  const run = "closed", sent = [], t3 = async (args) => { sent.push(args); return "One file."; };
  note(run, { type: "start", goal: "Check memory" });
  note(run, { type: "said", who: "Lead", thread: "t-lead" });
  note(run, { type: "thinking", who: "Scout" });
  note(run, { type: "end", ok: false });
  await assert.rejects(tell(run, { to: "Scout", text: "How many?" }, t3), { status: 409 });
  await assert.rejects(tell(run, { always: true, text: "Count files" }, t3), /rules --add/);
  assert.deepEqual(told(run, "Scout"), []);
  assert.match(await tell(run, { to: "Lead", text: "How many?" }, t3), /Lead alone[^]*One file\./);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].slice(0, 4), ["thread", "send", "--wait", "t-lead"]);
  assert.doesNotMatch(sent[0][4], /work goes on|Everyone it concerns/);
});
