// Work that only ran out of time goes on where it was, and repairs that share no file are made at the same time.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { readRecord } from "../mnm/models/scores.mjs";
import { groups, onlyUnfinished } from "../mnm/run/unfinished.mjs";
import { git, project, script, sized, swarm, task, write } from "./fake-swarm.mjs";

const add = "export const add = (a, b) => a + b;\n", late = (dir) => ({ worktree: dir, summary: "", blocked: "Time ran out during prototyping. The tests still have to be written." });

test("no time left and an own command that still ran are unfinished, everything else is a dead end", () => {
  for (const x of ["Time ran out before the final check.", "Out of time: two files are missing.", "Stopped by the time limit. Still to do: the tests.", "Time expired while waiting in the queue", "Turn ended early while waiting for background benchmark task-3", "The full sweep has not finished yet", "It could not run within this session because kit run remained queued"]) assert.equal(onlyUnfinished(x), true, x);
  for (const x of ["there is no such API", "the results aren't there", "The contract asks for two opposite things", "It needs a time zone database that isn't installed", ""]) assert.equal(onlyUnfinished(x), false, x);
  assert.equal(onlyUnfinished("The parser isn't written.", true), true);
});

test("what shares no file is repaired apart, what does or could stays together", () => {
  const w = (...files) => files.map((f, i) => ({ n: i + 1, files: [].concat(f) }));
  assert.deepEqual(groups(["a", "b", "c"], w("src/a.js", "src/b/", ["src\\b\\x.js"])), [["a"], ["b", "c"]]);
  assert.deepEqual(groups(["a", "b"], [{ n: 1, files: ["src/a.js"] }]), [["a", "b"]], "nobody knows where b is");
  assert.deepEqual(groups(["a", "b"], w("src/a.js", ".")), [["a", "b"]]);
  assert.deepEqual([groups(["a"], undefined), groups([], [])], [[["a"]], []]);
  assert.deepEqual(groups(["a", "b", "c", "d"], w("1", "2", "3", "4"), 2).flat().sort(), ["a", "b", "c", "d"]);
  assert.equal(groups(["a", "b", "c", "d"], w("1", "2", "3", "4"), 2).length, 2);
});

test("a worker whose time ran out goes on in its own thread, also when T3 replays the run", async () => {
  const { out, names, t3 } = await swarm({
    "1-core add 0": ({ dir }) => { write(dir, "src/half.js", "export const half = 1;\n"); return late(dir); },
    "1-core add 0 again": ({ dir }) => { assert.ok(fs.existsSync(`${dir}/src/half.js`)); write(dir, "src/add.js", add); return { worktree: dir, summary: "add works" }; },
  }, {}, { replay: true });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(names.filter((x) => x.startsWith("1-core")), ["1-core add 0", "1-core add 0 again"]);
  assert.match(t3.seen.find((s) => s.name === "1-core add 0 again").brief, /only unfinished[\s\S]*nobody wakes you/);
});

test("when more time wasn't enough either, the next one starts from the files that are there", async () => {
  const { out, t3, show } = await swarm({
    "1-core add 0": ({ dir }) => { write(dir, "src/half.js", "export const half = 1;\n"); return late(dir); }, "1-core add 0 again": ({ dir }) => late(dir),
    "1-core add 1": ({ dir }) => { assert.ok(fs.existsSync(`${dir}/src/half.js`), "it started over"); write(dir, "src/add.js", add); return { worktree: dir, summary: "add works" }; },
  });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.match(show("src/half.js"), /half/);
  assert.ok(Object.values(readRecord()).every((r) => r.n === r.passed), "running out of time was held against the model");
  assert.match(t3.seen.find((s) => s.name === "1-core add 1").brief, /Begun already[\s\S]*Don't start over/);
});

test("a turn that ended because its time was over is written down as late, before the next model is picked, also when it goes on or repairs", async () => {
  const over = () => { throw new Error("the agent's turn was stopped: it was not done after 45m"); }, dir = project(), seen = {};
  const rows = () => (readRecord(git(dir, "rev-parse", "--show-toplevel")).turns ?? []).filter((t) => t.late && t.here).length;
  const { out } = await swarm({
    "1-core add 0": over, "1-core add 0 so far": over,
    "1-core add 1": ({ dir }) => { seen.next = rows(); write(dir, "src/add.js", "export const add = () => 0;\n"); return { worktree: dir, summary: "add" }; },
    "repair build1 0": over, "repair build1 0 so far": ({ dir }) => { write(dir, "src/add.js", add); write(dir, "test/add.test.js", "// why\n"); return { worktree: dir, summary: "", blocked: "The test isn't written" }; },
    "repair build1 0 again": ({ dir }) => { seen.repair = rows(); return { worktree: dir, summary: "add works" }; },
  }, {}, { replay: true, dir });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(seen, { next: 1, repair: 2 }); assert.equal(rows(), 2);
});

test("who ran out of time twice in this run doesn't get its next long job, and a second try after that thinks no harder than the first", async () => {
  const run = async (difficulty, first) => {
    const chain = ["a1", "a2", "a3"].map((t, i, all) => task(t, { difficulty, needs: i ? [all[i - 1]] : [] }));
    const { t3, out } = await swarm({ lead: () => ({ summary: "Three.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: [{ id: "core", title: "Core", goal: "g", tasks: chain }] }),
      work: ({ dir, name }) => { if (/a[12] 0/.test(name)) first(); write(dir, "src/add.js", `export const add = (a, b) => a + b; // ${name}\n`); return { worktree: dir, summary: "done" }; } }, {}, { replay: true });
    assert.equal(out.ok, true, JSON.stringify(out));
    return (name) => { const { model, options } = t3.seen.find((s) => s.name === `1-core ${name}`).model; return { model, effort: options.find((o) => o.id === "effort").value }; };
  };
  const stopped = () => { throw new Error("the agent's turn was stopped: it was not done after 45m"); }, crash = () => { throw new Error("crashed"); };
  const good = await run("hard", () => {}), late = await run("hard", stopped);
  assert.deepEqual(["a1 0", "a2 0", "a3 0"].map((x) => good(x).model), Array(3).fill("claude-opus-5-5"));
  assert.equal(late("a1 0").model, "claude-opus-5-5"); assert.equal(late("a2 0").model, "claude-opus-5-5", "once is an accident"); assert.notEqual(late("a3 0").model, "claude-opus-5-5");
  const broke = await run("easy", crash), slow = await run("easy", stopped), levels = ["low", "medium", "high", "max"], at = (r, x) => levels.indexOf(r(x).effort);
  assert.ok(at(broke, "a1 1") > at(broke, "a1 0"), "after a crash it thinks harder"); assert.ok(at(slow, "a1 1") <= at(slow, "a1 0"), `${slow("a1 0").effort}, then ${slow("a1 1").effort}`);
});

const two = { ...sized("normal"), lead: () => ({ summary: "Adds.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: ["add", "other"].map((t) => ({ id: t, title: t, goal: t, tasks: [task(t)] })) }) };

test("two causes in different files are repaired at the same time, and the checks run once after both", async () => {
  let now = 0, peak = 0;
  const repair = async ({ dir, brief }) => {
    peak = Math.max(peak, ++now); await new Promise((r) => setTimeout(r, 1500)); now--;
    const mine = /^- (add|other) is wrong/m.exec(brief.split("Others repair")[0])[1];
    write(dir, `src/${mine}.js`, mine === "add" ? add : "export const other = 2;\n");
    write(dir, `test/${mine}.test.js`, "// what was wrong\n");
    return { worktree: dir, summary: `${mine} works` };
  };
  const { out, names, events, show } = await swarm({
    ...two, "1-add": ({ dir }) => { write(dir, "src/add.js", "export const add = () => 0;\n"); return { worktree: dir, summary: "x" }; }, "2-other": ({ dir }) => { write(dir, "src/other.js", "export const other = 0;\n"); return { worktree: dir, summary: "x" }; },
    judge: () => ({ wrongTests: [], broken: ["add is wrong", "other is wrong"], where: [{ n: 1, files: ["src/add.js"] }, { n: 2, files: ["src/other.js"] }] }), repair,
  });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.equal(peak, 2);
  assert.deepEqual(names.filter((x) => x.startsWith("repair")).sort(), ["repair build1 1 0", "repair build1 2 0"]);
  assert.match(show("src/other.js"), /2/); assert.match(show("src/add.js"), /a \+ b/);
  assert.deepEqual(events.filter((e) => e.type === "gate").map((e) => [e.name, e.ok]), [["build", false], ["build1", true]]);
});

test("a part that failed is finished while the rest is tested, and then everything is checked together", async () => {
  const good = script(), written = Promise.withResolvers(), crash = () => { throw new Error("crashed"); };
  const { out, events, names, show, dir } = await swarm({
    ...two, breaker: (c) => { const r = good(c); setTimeout(written.resolve, 1500); return r; }, "2-other 0": crash, "2-other 1": crash,
    "2-other other 0": async () => { await written.promise; crash(); }, "2-other other 1": crash,
    "2-other finish other 0": async ({ dir }) => { await new Promise((r) => setTimeout(r, 2500)); write(dir, "src/other.js", "export const other = 2;\n"); return { worktree: dir, summary: "other works" }; },
  });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.deepEqual(out.unfinished, []); assert.match(show("src/other.js"), /2/);
  assert.ok(names.includes("2-other finish other 0"));
  const at = (f) => events.findIndex(f), early = at((e) => e.type === "gate" && e.name === "build early");
  assert.ok(early > at((e) => e.job === "2-other finish other" && e.state === "working") && early < at((e) => e.job === "2-other finish other" && e.state === "done"), "nobody waited");
  assert.equal(events.findLast((e) => e.type === "gate").name, "build");
  assert.ok(git(dir, "branch", "--list").includes(out.branch));
});
