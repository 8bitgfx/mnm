// Whole runs: builders, their copies, parts that depend on each other, and what a builder's work is refused for.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { git, lastRun, project, script, sized, swarm, task, write } from "./fake-swarm.mjs";

test("a worker that skips a test is sent back with the reason", async () => {
  let tries = 0;
  const { out, t3 } = await swarm({
    "1-core": ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => a + b;\n");
      write(dir, "test/b.test.js", tries++ ? "" : "import test from 'node:test'; test.skip('b', () => {});");
      return { worktree: dir, summary: "done" };
    },
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(t3.seen.find((s) => s.name === "1-core add 0 again").brief, /dodge the checks/);
});

test("a crashed worker is replaced by a different, stronger model", async () => {
  const { out, t3 } = await swarm({
    "1-core add 0": () => { throw new Error("out of quota"); },
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  const [a, b] = ["1-core add 0", "1-core add 1"].map((x) => t3.seen.find((s) => s.name === x).model.model);
  assert.equal(a, "deepseek-flash-free");
  assert.notEqual(a, b);
});

test("parts are built at the same time, and conflicting parts get joined", async () => {
  const lane = (id, ...tasks) => ({ id, title: id, goal: id, tasks });
  // Each waits until four are at work at once (20 s at most), so they overlap however busy the computer is, and nobody waits longer.
  let busy = 0, met = false;
  const slow = (f) => async (c) => {
    busy++;
    try {
      for (const end = Date.now() + 20000; !(met ||= busy >= 4) && Date.now() < end;) await new Promise((r) => setTimeout(r, 20));
      return f(c);
    } finally { busy--; }
  };
  const over = {
    ...sized("normal"), lead: () => ({ summary: "Two parts.", contract: "c", acceptance: [], lanes: [lane("x", task("add"), task("more")), lane("y", task("same"))] }),
    "1-x": slow(({ name, dir }) => { const add = name.includes("add"); write(dir, add ? "src/add.js" : "src/more.js", "export const add = (a, b) => a + b;\n"); if (add) write(dir, "src/a.js", "export const a = 2;\n"); return { worktree: dir, summary: "ok" }; }),
    "2-y": slow(({ dir }) => { write(dir, "src/a.js", "export const a = 3;\n"); return { worktree: dir, summary: "ok" }; }),
    breaker: slow(script().call.bind(script(), null)),
    untangle: ({ dir }) => { write(dir, "src/a.js", "export const a = 23;\n"); return { worktree: dir, summary: "joined" }; },
  };
  const { out, t3, show, names } = await swarm(over);
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(t3.peak() >= 4, `only ${t3.peak()} agents at once`);
  assert.match(show("src/a.js"), /23/);
  // T3 runs the workflow again from the top after every wait. That must not change what happens or pay anyone twice.
  met = false;
  const again = await swarm(over, {}, { replay: true });
  assert.ok(again.t3.replays() > 8);
  assert.equal(again.out.ok, true, JSON.stringify(again.out));
  assert.deepEqual([...again.names].sort(), [...names].sort());
});

test("a message reaches the other part before its next job, and a job starts as soon as its own needs are merged", async () => {
  let free; const slowMayEnd = new Promise((r) => (free = r));
  const file = (dir, f) => { write(dir, `src/${f}.js`, "export const add = (a, b) => a + b;\n"); return { worktree: dir, summary: `${f} works` }; };
  const lane = (id, tasks) => ({ id, title: id, goal: id, tasks });
  const { out, t3, events } = await swarm({
    ...sized("normal"),
    lead: () => ({ summary: "Two.", contract: "c", acceptance: [], lanes: [lane("x", [task("add")]), lane("y", [task("first"), task("slow"), task("next", { needs: ["first"] })])] }),
    "1-x": ({ dir }) => ({ ...file(dir, "add"), tell: `add now takes three numbers. ${"And this too. ".repeat(20)}The last one is optional` }),
    // Until the other part has said it, 60 s at most.
    "2-y first 0": async ({ dir }) => { for (const end = Date.now() + 60000; !lastRun().some((e) => e.type === "debate" && e.from === "x") && Date.now() < end;) await new Promise((r) => setTimeout(r, 50)); return file(dir, "first"); },
    // Would wait forever if "next" had to wait for the whole wave.
    "2-y slow 0": async ({ dir }) => { await slowMayEnd; return file(dir, "slow"); },
    "2-y next 0": ({ dir }) => { assert.ok(fs.existsSync(path.join(dir, "src/first.js"))); free(); return file(dir, "next"); },
  }, {}, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(t3.seen.find((s) => s.name === "2-y next 0").brief, /x: add now takes three numbers[^\n]*The last one is optional/);
  assert.ok(events.some((e) => e.type === "debate" && e.from === "x" && e.to === "y"));
});

test("nobody reads the same work twice, and a part the Lead left whole goes whole to one strong worker", async () => {
  const lane = (id, ...tasks) => ({ id, title: id, goal: `the goal of ${id}`, tasks });
  const { out, t3, names } = await swarm({
    ...sized("normal"), lead: () => ({ summary: "Two.", contract: "c", acceptance: ["add(2, 3) is 5"], lanes: [lane("x", task("add")), lane("y")] }),
    "2-y": ({ dir }) => { write(dir, "src/more.js", "export const more = 1;\n"); return { worktree: dir, summary: "ok" }; },
  });
  assert.equal(out.ok, true, JSON.stringify(out));
  const of = (n) => t3.seen.filter((s) => s.name.startsWith(n));
  assert.deepEqual(names.filter((n) => !/^(dispatcher|look up|lead|examine|relevant|wildcard|settle|vet|breaker|1-x add 0|2-y all 0|reviewer|librarian)/.test(n)), []);
  assert.match(of("2-y")[0].brief, /the goal of y/); assert.notEqual(of("2-y")[0].model.model, "deepseek-flash-free");
  assert.equal(of("reviewer").length, 1);
  assert.match(of("breaker")[0].brief, /add\(2, 3\) is 5/); assert.match(of("reviewer")[0].brief, /parts stubbed or faked/);
});

test("work that was there already counts as done, but only when the agent says how it knows", async () => {
  const lanes = [{ id: "core", title: "Core", goal: "add", tasks: [task("add"), task("again", { needs: ["add"] })] }];
  const lead = () => ({ summary: "Adds numbers.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes });
  const { out, names } = await swarm({ lead, "1-core again 0": ({ dir }) => ({ worktree: dir, summary: "nothing to do", already: "add(2, 3) gives 5" }) });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(!names.includes("1-core again 0 again"));
  const idle = await swarm({ lead, "1-core again": ({ dir }) => ({ worktree: dir, summary: "done" }) });
  assert.ok(idle.names.includes("1-core again 0 again"));
});

test("the Lead can choose how the team works and leave out what proves nothing, and the next run hears what worked", async () => {
  const plan = script()({ name: "lead" }), way = "One script writes every converter from the table.";
  const lead = () => ({ ...plan, way, leave: [{ step: "hidden tests", why: "It is only a text." }] });
  const { out, t3, names, dir } = await swarm({ ...sized("normal"), lead });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(!names.includes("breaker") && names.includes("reviewer") && !names.includes("check"));
  assert.match(t3.seen.find((s) => s.name === "1-core add 0").brief, /One script writes every converter/);
  assert.match(t3.seen.find((s) => s.name === "reviewer").brief, /Nobody wrote hidden tests, because the Lead said: It is only a text/);
  assert.match(out.notes.join("\n"), /Nobody wrote hidden tests, because the Lead said: It is only a text/);
  const next = await swarm(sized("small"), {}, { dir });
  assert.match(next.t3.seen.find((s) => s.name === "lead").brief, /A way of working that passed every check: One script/);
});

test("a check that disappears, and the user's own folder, are refused", async () => {
  const gone = await swarm({ work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "package.json", "{}"); return { worktree: dir, summary: "done" }; } });
  assert.equal(gone.out.ok, false);
  assert.match(gone.t3.seen.find((s) => s.name === "1-core add 0 again").brief, /"test" check before this work, and now it is gone/);
  const mine = project();
  const inMine = await swarm({ work: () => { write(mine, "src/add.js", "x"); return { worktree: mine, summary: "done" }; } }, {}, { dir: mine });
  assert.equal(inMine.out.ok, false);
  assert.match(inMine.out.notes.join(), /Your own folder changed/);
  assert.equal(git(mine, "log", "--oneline").split("\n").length, 1);
});

test("a test that breaks next to one that was already failing is not excused", async () => {
  const dir = project();
  write(dir, "test/a.test.js", "import test from 'node:test'; import { a } from '../src/a.js'; test('old trouble', () => { throw 1; }); test('a is one', () => { if (a !== 1) throw 1; });\n");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "broken");
  let tries = 0;
  const { out, t3 } = await swarm({ "1-core": ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n"); write(dir, "src/a.js", `export const a = ${tries++ ? 1 : 2};\n`); return { worktree: dir, summary: "done" }; } }, {}, { dir });
  assert.match(t3.seen.find((s) => s.name === "1-core add 0 again").brief, /new since this work started:\na is one/);
  assert.equal(out.ok, true, JSON.stringify(out));
});

test("what the Dispatcher says a run needs, and the Lead a job, decides who gets the work", async () => {
  const lead = script()({ name: "lead" }), weigh = { smart: 5, fast: 1, cheap: 1, focus: ["coding"] };
  const by = async (job) => {
    fs.rmSync(process.env.MNM_HOME, { recursive: true, force: true }); // what a model did in earlier jobs counts too
    const { out, t3, events } = await swarm({ dispatcher: () => ({ size: "small", why: "x", reasoning: "high", weigh: { cheap: 5, focus: ["reasoning"] } }), lead: () => ({ ...lead, lanes: [{ ...lead.lanes[0], tasks: [task("add", job)] }] }) }, {}, { replay: true });
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.match(t3.seen.find((s) => s.name === "lead").brief, /models --for medium --smart 5/);
    assert.deepEqual(events.find((e) => e.who === "Dispatcher" && e.type === "said").text.weigh, { cheap: 5, focus: ["reasoning"] });
    return t3.seen.find((s) => s.name === "1-core add 0").model.model;
  };
  assert.equal(await by({}), "deepseek-flash-free");
  assert.notEqual(await by({ weigh }), "deepseek-flash-free");
});
