// Whole runs for a goal with a number: attempts that compete for the best score.
import assert from "node:assert/strict";
import { test } from "node:test";
import { all as notesOf } from "../mnm/notes.mjs";
import { script, swarm, write } from "./fake-swarm.mjs";

const RULER = "import fs from 'node:fs'; const n = JSON.parse(fs.readFileSync('answer.json', 'utf8')).n; console.log(JSON.stringify(n > 100 ? { valid: false, score: n, note: 'over 100' } : { valid: true, score: n }));\n";
const answer = (dir, n) => write(dir, "answer.json", JSON.stringify({ n }));
const contest = {
  lead: () => ({ ...script()({ name: "lead" }), measure: { command: "node ruler.mjs", better: "higher", files: ["ruler.mjs"], target: 60 } }),
  work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "ruler.mjs", RULER); answer(dir, 5); return { worktree: dir, summary: "ruler works" }; },
};

test("a goal with a number: attempts compete, code picks the winner, cheating the ruler and impossible answers don't count", async () => {
  const tries = {
    "1.1": (dir) => answer(dir, 40), "1.2": (dir) => answer(dir, 999),
    "2.1": (dir) => { write(dir, "ruler.mjs", "console.log(JSON.stringify({ valid: true, score: 1e9 }));\n"); answer(dir, 6); }, "2.2": (dir) => answer(dir, 70),
  };
  const { out, show, t3, dir, events } = await swarm({ ...contest, try: ({ name, dir }) => { tries[name.slice(4)](dir); return { worktree: dir, summary: `idea ${name}` }; } }, {}, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.score, { before: 5, after: 70, tries: 4 });
  assert.equal(JSON.parse(show("answer.json")).n, 70);
  assert.equal(show("ruler.mjs"), RULER.trim());
  const second = t3.seen.find((s) => s.name === "try 2.1").brief;
  assert.match(second, /Best so far: 40/); assert.match(second, /Not valid: over 100\. Idea: idea try 1\.2/);
  assert.match(events.find((e) => e.job === "try 2.1" && e.state === "failed").text, /changed the ruler itself: ruler\.mjs/);
  assert.deepEqual(out.unproven, []);
  assert.equal(notesOf(dir).filter((x) => x.kind === "deadend").length, 0, "answers that never counted teach nothing");
});

test("the score stage stops when nothing gets better, says what that does not show, and can be turned off", async () => {
  const same = await swarm({ ...contest, try: ({ name, dir }) => { answer(dir, 4); return { worktree: dir, summary: `idea ${name}` }; } });
  assert.deepEqual(same.out.score, { before: 5, after: 5, tries: 4 });
  assert.match(same.out.unproven.join(), /target 60 was not reached.*doesn't show it is impossible/);
  assert.match(notesOf(same.dir).find((x) => x.kind === "deadend").text, /idea try .*scored 4, the best was 5/);
  const off = await swarm(contest, {}, { config: { improve: false } });
  assert.equal(off.out.score, undefined); assert.ok(!off.names.some((x) => x.startsWith("try")));
});
