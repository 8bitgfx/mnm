// The panel's buttons against the real names: what the workflow calls its questions has to get through the server to T3 Code.
import assert from "node:assert/strict";
import { test } from "node:test";
import { note } from "../mnm/runs.mjs";
import { startServer } from "../server.mjs";
import { localFetch, sized, swarm } from "./fake-swarm.mjs";

test("every question a run asks can be answered from the panel, with a button and in the user's own words", async () => {
  const sent = [], lead = ({ dir }) => ({ decision: "A", why: "w", claims: [], rejected: [], unsure: [], next: [], worktree: dir });
  const { events } = await swarm({
    ...sized("small", [{ question: "Faster at what?", choices: ["Reading", "Writing"] }, { question: "Why that?", choices: ["Users wait"] }]), lead, referee: () => ({ verdicts: [], missing: [] }),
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
