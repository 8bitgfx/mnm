// P11: two builds side by side, and plain code says which one stays. With stand-ins for every AI.
import assert from "node:assert/strict";
import { test } from "node:test";
import { evilTest, git, swarm, write } from "../../swarm/test/fake-swarm.mjs";
import { bold, BOLD, read, turns } from "./help.mjs";

const GOOD = "export const add = (a, b) => a + b;\n", FIVE = "export const add = () => 5;\n"; // FIVE passes one of the two hidden tests
const work = (code, more = {}) => ({ dir }) => { for (const [f, t] of Object.entries({ "src/add.js": code, ...more })) write(dir, f, t); return { worktree: dir, summary: "add works" }; };
const kept = ({ dir, out }) => git(dir, "branch", "--list", "--format=%(refname:short)", out.branch.replace(/main$/, "wildcard"));
const files = (dir, at) => git(dir, "ls-tree", "-r", "--name-only", at).split("\n");
const ask = { "Round?": "No" };

test("P11 more hidden tests passed: the Wildcard's code replaces the safe build, also when neither passes them all", async () => {
  const evil = ({ dir }) => {
    write(dir, "tests/evil/add.test.js", evilTest("test('adds', () => assert.equal(add(2, 3), 5)); test('big', () => assert.equal(add(40, 2), 42));"));
    write(dir, "tests/evil/odd.test.js", evilTest("test('odd', () => assert.equal(add('a', 1), 7));"));
    return { worktree: dir, summary: "t", command: "node --test tests/evil/*.test.js" };
  };
  const r = await swarm({
    breaker: evil, "1-core add 0": work(FIVE, { "src/stale.js": "export const s = 1;\n" }), wildcard: bold({ "src/add.js": GOOD, "src/bold.js": "export const b = 1;\n" }),
    judge: () => ({ wrongTests: [{ file: "tests/evil/odd.test.js", reason: "nobody promised letters" }], broken: [] }),
  }, ask), { out, show, names, dir, t3 } = r;
  // "when Wildcard's attempt passes strictly more hidden tests than the safe build ..., plain code adopts Wildcard's code onto main.branch"
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(show("src/add.js"), GOOD.trim());
  const there = files(dir, out.branch);
  assert.deepEqual(["src/bold.js", "src/stale.js", "tests/evil/add.test.js"].map((f) => there.includes(f)), [true, false, true], "the bold build as it is, with the hidden tests");
  // "capped at 1 turn", "at medium"
  assert.deepEqual(turns(names), ["wildcard"]);
  assert.ok(!names.some((n) => n.startsWith("repair")), "nobody repairs the build that was replaced");
  const seen = t3.seen.find((s) => s.name === "wildcard");
  assert.deepEqual([seen.model.model, seen.model.options?.[0].value], ["gemini-4-neon", "medium"]);
  // "presents the goal, the safe plan's summary and lane descriptions, `contract`, `acceptance`, `WILDCARD_PROMPT`"
  for (const text of ["Add numbers", "Adds numbers.", "src/add.js exports add(a, b)", "add(2, 3) is 5", read("swarm/mnm/wildcard.md").trim()]) assert.ok(seen.brief.includes(text), `the brief has: ${text.slice(0, 60)}`);
});

test("P11 both pass everything: built at the same time, the safe one stays, and the bold one waits clean on its own branch", async () => {
  const gate = () => { let open; const p = new Promise((r) => { open = r; }); return { open, p }; }, a = gate(), b = gate();
  // Each waits for the other to have begun. The timer only ends a run in which one comes after the other.
  const meet = async (mine, other) => { mine.open(true); let t; const met = await Promise.race([other.p, new Promise((r) => { t = setTimeout(r, 120000, false); })]); clearTimeout(t); return met; };
  const met = [], safe = `// safe\n${GOOD}`;
  const r = await swarm({
    "1-core add 0": async (c) => { met.push(await meet(a, b)); return work(safe)(c); },
    wildcard: async (c) => { met.push(await meet(b, a)); return bold({ "src/add.js": GOOD, "src/bold.js": "export const b = 1;\n" })(c); },
  }, ask), { out, show, dir, names, events } = r, branch = out.branch.replace(/main$/, "wildcard");
  // "Wildcard is cast by default in parallel with the safe build"
  assert.deepEqual(met, [true, true]);
  assert.deepEqual(turns(names), ["wildcard"]);
  // "safe stays on main.branch and Wildcard's verified code is preserved on branch mnm/<run>/wildcard and reported in out.notes"
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.equal(show("src/add.js"), safe.trim());
  assert.ok(!files(dir, out.branch).includes("src/bold.js"));
  assert.equal(kept(r), branch);
  assert.equal(git(dir, "show", `${branch}:src/add.js`), GOOD.trim());
  // "(leaving clean `wild.head` untouched)"
  const theirs = files(dir, branch);
  assert.deepEqual([theirs.includes("src/bold.js"), theirs.some((f) => f.startsWith("tests/evil/"))], [true, false]);
  const note = out.notes.find((n) => n.includes(branch));
  assert.ok(note?.includes(BOLD.idea) && note.includes(BOLD.whyBetter), JSON.stringify(out.notes));
  // "Log ... { type: "debate", from: "Wildcard", to: "Lead", ... }"
  assert.ok(events.some((e) => e.type === "debate" && e.from === "Wildcard" && e.to === "Lead"));
  assert.equal(git(dir, "status", "--porcelain"), "", "the user's own folder is as it was");
});
