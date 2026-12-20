// Whole builds that wait less and pay fewer agents: straight to build, a plan that doesn't wait for the checks, gates that don't run twice.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { evilTest, git, project, sized, swarm, task, tmp, write } from "./fake-swarm.mjs";

/**
 * A project whose test check writes a line to `witness` every time it runs: once the file `go` is there, or after `ms` at the
 * latest. With `go` the test says when the check may end, so how busy the computer is doesn't decide what happens first.
 */
function slow(ms, witness, go = "") {
  const dir = project(), [at, start] = [witness, go].map((f) => JSON.stringify(f.replace(/\\/g, "/")));
  write(dir, "slow.cjs", `const fs = require("fs"), t = Date.now();\nconst tick = () => (${start} && fs.existsSync(${start})) || Date.now() - t > ${ms} ? fs.appendFileSync(${at}, "x") : setTimeout(tick, 20);\ntick();\n`);
  write(dir, "package.json", JSON.stringify({ type: "module", scripts: { test: "node slow.cjs && node --test test/", lint: "node --check src/a.js" } }));
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "slow");
  return dir;
}
const lane = (id, tasks) => ({ id, title: id, goal: `build ${id}`, manager: "", tasks });
const twoParts = () => ({ summary: "Two parts.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: [lane("core", [task("add"), task("more", { needs: ["add"] })]), lane("docs", [])] });
const work = ({ name, dir }) => {
  if (!name.includes("more")) write(dir, "src/add.js", "export const add = (a, b) => a + b;\n");
  if (!name.includes("add")) write(dir, "src/more.js", "export const more = 1;\n");
  return { worktree: dir, summary: "done" };
};

test("straight to build: no questions, no managers, one strong worker for the whole plan, and the checks and a review stay", async () => {
  const over = { ...sized("normal", [{ question: "Round?", choices: ["No", "Yes"] }]), lead: twoParts, manager: () => ({ tasks: [task("readme", { files: ["README.md"] })] }), work, "2-docs": ({ dir }) => { write(dir, "README.md", "add\n"); return { worktree: dir, summary: "docs" }; } };
  const usual = await swarm(over, { "Round?": "No" });
  const straight = await swarm(over, {}, { options: { straight: true } });
  assert.equal(usual.out.ok, true, JSON.stringify(usual.out));
  assert.equal(straight.out.ok, true, JSON.stringify(straight.out));
  // Nobody asks, sizes, debates, manages or reads ahead; the Lead plans and one worker builds it all.
  for (const n of ["questioner", "vet questions", "dispatcher", "scout", "examine 1", "settle", "manager 2-docs", "lane check 1-core", "referee"]) assert.ok(!straight.names.includes(n), n);
  assert.deepEqual(straight.names.filter((n) => /^\d-/.test(n)), ["1-all all 0"]);
  const brief = straight.t3.seen.find((s) => s.name === "1-all all 0").brief;
  assert.match(brief, /1\. add: write add\n2\. more: write more\n3\. docs: build docs/);
  assert.match(straight.t3.seen.find((s) => s.name === "lead").brief, /straight to building/);
  // What is checked stays: the project's checks with the hidden tests, and a reviewer from another family than the Lead.
  assert.ok(straight.names.includes("breaker") && straight.names.includes("reviewer"));
  assert.ok(straight.events.some((e) => e.type === "gate" && e.ok && e.results.some((r) => r.name === "harsh tests" && r.ok)));
  const start = straight.events.find((e) => e.type === "start");
  assert.equal(start.straight, true);
  assert.deepEqual(start.steps, ["plan", "build", "join", "test", "review"]);
  assert.match(straight.out.notes.join("\n"), /Straight to build/);
  // In numbers: the same plan took 13 agent turns the usual way, and 4 straight.
  assert.ok(straight.names.length * 2 < usual.names.length, `${straight.names.length} turns straight, ${usual.names.length} usually`);
  assert.equal(usual.events.find((e) => e.type === "start").straight, undefined);
});

test("the plan doesn't wait for the project's checks: only the work they judge does", async () => {
  const witness = path.join(tmp, "checked-before"), go = path.join(tmp, "settled");
  let settled = null;
  const { out } = await swarm({ settle: () => { settled = fs.existsSync(witness); fs.writeFileSync(go, ""); return { summary: "Adds numbers.", contract: "src/add.js exports add(a, b)", acceptance: ["add(2, 3) is 5"], lanes: [lane("core", [task("add")])], rulings: [] }; } },
    { "Round?": "No" }, { dir: slow(60000, witness, go) });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(settled, false, "the Lead settled the plan only once the checks from before had ended");
  // A run without a plan stops at once, not when the checks end: they haven't written their line yet.
  const never = path.join(tmp, "never"), over = path.join(tmp, "over");
  const stopped = await swarm({ lead: () => ({ summary: "?", contract: "", acceptance: [], lanes: [] }) }, { "Round?": "No" }, { dir: slow(60000, never, over) }).catch((e) => e);
  assert.match(String(stopped.message), /No plan/);
  assert.equal(fs.existsSync(never), false, "the run waited for the checks to end");
  fs.writeFileSync(over, "");
});

test("a gate after a hidden test file was ruled wrong runs only what failed: the work is the same, so what passed still passes", async () => {
  const witness = path.join(tmp, "test-runs");
  const { out, events } = await swarm({
    breaker: ({ dir }) => { write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5));")); write(dir, "tests/evil/odd.test.js", evilTest("test('odd', () => assert.equal(add('a', 1), 7));")); return { worktree: dir, summary: "t", command: "node --test tests/evil/*.test.js" }; },
    judge: () => ({ wrongTests: [{ file: "tests/evil/odd.test.js", reason: "nobody promised letters" }], broken: [] }),
  }, { "Round?": "No" }, { dir: slow(10, witness) });
  assert.equal(out.ok, true, JSON.stringify(out));
  const gates = events.filter((e) => e.type === "gate");
  assert.deepEqual(gates.map((g) => g.ok), [false, true]);
  assert.deepEqual(gates[1].results.map((r) => [r.name, !!r.reused]), [["lint", true], ["test", true], ["harsh tests", false]]);
});

test("after a review fix, the finders look again while the checks run", async () => {
  const f = { file: "src/add.js", line: 1, problem: "adds wrong", proof: "ran it" };
  let seen = 0;
  const { out, events, names } = await swarm({ reviewer: () => (seen++ ? { verdict: "PASS", findings: [] } : { verdict: "FIX", findings: [f] }), confirm: () => ({ verdicts: [{ n: 1, real: false, reason: "fixed" }] }),
    fix: ({ dir }) => { write(dir, "src/add.js", "// checked\nexport const add = (a, b) => a + b;\n"); return { worktree: dir, summary: "fixed" }; } });
  assert.equal(out.ok, true, JSON.stringify({ out, names }));
  const at = (p) => events.findIndex(p);
  const confirm = at((e) => e.type === "thinking" && /^confirm/.test(e.step ?? "")), gate = at((e) => e.type === "gate" && e.name === "final");
  assert.ok(confirm > 0 && gate > 0 && confirm < gate, `confirm at ${confirm}, gate at ${gate}`);
  const end = events.find((e) => e.type === "end");
  assert.ok(["plan", "build", "test", "review"].every((p) => typeof end.took[p] === "number"), JSON.stringify(end.took));
});

test("on a small job nobody writes hidden tests: the one reviewer is told to test the promises", async () => {
  const { out, names, t3 } = await swarm({}, { "Round?": "No" }, { config: { smallTests: false } });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(!names.includes("breaker") && !names.includes("referee"));
  assert.match(t3.seen.find((s) => s.name === "reviewer").brief, /Nobody wrote hidden tests, because this job is small/);
});
