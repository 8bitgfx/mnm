// P5: taking over a whole build, and keeping one on a branch.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { git, put, repo, tmp } from "../../swarm/test/repos.mjs";

process.env.MNM_HOME = path.join(tmp, "home");
const R = await import("../../swarm/mnm/repo.mjs");
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));
const tree = (d, at = "HEAD") => git(d, "rev-parse", `${at}^{tree}`), has = (d, f) => fs.existsSync(path.join(d, f));

/** A project with the safe build on mnm/<run>/main, and other builds as commits beside it. */
async function two(run, ...builds) {
  const root = repo({ "a.js": "1\n", "old/deep.js": "old\n", ".gitattributes": "* -text\n", ".gitignore": "node_modules/\n.env\n" }), base = git(root, "rev-parse", "HEAD");
  const heads = builds.map((files, i) => {
    const d = path.join(tmp, `${run}-${i}`);
    git(root, "worktree", "add", "-q", "--detach", d, base);
    git(d, "rm", "-rq", "old"); put(d, files); git(d, "commit", "-qm", `build ${i}`);
    return git(d, "rev-parse", "HEAD");
  });
  const main = await R.branch(root, run, "main", base);
  put(main.dir, { "a.js": "safe\n", "safe-only/x.js": "stale\n" }); git(main.dir, "commit", "-qm", "safe");
  return { root, main, heads };
}

test("P5 the other build replaces everything tracked, on the same branch, and leaves what git ignores", async () => {
  // "replaces target's tracked working tree and index with commit's tree (removing stale files from the previous build without rewriting history or deleting gitignored files) and commits on target's current branch"
  const { root, main, heads: [wild] } = await two("r1", { "a.js": "wild\n", "new dir/ünï 🃏.js": "x\n" }), was = git(main.dir, "rev-parse", "HEAD");
  fs.mkdirSync(path.join(main.dir, "node_modules/dep"), { recursive: true });
  for (const [f, t] of [["node_modules/dep/i.js", "dep"], [".env", "KEY=1"], ["left-over.txt", "junk"], ["a.js", "half written"]]) fs.writeFileSync(path.join(main.dir, f), t);
  const message = "Adopt: the \"bold\" one; $(echo no) `x`";
  assert.deepEqual(await R.adopt(main.dir, wild, message), { ok: true, problem: "" });
  assert.equal(tree(main.dir), tree(root, wild));
  assert.equal(git(main.dir, "status", "--porcelain"), "");
  // "`git clean -fdq` (without `-x`, preserving gitignored directories like `node_modules`)"
  assert.deepEqual([has(main.dir, "safe-only/x.js"), has(main.dir, "old/deep.js"), has(main.dir, "left-over.txt"), has(main.dir, "new dir/ünï 🃏.js")], [false, false, false, true]);
  assert.deepEqual([has(main.dir, "node_modules/dep/i.js"), has(main.dir, ".env")], [true, true]);
  assert.equal(git(main.dir, "rev-parse", "--abbrev-ref", "HEAD"), main.branch);
  assert.equal(git(main.dir, "rev-parse", "HEAD^"), was, "one commit on top, no history rewritten");
  assert.equal(git(main.dir, "log", "-1", "--format=%s"), message);
  assert.equal(fs.readFileSync(path.join(root, "a.js"), "utf8"), "1\n", "the user's folder is left alone");
});

test("P5 a commit that isn't there is a problem in words, changes nothing, and the next one still works", async () => {
  // "Returns { ok: true, problem: "" } on success or { ok: false, problem: e.message } on failure"
  const { root, main, heads: [wild] } = await two("r2", { "a.js": "wild\n" }), was = git(main.dir, "rev-parse", "HEAD");
  const r = await R.adopt(main.dir, `${"0".repeat(39)}1`, "x");
  assert.equal(r.ok, false); assert.ok(r.problem.length > 0);
  assert.equal(git(main.dir, "rev-parse", "HEAD"), was); assert.ok(has(main.dir, "safe-only/x.js"));
  assert.equal((await R.adopt(main.dir, wild, "x")).ok, true);
  assert.equal((await R.adopt(main.dir, wild, "again")).ok, true, "the same build twice is no failure");
  assert.equal(tree(main.dir), tree(root, wild));
});

test("P5 many at once wait for each other, and the last one asked for is what stays", async () => {
  // "serialized with `locked(target, ...)`" and "serialized with `locked(root, ...)`"
  const { root, main, heads } = await two("r3", { "a.js": "w0\n", "w0.js": "0\n" }, { "a.js": "w1\n", "w1.js": "1\n" }, { "a.js": "w2\n", "w2.js": "2\n" });
  const order = [0, 1, 2, 1, 0, 2, 1], all = await Promise.all(order.map((i) => R.adopt(main.dir, heads[i], `take ${i}`)));
  assert.deepEqual(all.filter((r) => !r.ok), []);
  assert.equal(tree(main.dir), tree(root, heads[1])); assert.equal(git(main.dir, "status", "--porcelain"), "");
  const kept = await Promise.all(order.map((i) => R.keepBranch(root, "r3", "wildcard", heads[i])));
  assert.ok(kept.every((b) => b === "mnm/r3/wildcard"));
  assert.equal(git(root, "rev-parse", "mnm/r3/wildcard"), heads[1]);
});

test("P5 a kept build is a branch at exactly that commit, can move, and nobody's folder changes", async () => {
  // "keepBranch(root, run, name, commit) which points branch mnm/<run>/<name> at commit", "creates/updates branch ... and returns `mnm/${run}/${name}`"
  const { root, main, heads } = await two("r4", { "a.js": "one\n" }, { "a.js": "two\n" });
  const look = () => [git(root, "rev-parse", "HEAD"), git(root, "rev-parse", "--abbrev-ref", "HEAD"), git(root, "status", "--porcelain"), git(root, "rev-parse", main.branch)], was = look();
  for (const c of heads) {
    assert.equal(await R.keepBranch(root, "r4", "wildcard", c), "mnm/r4/wildcard");
    assert.equal(git(root, "rev-parse", "refs/heads/mnm/r4/wildcard"), c);
  }
  assert.deepEqual(look(), was);
});
