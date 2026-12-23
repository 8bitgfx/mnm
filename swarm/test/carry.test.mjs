// Going on with a finished run: the new one knows what the old one found and left open, says where it comes from, and starts only for a finished run.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import * as B from "../mnm/agents/briefs.mjs";
import { goOn } from "../mnm/contact/carry.mjs";
import { note } from "../mnm/run/runs.mjs";
import { sized, swarm, tmp } from "./fake-swarm.mjs";

const cli = (...a) => spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), ...a], { encoding: "utf8", env: { ...process.env, T3CODE_THREAD_ID: "" }, input: "" });
const plan = { config: { mode: "plan" } };
const answer = (o = {}) => ({ decision: "Use A.", why: "It is faster.", claims: [{ text: "A is faster", how: "ran it" }], rejected: [{ option: "B", why: "slow" }], unsure: ["Whether A holds on big files"], next: ["Switch to A"], ...o });

test("a finished answer can be gone on with: the new run gets its goal, decision, open points and next steps, and says which run it goes on from", async () => {
  const first = await swarm({ ...sized("small"), lead: ({ dir }) => answer({ worktree: dir }), check: () => ({ verdicts: [{ n: 1, state: "held", how: "tried" }] }) }, {}, plan);
  const from = first.events[0].runId; // the stand-in for T3 Code names runs so short that this is their name too
  const input = goOn(from, { what: "Wait, but the new results on big files are good", notes: "The numbers: 3x faster." });
  assert.equal(input.parent, from);
  assert.deepEqual(input.options, { mode: "plan" });
  assert.match(input.goal, /^Wait, but the new results on big files are good\n\n\(This goes on from the earlier run/);
  for (const part of [/## What it was asked\nAdd numbers/, /Use A\./, /## Left open\n- Whether A holds on big files/, /## Next steps it named\n- Switch to A/, /left open, n_\w+\] Whether A holds/, /What the user's agent adds\nThe numbers: 3x faster\./]) assert.match(input.notes, part);

  let lead = "";
  const next = await swarm({ ...sized("small"), lead: ({ dir, brief }) => { lead = brief; return answer({ worktree: dir, unsure: [] }); }, check: () => ({ verdicts: [{ n: 1, state: "held", how: "tried" }] }) }, {}, { ...plan, dir: first.dir, payload: { ...input, options: input.options } });
  assert.equal(next.events[0].type, "start"); assert.equal(next.events[0].parent, from);
  assert.match(lead, /Handed over[^]*This goes on from an earlier MnM run[^]*Use A\./);
});

test("a run that is still going, or a word of nothing, is not gone on with", () => {
  note("r-going", { type: "start", goal: "g", project: tmp });
  assert.throws(() => goOn("r-going", { what: "more" }), /still going. Pass what is new on with: tell r-going/);
  note("r-done", { type: "start", goal: "g", project: tmp }); note("r-done", { type: "end", ok: true, summary: "Done." });
  assert.throws(() => goOn("r-done", { what: "  " }), /Say what is new/);
  const r = cli("continue", "r-going", "more");
  assert.equal(r.status, 1); assert.match(r.stderr, /still going/); assert.doesNotMatch(r.stdout, /STARTED/);
});

test("handed-over notes are no longer cut without a word: what is left out is counted, and where the whole text is", () => {
  const long = `${"a".repeat(25000)}THE GOOD RESULT${"b".repeat(45000)}`;
  const brief = B.background(long, { file: "C:/notes/x.md" });
  assert.match(brief, /THE GOOD RESULT/, "the old limit of 20,000 characters cut this off");
  assert.match(brief, new RegExp(`b … \\[${long.length - B.NOTES_MOST} more characters left out here; the whole text is in C:/notes/x\\.md\\] … b+$`));
  assert.match(B.background("x".repeat(5000), { most: B.QUICK_NOTES }), /x … \[2000 more characters left out here\] … x{1500}$/);
  assert.equal(B.background("short"), "\n\n# Handed over by the agent the user was working with (its own words, so check what matters before relying on it)\nshort");
});

test("a message during a run is read up to far more than before, and a cut one says how much is missing", () => {
  const told = B.told([`From the user: ${"x".repeat(3000)} END`]);
  assert.match(told, / END\n/, "the old limit of 1,500 characters cut this off");
  const cut = B.told(["y".repeat(B.TOLD_MOST + 10)]);
  assert.match(cut, /y … \[10 more characters left out here\] … y/);
  assert.match(B.told(Array.from({ length: 27 }, (_, i) => `m${i}`)), /\(2 earlier ones left out\)/);
});

test("a long handover or message keeps its end too, where the result that changes the answer often is, and never half an emoji", () => {
  const notes = `ASKED${"a".repeat(B.NOTES_MOST + 5000)}MEASURED`;
  const brief = B.background(notes);
  assert.match(brief, /ASKED[^]* \[5013 more characters left out here\] [^]*MEASURED$/, "the end of the handover was lost");
  assert.match(B.background(notes, { most: B.QUICK_NOTES }), /ASKED[^]*MEASURED$/, "the quick brief lost it even sooner");
  assert.match(B.told([`From the user: ${"x".repeat(B.TOLD_MOST)} so check memory too`]), /so check memory too\n/);
  for (const at of [B.QUICK_NOTES / 2 - 1, B.QUICK_NOTES / 2]) {
    const emoji = `${"a".repeat(at)}😀${"b".repeat(B.QUICK_NOTES)}😀${"c".repeat(B.QUICK_NOTES / 2 - 1)}`;
    assert.ok(B.background(emoji, { most: B.QUICK_NOTES }).isWellFormed());
  }
});

test("the command line says when the team will read only part of a message", () => {
  note("r-told", { type: "start", goal: "g", project: tmp });
  const r = cli("tell", "r-told", "z".repeat(B.TOLD_MOST + 5));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`NOTE: Your message has ${B.TOLD_MOST + 5} characters. Each agent reads ${B.TOLD_MOST} of them, from the start and the end, and is told that the other 5 in the middle were left out`));
});
