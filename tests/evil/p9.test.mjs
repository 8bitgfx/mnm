// P9: talking to the team while a question is open: who asked it gets the answer, and the Questioner never turns on the user.
import assert from "node:assert/strict";
import path from "node:path";
import { after, before, test } from "node:test";
import { pathToFileURL } from "node:url";
import { fake, OWN, Runs, SWARM, Talk } from "./helper.mjs";

// "keep him in role (no advice, no opinion), explicitly state his Socratic questioning is for the team, not the user, and have him only acknowledge
// in one plain sentence (in their words) what he heard without asking the user a question"
test("P9 what the Questioner is told with a message from the user asks for no question back", async () => {
  Runs.note("say", { type: "start", goal: "g" });
  for (const who of ["Questioner", "Lead"]) Runs.note("say", { type: "said", who, model: "m", thread: `t-${who}` });
  const sent = [], t3 = async (args) => { sent.push(args); return "I heard that you want it calm."; };
  assert.equal(await Talk.tell("say", { to: "questioner", text: "Keep it calm" }, t3), "I heard that you want it calm.");
  const text = sent[0][4];
  assert.equal(sent[0][3], "t-Questioner"); assert.match(text, /Keep it calm/);
  assert.doesNotMatch(text, /ask one short question/i);
  assert.match(text, /advice/i); assert.match(text, /opinion/i); assert.match(text, /\bteam\b/); assert.match(text, /\bone (?:short |plain )*sentence\b/);
  assert.match(text, /(?:\bnot\b|n't|\bno\b|\bnever\b|\bwithout\b)[^.:;]{0,60}\b(?:ask|asking|question|questions|user)\b/i, "said outright, not left open");
  await Talk.tell("say", { to: "Lead", text: "Keep it calm" }, t3);
  assert.doesNotMatch(sent[1][4], /Socratic|stay the Questioner/, "the others hear nothing of that");
});

let server, url;
const sent = [];
before(async () => {
  const { startServer } = await import(pathToFileURL(path.join(SWARM, "server.mjs")).href);
  server = await startServer(0, { t3: async (args) => { sent.push(args); return "ok"; } });
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server?.closeAllConnections(); server?.close(); });
/** A run with the Lead and the Questioner in it, and this question. */
const open = (id, more = {}, state = "open") => {
  Runs.note(id, { type: "start", goal: "g", runId: `t3-${id}` });
  for (const who of ["Questioner", "Lead"]) Runs.note(id, { type: "said", who, model: "m", thread: `t-${who}` });
  const e = { type: "question", id: "question-1", wait: "question 1", title: "Calm or bold?", choices: ["Calm", "Bold", OWN, "You decide"], ...more };
  Runs.note(id, { ...e, state: "open" });
  if (state !== "open") Runs.note(id, { ...e, state });
};
const say = async (id, to, text = " Calm, please ") => {
  sent.length = 0;
  const r = await fake.localFetch(`${url}/api/runs/${id}/tell`, { method: "POST", headers: { "X-MnM": "1", "Content-Type": "application/json" }, body: JSON.stringify({ to, text }) });
  return { status: r.status, ...(await r.json()), signal: sent.find((a) => a[1] === "signal") };
};

// "messaging whoever asked an open question (asks.who ?? 'Questioner') via POST /api/runs/:id/tell answers that open question"
test("P9 a message to whoever asked is the answer", async () => {
  open("by-lead", { who: "Lead" });
  for (const to of ["Lead", "LEAD", "lead"]) {
    const r = await say("by-lead", to);
    assert.deepEqual([r.status, r.answered], [202, "question 1"], to);
    assert.deepEqual(JSON.parse(r.signal[2]), { choice: OWN, reason: "Calm, please" });
    assert.ok(r.signal.includes("t3-by-lead") && r.signal.includes("question 1"));
  }
  open("older");
  assert.equal((await say("older", "Questioner")).answered, "question 1", "a log from before has no `who`");
});

test("P9 a message to anybody else is just a message, and so is one when nothing is open", async () => {
  open("by-lead-2", { who: "Lead" }); open("older-2"); open("over", { who: "Lead" }, "answered");
  for (const [id, to] of [["by-lead-2", "Questioner"], ["by-lead-2", "all"], ["older-2", "Lead"], ["over", "Lead"]]) {
    const r = await say(id, to);
    assert.deepEqual([r.status, r.answered, r.signal], [202, undefined, undefined], `${id} to ${to}`);
  }
});
