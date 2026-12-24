// repo.mjs: branches and copies, next to other programs that use git at the same time.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { git, repo, tmp } from "./repos.mjs";

process.env.MNM_HOME = path.join(tmp, "home");
const { blobs, branch, collect, inspect, mergeInto } = await import("../mnm/run/repo.mjs");
const { git: ours } = await import("../mnm/basics/shell.mjs");
after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }));

test("a new branch leaves alone the copy that T3 is still creating", async () => {
  const root = repo({ "a.js": "1" }), half = path.join(root, ".git/worktrees/half");
  fs.mkdirSync(half, { recursive: true }); // what `git worktree add` makes first
  await branch(root, "r1", "main", "HEAD");
  assert.ok(fs.existsSync(half));
});

test("a commit of ours leaves it alone too", async () => {
  const root = repo({ "a.js": "1" }), half = path.join(root, ".git/worktrees/half");
  git(root, "config", "maintenance.autoDetach", "false"); // git's own tidying, but before the commit returns
  for (const d of [half, `${half}2`]) fs.mkdirSync(d, { recursive: true });
  await ours(root, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "two");
  assert.ok(fs.existsSync(half));
});

test("notes that tools leave in a copy stay out of the work, also in a subfolder and when the project ignores them itself", async () => {
  for (const ignored of [".drip/\n.mnm/\n", "other/\n"]) {
    const root = repo({ "a.js": "1", ".gitignore": ignored }), c = await branch(root, `r9${ignored.length}`, "main", "HEAD"), own = path.join(tmp, `own${ignored.length}`);
    git(root, "worktree", "add", "-q", "--detach", own, c.branch);
    for (const f of [".drip", ".mnm", "web/.drip", "web/.mnm"]) { fs.mkdirSync(path.join(own, f), { recursive: true }); fs.writeFileSync(path.join(own, f, "x"), "x"); }
    fs.writeFileSync(path.join(own, "b.js"), "2");
    assert.deepEqual((await collect(root, own, c.branch, "work", [])).changed, ["b.js"]);
  }
});

test("a copy whose folder was deleted is made again", async () => {
  const root = repo({ "a.js": "1" }), one = await branch(root, "r2", "main", "HEAD");
  fs.rmSync(one.dir, { recursive: true, force: true });
  const two = await branch(root, "r2", "main", "HEAD");
  assert.equal(git(two.dir, "rev-parse", "--abbrev-ref", "HEAD"), one.branch);
});

test("work that was merged just before T3 Code closed still counts, and a merge that changes no file is finished", async () => {
  const root = repo({ "a.js": "1", "b.js": "1" }), main = await branch(root, "r3", "main", "HEAD"), copy = path.join(tmp, "copy");
  git(root, "worktree", "add", "-q", "--detach", copy, main.branch);
  const look = () => inspect(root, copy, main.branch, "work", {});
  assert.match((await look()).problem, /Nothing was changed/);
  fs.writeFileSync(path.join(copy, "a.js"), "2");
  assert.ok((await mergeInto(main.dir, (await look()).head, "m")).ok);
  assert.equal((await look()).ok, true);
  // Newer work in the same place: the agent keeps its own side, so the merge itself changes nothing.
  fs.writeFileSync(path.join(main.dir, "a.js"), "3"); git(main.dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qam", "newer");
  fs.writeFileSync(path.join(copy, "a.js"), "4");
  const clash = await mergeInto(main.dir, (await look()).head, "m");
  assert.equal(clash.conflict, true);
  assert.throws(() => git(copy, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "--no-commit", main.branch));
  fs.writeFileSync(path.join(copy, "a.js"), "4");
  assert.ok((await mergeInto(main.dir, (await look()).head, "m")).ok);
});

test("what was already failing in the copy a job began from isn't blamed on it, what it breaks itself is", async () => {
  const says = (name, f) => `import test from "node:test"; import fs from "node:fs"; test("${name}", () => { if (fs.existsSync("${f}")) throw new Error("wrong"); });\n`;
  const root = repo({ "package.json": JSON.stringify({ type: "module", scripts: { test: "node --test" } }), "test/a.test.js": says("the a one", "bad-a"), "test/b.test.js": says("the b one", "bad-b") });
  const began = git(root, "rev-parse", "HEAD"), main = await branch(root, "r5", "main", "HEAD"), own = path.join(tmp, "later");
  fs.writeFileSync(path.join(main.dir, "bad-a"), ""); git(main.dir, "add", "-A"); git(main.dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "other work broke a");
  git(root, "worktree", "add", "-q", "--detach", own, main.branch);
  const look = () => inspect(root, own, main.branch, "work", { began });
  fs.writeFileSync(path.join(own, "new.js"), "1");
  const fine = await look();
  assert.equal(fine.ok, true, fine.problem);
  assert.equal(fine.checks.find((c) => c.name === "test").known, true);
  fs.writeFileSync(path.join(own, "bad-b"), "");
  const bad = await look();
  assert.equal(bad.ok, false);
  assert.match(bad.problem, /because of this work:\nthe b one\nThe rest failed before/);
  assert.ok(!git(root, "worktree", "list").includes("before-"), "the copy to compare with is gone");
});

/** A project, and an agent's copy of it in which `files` are written. */
function worked(files, config = []) {
  const root = repo({ "a.test.js": "test('a', () => {});\n" }), own = `${root}-own`;
  if (config.length) git(root, "config", ...config);
  git(root, "worktree", "add", "-q", "--detach", own, "HEAD");
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(own, f)), { recursive: true }); fs.writeFileSync(path.join(own, f), t); }
  return inspect(root, own, git(root, "rev-parse", "HEAD"), "work", { mine: [root] });
}

test("a test that only runs itself is caught, whatever the user's own git settings say about diffs", async () => {
  for (const config of [["color.ui", "always"], ["color.diff", "always"], ["diff.external", "true"]]) {
    const r = await worked({ "a.test.js": "test.only('a', () => {});\n" }, config);
    assert.match(r.problem, /skips or isolates tests/, config.join("="));
  }
});

test("files with accents in their names keep their names, so a changed hidden test is still noticed", async () => {
  const r = await worked({ "tests/evil/café.test.js": "1\n" });
  assert.deepEqual(r.changed, ["tests/evil/café.test.js"]);
  assert.match(r.problem, /hidden tests/);
  assert.deepEqual(Object.keys(await blobs(repo({ "müller/é à.js": "1" }))), ["müller/é à.js"]);
});

test("when git says no, the message names what git was asked, not a setting", async () => {
  const d = repo({ "a.txt": "1" });
  await assert.rejects(ours(d, "-c", "user.name=MnM", "-c", "user.email=m@m", "commit", "-q", "-m", "x"), /^Error: git commit: /);
});
