import assert from "node:assert/strict";
import { test } from "node:test";
import { jsonLines, readText } from "../../swarm/mnm/files.mjs";
import { note, runFile } from "../../swarm/mnm/runs.mjs";
import { project, swarm } from "../../swarm/test/fake-swarm.mjs";
import { lead, twoParts } from "./helper.mjs";

/** Explains a run that ended before, and returns what the Explainer read and what it left in that run's log. */
async function replay(run, end, say) {
  const dir = project();
  let brief = "";
  note(run, { type: "start", goal: "Make the page quick", project: dir });
  note(run, { type: "end", ...end });
  // The log of the replay itself stays empty, so the stand-in finds nothing to read there at the end.
  const later = await swarm({ explain: (c) => { brief = c.brief; return { why: ["w"], sure: "s", ...say }; } }, {}, { dir, payload: { explain: run } }).catch((e) => e);
  const said = jsonLines(readText(runFile(run))).filter((e) => e.type === "simple");
  assert.equal(said.length, 1, String(later?.stack ?? later));
  assert.ok(!said[0].failed, "it was explained");
  return { brief, said: said[0] };
}
const answer = { decision: "The new index did not help.", why: "Slower.", claims: [], rejected: [], unsure: [], next: [] };

// "In a replay via explainLater on a finished mixed-evidence run logged with notes, askedStatus, and bestLead ..., the Explainer brief contains those notes and lead/score fields, and the resulting simple event opens with the two-part non-spin first sentence."
test("P6 an answer explained later gives the Explainer its notes and lead, and turns good news first around", async () => {
  const bestLead = lead({ strength: "established" });
  const { brief, said } = await replay("evil-plan", { ok: true, notes: ["An experiment backs the answer, though less than hoped: 8 percent"], unproven: [], answer: { ...answer, askedStatus: "mixed", bestLead } },
    { answer: "An established lead shows caching the first page halves the wait, though the index did not help." });
  for (const part of ["though less than hoped: 8 percent", bestLead.finding, bestLead.verifyNext]) assert.ok(brief.includes(part), `the Explainer never saw: ${part}`);
  assert.match(brief, /"askedStatus":\s*"mixed"/);
  twoParts(said.answer, "The new index did not help;", bestLead);
  assert.equal(said.plain, said.answer); assert.deepEqual(said.bestLead, bestLead);
});

// "(and for a build run with notes and score.archive)"
test("P6 a build explained later gives the Explainer its notes and near misses, and the lead it names ends up in the first sentence", async () => {
  const score = { before: 5, after: 40, tries: 4, archive: [{ name: "try 1.2", model: "m", angle: "a", idea: "sort the rows first", score: 39, spread: 0 }] };
  const { brief, said } = await replay("evil-build", { ok: false, summary: "The new index is built, but slower.", branch: "b", checks: [], unfinished: [], openFindings: [], unproven: [], notes: ["Two repairs changed nothing"], score },
    { answer: "The new index failed.", askedStatus: "failed", bestLead: lead() });
  for (const part of ["Two repairs changed nothing", "sort the rows first"]) assert.ok(brief.includes(part), `the Explainer never saw: ${part}`);
  twoParts(said.answer, "The new index failed");
});

// Shared rules: "older ~/.mnm run logs ... continue decoding unchanged"
test("P6 a run from before all this is still explained, in the Explainer's own words", async () => {
  assert.equal((await replay("evil-old", { ok: true, answer }, { answer: "Keep what you have." })).said.answer, "Keep what you have.");
});
