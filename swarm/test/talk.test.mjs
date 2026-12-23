// Talking to the team during a run, and reading a run from outside.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-talk-"));
process.env.MNM_HOME = tmp;
const { people, tell, told } = await import("../mnm/contact/talk.mjs");
const F = await import("../mnm/contact/follow.mjs");
const { wake } = await import("../mnm/contact/wake.mjs");
const { note } = await import("../mnm/run/runs.mjs");
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("someone free answers in their own thread, someone busy reads it later, a wrong name is refused", async () => {
  note("r1", { type: "start", goal: "g" });
  note("r1", { type: "said", who: "Lead", model: "m", thread: "t-lead" });
  note("r1", { type: "said", who: "Scout", model: "m", thread: "t-scout" });
  note("r1", { type: "thinking", who: "Scout", model: "m" });
  const sent = [], t3 = async (args) => { sent.push(args); return "Fine by me.\n"; };
  assert.equal(await tell("r1", { to: "lead", text: "Use Postgres" }, t3), "Fine by me.");
  assert.deepEqual(sent[0].slice(0, 4), ["thread", "send", "--wait", "t-lead"]); assert.match(sent[0][4], /Use Postgres/);
  assert.equal(await tell("r1", { to: "Scout", text: "Look at X" }, t3), null);
  assert.equal(sent.length, 1);
  assert.deepEqual(told("r1", "Scout").length, 2); // what the Lead hears counts for everyone
  await assert.rejects(tell("r1", { to: "Bob", text: "hi" }, t3), /Nobody is called "Bob".*Lead, Scout/);
  assert.deepEqual(people("r1").map((p) => [p.who, p.busy]), [["Lead", false], ["Scout", true]]);
});

test("a run can be followed by the start of its id, and the outcome names what did not hold", async () => {
  assert.match(F.status("r1"), /At work\n- Scout[^]*No question is waiting/);
  assert.match(F.overview(), /^MNM RUNS\n- r1  going on \(starting\), last news [\d-]+ \d\d:\d\d: g\n/);
  note("r1", { type: "question", id: "q", title: "Which?", choices: ["A", "B"], state: "open" });
  const said = [], waiting = F.wait("r1", (t) => said.push(t), 5);
  await new Promise((r) => setTimeout(r, 40));
  note("r1", { type: "end", ok: false, unproven: ["Not shown: Z", "Nobody looked twice."], answer: {
    decision: "Use A.", why: "Fast.", claims: [{ text: "A is fast", state: "wrong", mark: "FALSE", how: "it was slow" }, { text: "Z", state: "unsure", mark: "only argued, not tested", how: "a guess" }], rejected: [{ option: "B", why: "old" }], unsure: [], next: [],
  } });
  assert.equal(await waiting, false); assert.equal(said.length, 1);
  assert.match(F.result("r1"), /PART OF IT DID NOT HOLD[\s\S]*Use A\.[\s\S]*1 FALSE; 1 only argued[\s\S]*A is fast \(it was slow\)[\s\S]*Nobody looked twice[\s\S]*--full/);
  assert.doesNotMatch(F.result("r1"), /a guess|Not B|- B:/);
  const full = F.result("r1", true);
  assert.match(full, /\[FALSE\] A is fast[\s\S]*\[only argued, not tested\] Z \(a guess\)[\s\S]*- B: old/); assert.doesNotMatch(full, /Not shown: Z/);
  assert.equal(F.findRun("r"), "r1"); assert.throws(() => F.findRun("zz"), /No run starts/);
});

test("a late answer names its own question and a long wake points back to the missing evidence", async () => {
  const answer = { decision: "Keep the buffer.", why: "No gain. ".repeat(700), claims: [], rejected: [], unsure: [], next: ["Count duplicate reads."] };
  note("buffer", { type: "start", goal: "Would a larger\nbuffer help? token=example" });
  note("buffer", { type: "simple", answer: "No.", why: ["It took as long."], sure: "One file." });
  note("buffer", { type: "end", ok: true, answer });
  for (const full of [false, true]) {
    const text = F.result("buffer", full);
    assert.match(text, /Original question: Would a larger buffer help\? \[removed\]/);
    assert.match(text, /IN PLAIN WORDS[^]*No\.\n[^]*One file\.[^]*Keep the buffer\.[^]*Count duplicate reads/);
  }
  const sent = [];
  const queued = async (args) => { sent.push(args.at(-1)); }, noSteer = async () => { throw new Error("an older T3 Code"); };
  await wake("host", "buffer", queued, noSteer);
  await wake("host", "buffer", queued, noSteer); // T3 Code ran the end again
  assert.equal(sent.length, 1, "one message for each run");
  assert.match(sent[0], /^From MnM, not from the user: run buffer ended\. No\.\n\nRead the whole result before you tell the user: .* result buffer$/);
  assert.ok(sent[0].length < 300, "the outcome, then where the rest is");
  assert.doesNotMatch(sent[0], /token=example|Count duplicate reads/);
});
