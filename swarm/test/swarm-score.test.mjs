// Whole runs for a goal with a number: attempts that compete for the best score.
import assert from "node:assert/strict";
import { test } from "node:test";
import { archiveCandidates, nearMiss } from "../mnm/measure.mjs";
import { all as notesOf } from "../mnm/notes.mjs";
import { script, sized, swarm, write } from "./fake-swarm.mjs";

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

test("each round for a better score starts one attempt from a new idea, drawn from what the rounds before showed", async () => {
  const { t3, names } = await swarm({
    ...contest, ...sized("normal"), lead: contest.lead, try: ({ name, dir }) => { answer(dir, 4); return { worktree: dir, summary: `idea ${name}` }; },
    wildcard: ({ name }) => (name === "wildcard round 2" ? { idea: "Count down from the limit", shown: "99 is accepted" } : {}),
  });
  const brief = (n) => t3.seen.find((s) => s.name === n).brief;
  assert.match(brief("wildcard round 2"), /score to beat is 5[^]*idea try 1\.1/);
  assert.match(brief("try 2.2"), /Make this idea work[^]*Count down from the limit/);
  assert.doesNotMatch(brief("try 2.1") + brief("try 2.3") + brief("try 1.2"), /Count down/);
  assert.ok(!names.includes("wildcard round 1"));
});

test("the score stage stops when nothing gets better, says what that does not show, and can be turned off", async () => {
  const same = await swarm({ ...contest, try: ({ name, dir }) => { answer(dir, 4); return { worktree: dir, summary: `idea ${name}` }; } });
  assert.deepEqual(same.out.score, { before: 5, after: 5, tries: 4 });
  assert.match(same.out.unproven.join(), /target 60 was not reached.*doesn't show it is impossible/);
  assert.match(notesOf(same.dir).find((x) => x.kind === "deadend").text, /idea try .*scored 4, the best was 5/);
  const off = await swarm(contest, {}, { config: { improve: false } });
  assert.equal(off.out.score, undefined); assert.ok(!off.names.some((x) => x.startsWith("try")));
});

test("nearMiss and archiveCandidates deduplicate, sort best-first, and cap at limit without mutating inputs", () => {
  const ruler = { better: "higher" };
  const before = { valid: true, score: 5, spread: 0 };
  const best = { valid: true, score: 40, spread: 0.5 };

  assert.equal(nearMiss(ruler, best, { valid: false, score: 100, spread: 0 }, before), false);
  assert.equal(nearMiss(ruler, best, { valid: true, score: 39, spread: 0 }, before), true); // within 5% of 40
  assert.equal(nearMiss(ruler, best, { valid: true, score: 10, spread: 0 }, before), true); // beats before (5)
  assert.equal(nearMiss(ruler, best, { valid: true, score: 3, spread: 0 }, before), false); // worse than before & outside tolerance

  const initial = [{ name: "t0", model: "m", angle: "a", idea: "Alpha", score: 30, spread: 0.2 }];
  const next = [
    { name: "t1", model: "m", angle: "a", idea: "alpha", score: 35, spread: 0.1 }, // better duplicate
    { name: "t2", model: "m", angle: "a", idea: "Beta", score: 38, spread: 0.1 },
    { name: "t3", model: "m", angle: "a", idea: "Gamma", score: 25, spread: 0.1 },
    { name: "t4", model: "m", angle: "a", idea: "Delta", score: 20, spread: 0.1 },
    { name: "t5", model: "m", angle: "a", idea: "Epsilon", score: 15, spread: 0.1 },
    { name: "t6", model: "m", angle: "a", idea: "Zeta", score: 10, spread: 0.1 },
  ];
  const archived = archiveCandidates(ruler, initial, next, 5);
  assert.equal(initial.length, 1);
  assert.equal(archived.length, 5);
  assert.deepEqual(archived.map((c) => [c.idea, c.score]), [["Beta", 38], ["alpha", 35], ["Gamma", 25], ["Delta", 20], ["Epsilon", 15]]);
});

test("judgeRound archives runner-ups and near-misses as experiments, keeps worse tries as deadend, and passes archive + notes to Explainer", async () => {
  const tries = {
    "1.1": (dir) => answer(dir, 40), // winner
    "1.2": (dir) => answer(dir, 39), // near miss (within 5% of 40)
    "2.1": (dir) => answer(dir, 10), // near miss (beats baseline 5)
    "2.2": (dir) => answer(dir, 3),  // clearly worse deadend
  };
  const { out, t3, dir } = await swarm({
    ...contest,
    try: ({ name, dir }) => { tries[name.slice(4)](dir); return { worktree: dir, summary: `idea ${name}` }; },
    explain: () => ({ answer: "Improved score to 40.", why: ["Measured."], sure: "Confirmed." }),
  }, {}, { config: { simple: true } });

  assert.equal(out.ok, true);
  assert.equal(out.score.before, 5);
  assert.equal(out.score.after, 40);
  assert.equal(out.score.archive.length, 2);
  assert.deepEqual(out.score.archive.map((c) => c.score), [39, 10]);

  const notes = notesOf(dir);
  const exps = notes.filter((x) => x.kind === "experiment" && x.end === "less");
  assert.equal(exps.length, 2);
  assert.match(exps[0].text, /near miss: scored 39/);
  const dead = notes.filter((x) => x.kind === "deadend");
  assert.equal(dead.length, 1);
  assert.match(dead[0].text, /scored 3, the best was 40/);

  assert.ok(out.notes.some((n) => n.includes("Near-miss candidates kept (2)")));
  const brief = t3.seen.find((s) => s.name === "explain").brief;
  assert.match(brief, /Near-miss candidates kept \(2\)/);
  assert.match(brief, /"archive":\[/);
});
