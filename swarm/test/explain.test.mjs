// The outcome in plain words: at the end of a run, later for one that had none, and never a reason for a run to fail.
import assert from "node:assert/strict";
import { test } from "node:test";
import { result } from "../mnm/follow.mjs";
import { jsonLines, readText } from "../mnm/files.mjs";
import { runFile } from "../mnm/runs.mjs";
import { startServer } from "../server.mjs";
import { localFetch, lastRun, swarm } from "./fake-swarm.mjs";

const lead = ({ dir }) => ({ decision: "Adopt option (d) at conf 0.35", why: "w", claims: [{ text: "A", how: "h", basis: "argued" }], rejected: [], unsure: [], next: [], worktree: dir });
const referee = () => ({ verdicts: [] }), answers = { "Round?": "You decide" };
const simple = { answer: "Save your money for now.", why: ["It already works."], sure: "Nobody double-checked it.", next: "Look at the pictures." };
const of = (run) => jsonLines(readText(runFile(run))).filter((e) => e.type === "simple");

test("the Explainer gets the outcome and how far it was checked, and the plain version comes first in the result", async () => {
  const { t3, out, events } = await swarm({ lead, referee, explain: () => simple }, answers, { config: { mode: "plan", simple: true } });
  const brief = t3.seen.find((s) => s.name === "explain").brief;
  assert.match(brief, /knows nothing about the subject/); assert.match(brief, /only argued, not tested/);
  assert.equal(out.answer.decision, "Adopt option (d) at conf 0.35"); // the full answer stays as it was
  assert.match(events.findLast((e) => e.type === "end").plain, /Save your money for now/);
  const run = events.find((e) => e.type === "start").runId;
  assert.match(result(run), /IN PLAIN WORDS[\s\S]*Save your money[\s\S]*Nobody double-checked[\s\S]*Adopt option \(d\)/);
});

test("a build says it too, and when no AI can, the run still ends well", async () => {
  const ok = await swarm({ explain: () => simple }, answers, { config: { simple: true } });
  assert.equal(ok.out.ok, true, JSON.stringify(ok.out)); assert.match(ok.events.at(-1).plain, /Save your money/);
  const no = await swarm({ lead, referee, explain: () => { throw new Error("gone"); } }, answers, { config: { mode: "plan", simple: true } });
  assert.equal(no.out.ok, true);
  assert.deepEqual(no.names.filter((n) => n.startsWith("explain")), ["explain", "explain again"]);
  assert.equal(no.events.filter((e) => e.type === "simple" && e.failed).length, 1);
});

test("a run that ended before can be explained from the panel, into its own log", async () => {
  const first = await swarm({ lead, referee }, answers, { config: { mode: "plan" } }), run = first.events.find((e) => e.type === "start").runId;
  assert.equal(of(run).length, 0);
  let input;
  const server = await startServer(0, { t3: async (a) => { if (a[1] === "start") input = JSON.parse(a.at(-1)); return '{"runId":"x"}'; } });
  const post = (id) => localFetch(`http://127.0.0.1:${server.address().port}/api/runs/${id}/explain`, { method: "POST", headers: { "X-MnM": "1" }, body: "{}" });
  try { assert.equal((await post(run)).status, 202); assert.equal((await post("no-such")).status, 404); } finally { server.closeAllConnections(); server.close(); }
  assert.equal(input.explain, run);
  // What the server sent to T3 Code is what the workflow then gets.
  const later = await swarm({ explain: () => simple }, {}, { dir: first.dir, payload: input }).catch((e) => e);
  assert.deepEqual(of(run).map((e) => e.answer), [simple.answer], String(later));
});
