import assert from "node:assert/strict";
import { test } from "node:test";
import { all as notesOf } from "../../swarm/mnm/notes.mjs";
import { script, sized, swarm, write } from "../../swarm/test/fake-swarm.mjs";

const RULER = "import fs from 'node:fs'; const n = JSON.parse(fs.readFileSync('answer.json', 'utf8')).n; console.log(JSON.stringify({ valid: n <= 100, score: n, note: 'n is ' + n }));\n";
const set = (dir, n) => write(dir, "answer.json", JSON.stringify({ n }));
/** One run in which every attempt gets the number and the idea given for it. The work starts at 5; higher is better. */
const contest = (tries, over = {}) => swarm({
  ...over,
  lead: () => ({ ...script()({ name: "lead" }), measure: { command: "node ruler.mjs", better: "higher", files: ["ruler.mjs"], target: 100 } }),
  work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "ruler.mjs", RULER); set(dir, 5); return { worktree: dir, summary: "ruler works" }; },
  try: ({ name, dir }) => { const [n, idea] = tries[name.split(" ")[1]]; set(dir, n); return { worktree: dir, summary: idea }; },
}, {}, { config: { harshTests: false, review: false } });
const written = (dir, idea) => notesOf(dir).filter((n) => ["experiment", "deadend"].includes(n.kind) && n.text.startsWith(idea)).map((n) => [n.kind, n.end]);

// "valid near-miss attempts are kept in out.score.archive ..., mentioned in out.notes, and written to the project notebook with kind 'experiment' (end 'less') instead of 'deadend',
// while clearly worse valid attempts ... still log as 'deadend'"
test("P9 a runner-up, and one that only beats the start, are kept best first; the winner, a worse one and an invalid one are not", async () => {
  const { out, dir } = await contest({ "1.1": [40, "Join both tables"], "1.2": [10, "Sort the rows"], "2.1": [39, "Skip empty rows"], "2.2": [4, "Read it twice"] });
  assert.deepEqual([out.score.before, out.score.after, out.score.tries], [5, 40, 4], JSON.stringify(out));
  assert.deepEqual(out.score.archive?.map((c) => [c.name, c.idea, c.score, c.spread, c.note]), [["try 2.1", "Skip empty rows", 39, 0, "n is 39"], ["try 1.2", "Sort the rows", 10, 0, "n is 10"]]);
  assert.ok(out.score.archive.every((c) => c.model && c.angle), "who tried it, and from which angle");
  const said = out.notes.filter((n) => /near.miss/i.test(n));
  assert.equal(said.length, 1); for (const part of [/Skip empty rows \(39\)/, /Sort the rows \(10\)/]) assert.match(said[0], part);
  assert.deepEqual(written(dir, "Skip empty rows"), [["experiment", "less"]]); assert.deepEqual(written(dir, "Sort the rows"), [["experiment", "less"]]);
  assert.match(notesOf(dir).find((n) => n.text.startsWith("Skip empty rows")).text, /near miss: scored 39, the best was 40/);
  assert.deepEqual(written(dir, "Join both tables"), [["experiment", "works"]]);
  assert.deepEqual(written(dir, "Read it twice"), [["deadend", "less"]]);
});

// "(e.g. 4 vs best 5 with spread 0) still log as 'deadend' and out.score.archive is omitted when empty"
test("P9 when every attempt is clearly worse or not valid, there is no archive at all and nothing is called a near miss", async () => {
  const { out, dir } = await contest({ "1.1": [4, "Guess"], "1.2": [101, "Cheat"], "2.1": [3, "Guess again"], "2.2": [2, "Guess less"] });
  assert.deepEqual(out.score, { before: 5, after: 5, tries: 4 });
  assert.ok(!out.notes.some((n) => /near.miss/i.test(n)), out.notes.join());
  assert.deepEqual(written(dir, "Guess (").concat(written(dir, "Guess again")), [["deadend", "less"], ["deadend", "less"]]);
  assert.deepEqual(written(dir, "Cheat"), [], "an answer that never counted teaches nothing");
});

// "(capped at 5)", over all rounds
test("P9 over three rounds with six near misses the best five stay", async () => {
  const { out } = await contest({
    "1.1": [20, "Win one"], "1.2": [19, "Idea 19"], "1.3": [18, "Idea 18"],
    "2.1": [40, "Win two"], "2.2": [39, "Idea 39"], "2.3": [17, "Idea 17"],
    "3.1": [60, "Win three"], "3.2": [16, "Idea 16"], "3.3": [58, "Idea 58"],
  }, sized("normal"));
  assert.equal(out.score.after, 60, JSON.stringify(out));
  assert.deepEqual(out.score.archive?.map((c) => [c.score, c.idea]), [[58, "Idea 58"], [39, "Idea 39"], [19, "Idea 19"], [18, "Idea 18"], [17, "Idea 17"]]);
});
