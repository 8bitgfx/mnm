// Whole runs that don't work out at first: they try another way, stop when nothing changes, and say what isn't done.
import assert from "node:assert/strict";
import { test } from "node:test";
import { all as notesOf } from "../mnm/notes.mjs";
import { sized, swarm, write } from "./fake-swarm.mjs";

const add = (body) => ({ dir }) => { write(dir, "src/add.js", `export const add = (a, b) => ${body};\n`); return { worktree: dir, summary: `add is ${body}` }; };
const crash = () => { throw new Error("crashed"); };

test("checks that keep failing are repaired another way, told what was tried, as long as something changes", async () => {
  const bodies = ["a + b + 1", "add.n ? a + b : a === 2 ? 5 : 0", "a + b"]; // the second one gets one of two tests to pass
  let n = 0;
  const { out, t3 } = await swarm({ ...sized("normal"), work: add("a - b"), repair: (c) => add(bodies[n++])(c) });
  assert.equal(out.ok, true, JSON.stringify(out)); assert.equal(n, 3);
  const brief = (name) => t3.seen.find((s) => s.name === name).brief;
  assert.doesNotMatch(brief("repair build1 0"), /Already tried/);
  assert.match(brief("repair build2 0"), /Already tried[\s\S]*add is a \+ b \+ 1 Afterwards the same things failed[\s\S]*Find another way[\s\S]*Never make a check easier/);
  assert.doesNotMatch(brief("judge build2"), /Already tried/); // the Judge only says who is wrong
  assert.match(brief("judge build1"), /What the user wants[\s\S]*Add numbers/);
});

test("two repairs that change nothing are enough, and then it says so instead of claiming success", async () => {
  const { out, names } = await swarm({ ...sized("large"), work: add("a - b"), repair: (c) => add(c.name.includes("build1") ? "a * b" : "b - a")(c) });
  assert.equal(out.ok, false);
  assert.deepEqual(names.filter((x) => /^repair/.test(x)), ["repair build1 0", "repair build2 0"]);
  assert.match(out.notes.join(), /2 repairs didn't get the checks to pass, and the last two changed nothing/);
  assert.match(out.checks.join(), /harsh tests: failed/);
});

test("a job that failed in its part gets one more try on the joined work, unless it is impossible", async () => {
  const saved = await swarm({ "1-core add 0": crash, "1-core add 1": crash });
  assert.equal(saved.out.ok, true, JSON.stringify(saved.out)); assert.deepEqual(saved.out.unfinished, []);
  assert.match(saved.t3.seen.find((s) => s.name === "1-core finish add 0").brief, /write add[\s\S]*Already tried[\s\S]*crashed/);

  const no = ({ dir }) => ({ worktree: dir, summary: "", blocked: "there is no such API" });
  const lost = await swarm({ "1-core": no, repair: crash });
  assert.ok(!lost.names.some((x) => x.includes("finish"))); assert.match(lost.out.unfinished[0], /no such API/);
  assert.ok(notesOf(lost.dir).some((x) => x.kind === "open"));
});

test("plan mode: an answer that is still wrong is decided again, until the same thing stays wrong", async () => {
  const claims = (text) => ({ decision: `Use ${text}.`, why: "w", claims: [{ text, how: "h" }], rejected: [], unsure: [], next: [] });
  const run = (settle) => swarm({
    lead: ({ dir }) => ({ ...claims("A"), worktree: dir }), settle: ({ dir, name }) => ({ ...claims(settle(name)), worktree: dir, rulings: [] }),
    referee: ({ brief }) => ({ verdicts: [{ n: 1, state: /Use C/.test(brief) ? "held" : "broken", how: "tried it" }], missing: [] }),
  }, {}, { config: { mode: "plan" }, options: { size: "large" } });
  const good = await run((name) => (name === "settle" ? "B" : "C"));
  assert.equal(good.out.ok, true, JSON.stringify(good.out)); assert.equal(good.out.answer.decision, "Use C.");
  const bad = await run(() => "B");
  assert.equal(bad.out.ok, false);
  assert.deepEqual(bad.names.filter((x) => x.startsWith("settle")), ["settle", "settle 2"]); // B stayed wrong, so a third time is no use
});
