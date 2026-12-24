// Whole runs where attempts at a score are measured side by side: only when that changes no score, and never to name a winner.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { tempDir } from "./helpers.mjs";
import { script, sized, swarm, write } from "./fake-swarm.mjs";

const answer = (dir, n) => write(dir, "answer.json", JSON.stringify({ n }));
/** A ruler that waits as a time-limited solver does and writes down when it ran, where every reading sees the others. `score` is worked out from `n` and `beside`, how many run beside it. */
const WAITS = (ms, score) => `import fs from 'node:fs'; import path from 'node:path';
const at = process.env.MNM_TEST_LOG, n = JSON.parse(fs.readFileSync('answer.json', 'utf8')).n, t0 = Date.now(), me = path.join(at, 'on-' + process.pid);
fs.writeFileSync(me, ''); await new Promise((r) => setTimeout(r, ${ms} / 2));
const beside = fs.readdirSync(at).filter((f) => f.startsWith('on-')).length - 1;
await new Promise((r) => setTimeout(r, ${ms} / 2)); fs.rmSync(me);
fs.appendFileSync(path.join(at, 'ran.txt'), JSON.stringify({ n, t0, end: Date.now() }) + '\\n');
console.log(JSON.stringify({ valid: true, score: ${score} }));\n`;
async function waited(lanes, score, put, { ms = 560, more = () => {}, ...o } = {}) {
  const at = tempDir("mnm-waits-");
  Object.assign(process.env, { MNM_TEST_LOG: at, MNM_SCORE_LANES: String(lanes) });
  try {
    const r = await swarm({
      ...sized("normal"), lead: () => ({ ...script()({ name: "lead" }), measure: { command: "node ruler.mjs", better: "higher", files: ["ruler.mjs"], target: 60 } }),
      work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "ruler.mjs", WAITS(ms, score)); answer(dir, 5); return { worktree: dir, summary: "ruler works" }; },
      try: ({ name, dir }) => { answer(dir, put[name.slice(4)] ?? 1); more(name, dir); return { worktree: dir, summary: `idea ${name}` }; },
    }, {}, o);
    const ran = fs.readFileSync(path.join(at, "ran.txt"), "utf8").trim().split("\n").map((l) => JSON.parse(l)), tried = ran.filter((x) => x.n !== 5);
    const together = (list) => list.some((x) => list.some((y) => x !== y && x.t0 < y.end && y.t0 < x.end));
    return { ...r, ran, tried, together };
  } finally { delete process.env.MNM_TEST_LOG; delete process.env.MNM_SCORE_LANES; }
}

test("attempts are measured at once when company doesn't change the score, also when the run is replayed, and the winner is measured alone", async () => {
  const put = { "1.1": 20, "1.2": 30, "1.3": 2, "2.1": 70, "2.2": 3, "2.3": 4 };
  const many = await waited(3, "n", put, { replay: true });
  assert.equal(many.out.score.after, 70, JSON.stringify(many.out)); assert.equal(many.out.score.tries, 6); assert.equal(JSON.parse(many.show("answer.json")).n, 70);
  assert.equal(many.together(many.tried), true);
  assert.ok(many.events.some((e) => /Measuring 3 at once doesn't change it/.test(e.plain ?? "")));
  for (const n of [30, 70]) { // whoever won was read at least twice more with nobody beside it
    const quiet = many.tried.filter((x) => x.n === n && !many.tried.some((y) => y !== x && x.t0 < y.end && y.t0 < x.end));
    assert.ok(quiet.length >= 2, JSON.stringify(many.tried));
  }
});

test("attempts are measured one at a time when company makes the score worse", async () => {
  const r = await waited(3, "n - beside", { "1.1": 20, "1.2": 70 });
  assert.equal(r.out.score.after, 70); assert.equal(r.together(r.ran.filter((x) => x.n === 5)), true, "it was tried on the base");
  assert.equal(r.together(r.tried), false); assert.ok(r.events.some((e) => /one at a time: the score changes/.test(e.plain ?? "")));
});

test("company that only changes the scores of attempts never makes a winner: all of them are measured again alone, and so is every later round", async () => {
  // 3 looks like 90 in company, and 40 looks like 1.
  const r = await waited(3, "beside && n === 3 ? 50 : beside && n === 40 ? 1 : n", { "1.1": 3, "1.2": 40, "1.3": 2, "2.1": 65, "2.2": 3 });
  assert.equal(r.out.score.after, 65, JSON.stringify(r.out)); assert.equal(r.events.find((e) => e.job === "try 1.2" && e.state === "done")?.plain, "New best: 40.");
  const later = r.tried.filter((x) => x.t0 >= r.tried.find((y) => y.n === 65).t0); assert.equal(r.together(later), false);
});

test("an attempt that is tuned, or that uses a place all copies share, is never measured in company", async () => {
  const r = await waited(3, "n", { "1.1": 70, "1.2": 3, "1.3": 4 }, { more: (name, dir) => {
    if (name === "try 1.1") write(dir, "src/server.js", "import http from 'node:http';\nhttp.createServer().listen(8123);\n");
  } });
  assert.equal(r.out.score.after, 70); assert.equal(r.together(r.tried.filter((x) => x.n !== 70)), true);
  for (const x of r.tried.filter((y) => y.n === 70)) assert.ok(!r.tried.some((y) => y !== x && x.t0 < y.end && y.t0 < x.end));
});
