// Whole runs for a goal with a number: attempts that compete for the best score.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { archiveCandidates, nearMiss } from "../mnm/score/measure.mjs";
import { all as notesOf } from "../mnm/memory/notes.mjs";
import { git, script, sized, swarm, write } from "./fake-swarm.mjs";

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
  const kept = Object.fromEntries(notesOf(dir).filter((x) => x.kind === "experiment").map((x) => [x.text, x]));
  assert.deepEqual([kept["idea try 1.1"].end, kept["idea try 1.2"].end, kept["idea try 2.1"]], ["works", "failed", undefined], "a refused answer is kept with its cause, one that touched the ruler says nothing");
  assert.match(kept["idea try 1.2"].why, /over 100/);
});

test("one call brings new ideas only when attempts stop paying, and one that was tried already never reaches a worker", async () => {
  const { t3, names, out } = await swarm({
    ...contest, ...sized("normal"), lead: contest.lead, try: ({ name, dir }) => { answer(dir, 4); return { worktree: dir, summary: `Greedy descent over sorted intervals, variant ${name}` }; },
    ideas: ({ name }) => ({ ideas: name === "ideas 2" ? ["Greedy descent over sorted intervals, variant again", "Count down from the limit", "Solve it exactly with branch and bound"] : [] }),
  });
  const brief = (n) => t3.seen.find((s) => s.name === n).brief, tries = names.filter((x) => x.startsWith("try"));
  assert.ok(!names.includes("ideas 1")); assert.equal(names.filter((x) => x.startsWith("ideas")).length, 1);
  assert.match(brief("ideas 2"), /Best so far: 5[^]*Greedy descent/);
  assert.match(brief("try 2.1"), /Make this idea work[^]*Count down from the limit/); assert.match(brief("try 2.2"), /branch and bound/);
  assert.equal(tries.length, 6); assert.equal(out.score.tries, 6); // it was nine at most, and three every round
  assert.match(out.notes.join(), /expected to bring too little/);
  assert.ok(!names.some((x) => x.startsWith("judge score")), "nothing changed, so nothing is checked again");
});

test("no idea call while attempts pay, and only reworded old ideas end it before another attempt", async () => {
  let n = 5;
  const pays = await swarm({ ...contest, try: ({ name, dir }) => { answer(dir, name.endsWith(".1") ? (n += 5) : 1); return { worktree: dir, summary: `idea ${name}` }; } });
  assert.deepEqual(pays.out.score, { before: 5, after: 15, tries: 4 }); assert.ok(!pays.names.some((x) => x.startsWith("ideas")));
  const old = await swarm({ ...contest, try: ({ dir }) => { answer(dir, 4); return { worktree: dir, summary: "Greedy descent over sorted intervals" }; }, ideas: () => ({ ideas: ["Greedy descent over the sorted intervals"] }) });
  assert.equal(old.out.score.tries, 2); assert.match(old.out.notes.join(), /every new idea was an earlier one/);
});

const CASES = `import fs from 'node:fs'; const a = JSON.parse(fs.readFileSync('answer.json', 'utf8')), names = (process.env.MNM_CASES ?? 'a,b').split(','); let k = 0; try { k = JSON.parse(fs.readFileSync('params.tune.json', 'utf8')).k.value; } catch {}
const cases = Object.fromEntries(names.map((c) => [c, (a[c] ?? 0) + k])); console.log(JSON.stringify({ valid: true, score: names.reduce((n, c) => n + cases[c], 0), cases }));\n`;
const cased = (more) => ({
  lead: () => ({ ...script()({ name: "lead" }), measure: { command: "node ruler.mjs", better: "higher", files: ["ruler.mjs"], cases: ["a", "b"], ...more } }),
  work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "ruler.mjs", CASES); write(dir, "answer.json", JSON.stringify({ a: 5, b: 5, kept7: 5 })); return { worktree: dir, summary: "ruler works" }; },
});

test("fitted to the cases it saw, an attempt doesn't win; the workers never hear of the others", async () => {
  const put = { "1.1": { a: 90, b: 90, kept7: 1 }, "1.2": { a: 20, b: 5, kept7: 8 }, "2.1": { a: 1, b: 40, kept7: 5 }, "2.2": { a: 1, b: 1 } };
  const { dir, out, show, t3, events } = await swarm({ ...cased({ held: ["kept7"] }), try: ({ name, dir }) => { write(dir, "answer.json", JSON.stringify(put[name.slice(4)])); return { worktree: dir, summary: `idea ${name}` }; } }, {}, { replay: true });
  assert.equal(JSON.parse(show("answer.json")).a, 20, JSON.stringify(out)); assert.equal(out.score.after, 25);
  assert.match(events.find((e) => e.job === "try 1.1" && e.state === "failed").text, /only on the cases it could see/);
  for (const s of t3.seen.filter((x) => /^(try|ideas)/.test(x.name))) assert.doesNotMatch(s.brief, /kept7/);
  assert.match(out.notes.join(), /1 case that no attempt was told about: 5 at first, 8 now/);
  const lesson = notesOf(dir).find((x) => x.text === "idea try 1.1");
  assert.equal(lesson.end, "failed", "later runs are not told that a fitted answer came close");
  assert.match(lesson.why, /only on the cases it could see/);
  assert.doesNotMatch(out.notes.join(), /idea try 1\.1/);
});

test("a later attempt starts from the version that is best on a case, and its work becomes the result without a merge", async () => {
  const put = { "1.1": { a: 50, b: 5 }, "1.2": { a: 5, b: 30 }, "2.1": { a: 1, b: 1 } }, had = {};
  const { out, show, t3 } = await swarm({ ...cased(), try: ({ name, dir }) => {
    had[name] = JSON.parse(fs.readFileSync(path.join(dir, "answer.json"), "utf8"));
    write(dir, "answer.json", JSON.stringify(put[name.slice(4)] ?? { a: 50, b: had[name].b + 30 })); return { worktree: dir, summary: `idea ${name}` };
  } }, {}, { replay: true });
  assert.deepEqual(had["try 2.1"], { a: 50, b: 5 }); assert.deepEqual(had["try 2.2"], { a: 5, b: 30 });
  assert.match(t3.seen.find((s) => s.name === "try 2.2").brief, /Your copy is try 1\.2, the best on b/);
  assert.deepEqual(JSON.parse(show("answer.json")), { a: 50, b: 60 }); assert.equal(out.score.after, 110);
});

test("numbers a worker leaves are tuned by code, with no attempt spent on them", async () => {
  const { out, show, names } = await swarm({ ...cased({ target: 40 }), try: ({ name, dir }) => {
    if (name === "try 1.1") write(dir, "params.tune.json", JSON.stringify({ k: { value: 1, min: 0, max: 20 } })); else write(dir, "answer.json", "{}");
    return { worktree: dir, summary: `idea ${name}` };
  } });
  assert.ok(JSON.parse(show("params.tune.json")).k.value >= 15, JSON.stringify(out.score)); assert.ok(out.score.after >= 40);
  assert.equal(names.filter((x) => x.startsWith("try")).length, 2);
});

test("the score stage stops when nothing gets better, says what that does not show, and can be turned off", async () => {
  const same = await swarm({ ...contest, try: ({ name, dir }) => { answer(dir, 4); return { worktree: dir, summary: `idea ${name}` }; } });
  assert.deepEqual(same.out.score, { before: 5, after: 5, tries: 4 });
  assert.match(same.out.unproven.join(), /target 60 was not reached.*doesn't show it is impossible/);
  const lost = notesOf(same.dir).find((x) => x.kind === "experiment"); assert.match(lost.why, /Scored 4, the best was 5/); assert.equal(lost.test.before, 5);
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

test("judgeRound archives runner-ups and near-misses and worse tries as experiments with their numbers, and passes archive + notes to Explainer", async () => {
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
  assert.match(exps[0].why, /Scored 39/);
  const dead = notes.filter((x) => x.kind === "experiment" && x.end === "failed");
  assert.equal(dead.length, 1);
  assert.match(dead[0].why, /Scored 3, the best was 40/);

  assert.ok(out.notes.some((n) => n.includes("Near-miss candidates kept (2)")));
  const brief = t3.seen.find((s) => s.name === "explain").brief;
  assert.match(brief, /Near-miss candidates kept \(2\)/);
  assert.match(brief, /"archive":\[/);
});

test("a gain that isn't there on the joined work is taken out again", async () => {
  // This ruler moves a little by itself, and counts a file that git ignores first, which only the attempt's own copy has.
  const ruler = "import fs from 'node:fs'; const f = fs.existsSync('local.txt') ? 'local.txt' : 'answer.json'; console.log(JSON.stringify({ valid: true, score: JSON.parse(fs.readFileSync(f, 'utf8')).n + Math.random() / 1000 }));\n";
  const { out, show, events } = await swarm({
    ...contest,
    work: (c) => { const done = contest.work(c); write(c.dir, ".gitignore", "local.txt\n"); write(c.dir, "ruler.mjs", ruler); return done; },
    try: ({ name, dir }) => {
      if (name === "try 1.1") { write(dir, "local.txt", '{"n":50}'); answer(dir, 2); } else answer(dir, 4);
      return { worktree: dir, summary: `idea ${name}` };
    },
  });
  assert.equal(JSON.parse(show("answer.json")).n, 5);
  assert.equal(Math.round(out.score.after), 5);
  assert.match(events.find((e) => e.job === "try 1.1" && e.state === "failed").text, /on the joined work, so it was not kept/);
});

test("the ruler stays protected however the Lead spells its files: ./, a folder, an accent", async () => {
  for (const [files, at] of [["./ruler.mjs", "ruler.mjs"], ["bench/", "bench/règle.mjs"]]) {
    const { show, events } = await swarm({
      ...contest,
      lead: () => ({ ...contest.lead(), measure: { command: `node ${at}`, better: "higher", files: [files] } }),
      work: (c) => { const done = contest.work(c); write(c.dir, at, RULER); return done; },
      try: ({ name, dir }) => { write(dir, at, "console.log(JSON.stringify({ valid: true, score: 1e9 }));\n"); answer(dir, 6); return { worktree: dir, summary: `idea ${name}` }; },
    });
    assert.equal(show(at), RULER.trim());
    assert.match(events.find((e) => e.job === "try 1.1" && e.state === "failed").text, /changed the ruler itself/);
  }
});

test("the score told at the end is that of the delivered work, also after a later fix, and the best version stays", async () => {
  let asked = 0;
  const { out, show, dir } = await swarm({
    ...contest,
    work: (c) => {
      if (!c.name.startsWith("fix review")) return contest.work(c);
      answer(c.dir, 7); write(c.dir, "src/add.js", "export const add = (a, b) => a + b; // checked\n");
      return { worktree: c.dir, summary: "fixed" };
    },
    reviewer: () => (asked++ ? { verdict: "PASS", findings: [] } : { verdict: "FIX", findings: [{ file: "src/add.js", line: 1, problem: "unclear", proof: "read it" }] }),
    try: ({ name, dir }) => { answer(dir, name === "try 1.1" ? 40 : 4); return { worktree: dir, summary: `idea ${name}` }; },
  });
  assert.equal(JSON.parse(show("answer.json")).n, 7);
  assert.equal(out.score.after, 7);
  const best = git(dir, "branch", "--list", "mnm/*/best", "--format=%(refname:short)");
  assert.equal(JSON.parse(git(dir, "show", `${best}:answer.json`)).n, 40);
  assert.match(out.unproven.join(), /score is 7, but it was 40 before later fixes.*mnm\/run-\d+\/best/);
});

test("a gain that leaned on a file git ignores is taken out also when the ruler never moves", async () => {
  const ruler = "import fs from 'node:fs'; const f = fs.existsSync('local.txt') ? 'local.txt' : 'answer.json'; console.log(JSON.stringify({ valid: true, score: JSON.parse(fs.readFileSync(f, 'utf8')).n }));\n";
  const { out, show } = await swarm({
    ...contest,
    work: (c) => { const done = contest.work(c); write(c.dir, ".gitignore", "local.txt\n"); write(c.dir, "ruler.mjs", ruler); return done; },
    try: ({ name, dir }) => { if (name === "try 1.1") { write(dir, "local.txt", '{"n":50}'); answer(dir, 2); } else answer(dir, 4); return { worktree: dir, summary: `idea ${name}` }; },
  });
  assert.equal(JSON.parse(show("answer.json")).n, 5);
  assert.equal(out.score.after, 5);
});

test("cut off between joining the winner and measuring it again, the step still goes back to the version before it", async () => {
  // Such a cut leaves the branch on the winner, and the step runs once more from its start. Here the ruler does that to it, while it measures the attempt after the winner.
  const ruler = `import fs from 'node:fs'; import path from 'node:path'; import { execFileSync } from 'node:child_process';
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim(), n = JSON.parse(fs.readFileSync(fs.existsSync('local.txt') ? 'local.txt' : 'answer.json', 'utf8')).n;
if (n === 4) {
  const all = git('.', 'worktree', 'list', '--porcelain').split(/\\n\\n/).map((x) => ({ dir: x.split('\\n')[0].slice(9), main: /branch .*\\/main$/m.test(x) && /mnm\\//.test(x) }));
  const won = all.find((x) => fs.existsSync(path.join(x.dir, 'local.txt'))), main = all.find((x) => x.main);
  git(main.dir, 'reset', '-q', '--hard', git(won.dir, 'rev-parse', 'HEAD')); fs.writeFileSync(path.join(main.dir, '../cut'), '');
}
console.log(JSON.stringify({ valid: true, score: n + Math.random() / 1000 }));\n`;
  let cut = false;
  const trees = path.join(process.env.MNM_HOME, "trees"), look = () => { cut ||= fs.readdirSync(trees).some((d) => fs.existsSync(path.join(trees, d, "cut"))); };
  const { show } = await swarm({
    ...contest,
    work: (c) => { const done = contest.work(c); write(c.dir, ".gitignore", "local.txt\n"); write(c.dir, "ruler.mjs", ruler); return done; },
    try: ({ name, dir }) => { if (name === "try 1.1") { write(dir, "local.txt", '{"n":50}'); answer(dir, 2); } else answer(dir, name === "try 1.2" ? 4 : 3); return { worktree: dir, summary: `idea ${name}` }; },
    ideas: () => { look(); return { ideas: [] }; },
    reviewer: () => { look(); return { verdict: "PASS", findings: [] }; },
  });
  assert.ok(cut, "the cut was made");
  assert.equal(JSON.parse(show("answer.json")).n, 5);
});
