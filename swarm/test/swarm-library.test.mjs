// Whole runs: what they leave in the library without asking any AI, and what the next ones get of it.
import assert from "node:assert/strict";
import { test } from "node:test";
import * as N from "../mnm/memory/notes.mjs";
import { overview, read } from "../mnm/memory/library.mjs";
import { startServer } from "../app/server.mjs";
import { git, localFetch, project, script, sized, swarm, task, write } from "./fake-swarm.mjs";

const briefs = (t3) => (name) => t3.seen.find((s) => s.name === name).brief;
const me = (brief) => / --me ([0-9a-f]{6}) /.exec(brief)?.[1];

test("a build leaves its plan, finds, work and mistakes with how they ended, linked, and the next one is pointed to them", async () => {
  const dir = project(); // with more in it than this one function, as projects have
  for (const w of "garden lamp river stone bread violin carpet engine ladder window basket candle feather anchor pepper".split(" ")) write(dir, `docs/${w}.md`, `# The ${w}\n\nWhere the ${w} stands.\n`);
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "docs");
  const bug = { file: "src/add.js", line: 1, problem: "add ignores negative numbers", proof: "add(-1, 1) gave 2" };
  const { questions: _, ...small } = script()({ name: "lead" }), lead = (title, summary) => () => ({ ...small, summary, lanes: [{ ...small.lanes[0], tasks: [task("add", { title })] }] });
  const { out, events } = await swarm({
    ...sized("small"), lead: lead("Adding numbers", "Adds negative numbers with one function."), reviewer: () => ({ verdict: "FIX", findings: [bug] }),
    fix: ({ dir }) => { write(dir, "src/add.js", "// Also negative ones.\nexport const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "Negative numbers add up" }; },
  }, {}, { dir, replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  const all = overview(dir), of = (kind) => all.filter((n) => n.kind === kind), [plan] = of("plan"), [mistake] = of("mistake"), [goal] = of("goal"), [result] = of("result");
  assert.equal(plan.end, out.unproven.length ? "thin" : "works");
  assert.deepEqual([plan.from, result.from, mistake.from], [[goal.id], [plan.id], [plan.id]]);
  assert.equal(mistake.end, "works", "whoever found it says it is gone");
  assert.deepEqual(of("work").map((n) => n.text).sort(), ["Adding numbers: add works", "Fix review findings: Negative numbers add up"]);
  assert.ok(of("work").find((n) => /^Fix/.test(n.text)).from.includes(mistake.id));
  assert.ok(of("work").every((n) => n.model && n.run === goal.run && n.files.includes("src/add.js")));
  assert.match(N.fullText(dir, N.all(dir).find((n) => n.id === plan.id)), /Promised\n- add\(2, 3\) is 5\n\nContract\nsrc\/add\.js exports add/);
  assert.ok(!events.some((e) => e.type === "library"));

  const { t3 } = await swarm({ ...sized("large"), lead: lead("Subtract negative numbers", "Subtracts.") }, {}, { dir, payload: { goal: "Make add work for negative numbers with fractions" } }), brief = briefs(t3), next = overview(dir)[0].run;
  assert.match(brief("lead"), /# In the library about this \(from earlier work[^\n]*\n(- n_[^\n]*\n?){1,5}/);
  assert.match(brief("lead"), new RegExp(`- ${plan.id}: Adds negative numbers with one function\\. \\(a plan, `));
  assert.doesNotMatch(brief("lead").split("# In the library")[1], /with fractions/, "its own goal is no news");
  assert.match(brief("lead"), /- library find <words>, library read <id>/);
  for (const judge of ["reviewer", "breaker"]) assert.doesNotMatch(brief(judge), /In the library|library find|ignores negative/, judge);
  assert.throws(() => read(dir, mistake.id, { run: next, me: me(brief("breaker")) }), /your role/);
  assert.match(read(dir, mistake.id, { run: next, me: me(brief("lead")) }), /add\(-1, 1\) gave 2/);
  assert.equal(me(brief("examine 1")), undefined, "the Questioner gets nothing new");
  assert.doesNotMatch(brief("examine 1"), /In the library|library (?:find|read)/);
});

test("an answer keeps its experiments with their numbers, the finds and every claim", async () => {
  const held = () => ({ verdicts: [{ n: 1, state: "held", how: "tried it" }] });
  const lead = ({ dir }) => ({ worktree: dir, decision: "Keep the cache in memory.", why: "It is faster.", claims: [{ text: "Memory is faster", how: "ran it" }], rejected: [{ option: "Disk", why: "40 ms slower" }], unsure: [], next: [],
    tests: [{ ask: "Is memory faster than disk?", steps: ["Run a.mjs"], against: "Disk within 5 ms" }] });
  const { out, dir } = await swarm({
    ...sized("normal"), lead, settle: (c) => ({ ...lead(c), rulings: [] }), check: held,
    look: () => ({ found: [{ what: "lru-cache", where: "https://example.com/lru", effect: "Does it already." }] }),
    "try 1": ({ dir }) => ({ result: "for", found: "Memory 3 ms, disk 43 ms, 20 repeats.", worktree: dir }),
  }, {}, { config: { mode: "plan" }, payload: { goal: "Memory or disk for the cache?" } });
  const all = overview(dir), one = (kind) => all.find((n) => n.kind === kind), answer = one("decision");
  assert.deepEqual([one("experiment").end, one("experiment").why, one("source").text], ["works", "Memory 3 ms, disk 43 ms, 20 repeats.", "lru-cache"]);
  assert.deepEqual([...answer.from].sort(), [one("goal").id, one("source").id, one("experiment").id].sort());
  assert.equal(answer.end, out.unproven.length ? "thin" : "works");
  assert.match(N.fullText(dir, N.all(dir).find((n) => n.id === answer.id)), /\[held when tested\] Memory is faster[\s\S]*Disk: 40 ms slower/);
});

test("the panel gets the list without the full texts, one entry in full, and never the rules", async () => {
  const dir = project(), by = "the user", id = N.write(dir, { kind: "experiment", text: "Is it faster?", full: "Is it faster?\n\n3 ms against 43 ms", by, run: "r", end: "works" });
  N.write(dir, { kind: "rule", text: "Always ask first", by, proven: true });
  const server = await startServer(0, { t3: async () => "ok" }), at = `http://127.0.0.1:${server.address().port}/api/library?project=${encodeURIComponent(dir)}`;
  const get = (url) => localFetch(url).then(async (r) => ({ status: r.status, json: await r.json() }));
  try {
    const { json } = await get(at);
    assert.deepEqual(json.entries.map((e) => [e.id, e.end, "full" in e]), [[id, "works", false]]);
    assert.match((await get(`${at}&id=${id}`)).json.full, /43 ms/);
    assert.equal((await get(`${at}&id=n_0000000000`)).status, 404);
  } finally { await new Promise((ok) => { server.close(ok); server.closeAllConnections(); }); }
});

test("a try that the checks turned down stays with its cause, and whoever breaks the same test hears of it", async () => {
  const dir = project(), sum = "adds numbers";
  write(dir, "test/sum.test.js", `import test from 'node:test'; import { existsSync } from 'node:fs'; test('${sum}', () => { if (existsSync('src/bad1.js') || existsSync('src/bad2.js')) throw 1; });\n`);
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "test");
  const { questions: _, ...small } = script()({ name: "lead" }), tasks = [task("add", { title: "Adding" }), task("sub", { title: "Taking away", files: ["src/sub.js"], needs: ["add"] })];
  const work = (n, file) => ({ name, dir }) => {
    if (/again/.test(name)) git(dir, "rm", "-qf", "--ignore-unmatch", `src/bad${n}.js`); else write(dir, `src/bad${n}.js`, "export const x = 1;\n");
    write(dir, file, "export const add = (a, b) => a + b;\n");
    return { worktree: dir, summary: /again/.test(name) ? `took bad${n} out` : `put bad${n} in` };
  };
  const { out, t3 } = await swarm({ ...sized("small"), lead: () => ({ ...small, lanes: [{ ...small.lanes[0], tasks }] }), "1-core": (c) => (/ add /.test(c.name) ? work(1, "src/add.js") : work(2, "src/sub.js"))(c) }, {}, { dir }), brief = briefs(t3);
  assert.equal(out.ok, true, JSON.stringify(out));
  const turned = N.own(dir).filter((n) => n.test?.check === "test");
  assert.deepEqual(turned.map((n) => [n.text, n.end, n.test.failing]), [[`Adding: broke "${sum}"`, "failed", [sum]], [`Taking away: broke "${sum}"`, "failed", [sum]]]);
  assert.match(brief("1-core sub 0 again"), /What other jobs found about these tests:\n- Test "adds numbers" also failed for "Adding"\. Passed after: Adding: took bad1 out/);
  assert.doesNotMatch(brief("reviewer"), /What other jobs found|bad1 out/);
});
