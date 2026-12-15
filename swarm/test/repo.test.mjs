// repo.mjs: branches and copies, next to other programs that use git at the same time.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { git, repo, tmp } from "./repos.mjs";

process.env.MNM_HOME = path.join(tmp, "home");
const { branch } = await import("../mnm/repo.mjs");
const { git: ours } = await import("../mnm/shell.mjs");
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

test("a copy whose folder was deleted is made again", async () => {
  const root = repo({ "a.js": "1" }), one = await branch(root, "r2", "main", "HEAD");
  fs.rmSync(one.dir, { recursive: true, force: true });
  const two = await branch(root, "r2", "main", "HEAD");
  assert.equal(git(two.dir, "rev-parse", "--abbrev-ref", "HEAD"), one.branch);
});
