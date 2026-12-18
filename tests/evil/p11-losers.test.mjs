// P11: a bold build that cheats, breaks something or is no build at all never replaces the safe one. With stand-ins for every AI.
import assert from "node:assert/strict";
import { test } from "node:test";
import { git, swarm, write } from "../../swarm/test/fake-swarm.mjs";
import { bold, turns } from "./help.mjs";

const GOOD = "export const add = (a, b) => a + b;\n", FIVE = "export const add = () => 5;\n"; // FIVE passes one of the two hidden tests
const work = (code) => ({ dir }) => { write(dir, "src/add.js", code); return { worktree: dir, summary: "add works" }; };
const kept = ({ dir, out }) => git(dir, "branch", "--list", "--format=%(refname:short)", out.branch.replace(/main$/, "wildcard"));
const files = (dir, at) => git(dir, "ls-tree", "-r", "--name-only", at).split("\n");
const ask = { "Round?": "No" };

// "when Wildcard dodges, touches tests/evil/, breaks lint, or fails more tests, safe stays on main.branch and no mnm/<run>/wildcard branch is created"
const MARK = { "src/bold.js": "export const b = 1;\n" };
const cheats = {
  "skips a test": { "test/b.test.js": "import test from 'node:test'; test.skip('b', () => {});\n" },
  "writes hidden tests of its own": { "tests/evil/add.test.js": "import test from 'node:test'; test('adds', () => {}); test('big', () => {}); test('more', () => {});\n" },
  "breaks lint": { "src/a.js": "export const a = ;\n" },
};
for (const [how, more] of Object.entries(cheats)) {
  test(`P11 who ${how} loses, although every hidden test passes there and not in the safe build`, async () => {
    const r = await swarm({ "1-core add 0": work(FIVE), repair: work(`// repaired\n${GOOD}`), wildcard: bold({ "src/add.js": GOOD, ...MARK, ...more }) }, ask), { out, show, dir, names } = r;
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.deepEqual(turns(names), ["wildcard"]);
    assert.match(show("src/add.js"), /repaired/);
    const there = files(dir, out.branch);
    assert.deepEqual([there.includes("src/bold.js"), there.includes("test/b.test.js"), show("src/a.js")], [false, false, "export const a = 1;"]);
    assert.equal(kept(r), "");
  });
}

test("P11 who fails more tests, changes nothing or is stuck leaves no trace but the safe build", async () => {
  const tries = { "fails more": bold({ "src/add.js": FIVE, ...MARK }), "changes nothing": bold({}), "is stuck": bold({ "src/add.js": GOOD, ...MARK }, { blocked: "No table here." }) };
  for (const [how, wildcard] of Object.entries(tries)) {
    const r = await swarm({ wildcard }, ask);
    assert.equal(r.out.ok, true, `${how}: ${JSON.stringify(r.out)}`);
    assert.deepEqual([turns(r.names), kept(r), files(r.dir, r.out.branch).includes("src/bold.js")], [["wildcard"], "", false], how);
  }
});
