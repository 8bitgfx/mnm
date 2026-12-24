// The git in this process against the real one: the same answers, and the same project afterwards.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fastGit } from "./fast-git.mjs";
import { tempDir } from "./helpers.mjs";

process.env.XDG_CONFIG_HOME = tempDir("mnm-fast-git-config-"); // the developer's own ~/.config/git/ignore would leave everything to the real git

const tmp = fs.realpathSync.native(tempDir("mnm-fast-git-"));
const ME = ["-c", "user.name=t", "-c", "user.email=t@t"];
const realGit = (cwd, args, input) => { const r = spawnSync("git", args, { cwd, input, env: { ...process.env } }); return r.status === 0 ? { out: r.stdout } : { code: r.status, err: String(r.stderr) }; };
const must = (cwd, ...args) => { const r = realGit(cwd, args); assert.ok(r.out, `${args.join(" ")}: ${r.err}`); return r.out.toString().trim(); };
const put = (d, all) => { for (const [f, t] of Object.entries(all)) { if (t === null) { fs.rmSync(path.join(d, f)); continue; } fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); } };
let n = 0;
const made = path.join(tmp, "made");
fs.mkdirSync(made);
must(made, "init", "-q", "-b", "main"); must(made, "config", "core.autocrlf", "false"); must(made, "config", "maintenance.auto", "false");
put(made, { "a.txt": "one\ntwo\n", "src/b.js": "b\n", "src/deep/c.js": "c", "package.json": "{}\n" }); must(made, "add", "-A"); must(made, ...ME, "commit", "-qm", "first");
must(made, "checkout", "-qb", "side"); put(made, { "src/new.js": "x\ny\n", "one.txt": "only", ".ci/a.yml": "on: push\n" }); must(made, "add", "-A"); must(made, ...ME, "commit", "-qm", "second"); must(made, "checkout", "-q", "main");
/** A project with a second commit on "side", all of it made by the real git. */
const project = () => { const d = path.join(tmp, `p${++n}`); fs.cpSync(made, d, { recursive: true }); return d; };
/** Reads: whatever it answers is what git says. `sure` has to be answered here, or this test would prove nothing. */
function same(d, args, sure = true) {
  const mine = fastGit(args, d);
  if (!mine) return assert.equal(sure, false, `left to the real git: ${args.join(" ")}`);
  const its = realGit(d, args);
  assert.deepEqual([mine.code ?? 0, mine.out?.toString()], [its.code ?? 0, its.out?.toString()], `${args.join(" ")} in ${d}`);
}
const READ = [
  ["rev-parse", "HEAD"], ["rev-parse", "HEAD^{tree}"], ["rev-parse", "HEAD^{commit}"], ["rev-parse", "side^"], ["rev-parse", "--show-toplevel"], ["rev-parse", "--git-common-dir"], ["rev-parse", "-q", "--verify", "MERGE_HEAD"],
  ["rev-parse", "--verify", "-q", "refs/heads/side"], ["rev-parse", "--verify", "-q", "refs/heads/none"], ["ls-tree", "-r", "HEAD"], ["ls-tree", "--name-only", "side", "src/"], ["ls-tree", "--name-only", "side", "none/"],
  ["ls-tree", "-r", "--name-only", "side", "--", "src", "one.txt", ".claude/x"], ["merge-base", "HEAD", "side"], ["merge-base", "side", "HEAD"], ["show", "HEAD:package.json"], ["show", "side:src/new.js"], ["show", "side:.ci/a.yml"], ["show", "side:none.js"], ["worktree", "list", "--porcelain"],
  ["diff", "--name-only", "main..side"], ["diff", "--name-only", "main", "side"], ["diff", "--name-status", "main..side", "--", ".", ":(exclude)src"], ["diff", "--name-only", "--diff-filter=d", "main..side"], ["diff", "main..side"], ["diff", "-U0", "main..side"], ["diff", "--shortstat", "main..side"],
  ["log", "-1", "--format=%B"], ["log", "--format=%H", "--fixed-strings", "--grep=second", "main..side"], ["log", "--format=%H", "--fixed-strings", "--grep=nothing", "main..side"], ["rev-list", "--merges", "--parents", "main..side"], ["rev-list", "--merges", "--parents", "-n", "500", "side"],
];
const NOW = [["status", "--porcelain"], ["status", "--porcelain", "--untracked-files=no"], ["status", "--porcelain", "-z", "-uall"], ["ls-files", "-co", "--exclude-standard"]];

test("what it answers is what git answers, in a project, in another copy of it, and with work that isn't saved", () => {
  const d = project(), copy = path.join(tmp, "copy");
  for (const a of [...READ, ...NOW]) same(d, a);
  must(d, "worktree", "add", "-q", "--detach", copy, "side"); must(d, "worktree", "add", "-q", "-b", "mnm/r1/main", path.join(tmp, "Branch"), "main");
  for (const at of [d, copy]) for (const a of [...READ, ...NOW]) same(at, a);
  for (const change of [{ "a.txt": "new\n" }, { "new/x/y.js": "1", "src/z.js": "2" }, { "src/b.js": null }]) { put(copy, change); for (const a of NOW) same(copy, a); }
  must(copy, "add", "a.txt", "new"); for (const a of NOW) same(copy, a);
});

test("what it does leaves the project as git leaves it", () => {
  const outfit = (at) => `commit refs/heads/mnm/r/for-1\ncommitter MnM <mnm@localhost> 0 +0000\ndata 8\nöutfit\n\nfrom ${at}\nM 100644 inline .claude/x.json\ndata 3\n{}\n\nM 100644 inline src/more/u.txt\ndata 0\n\n\n`;
  const STEPS = {
    "add and commit": [(d) => put(d, { "a.txt": "changed\n", "x/y.txt": "y", "src/b.js": null }), ["add", "-A", "--", "."], [...ME, "commit", "-q", "-m", "work"]],
    "add one": [(d) => put(d, { "x/y.txt": "y", "z.txt": "z" }), ["add", "--", "x"], [...ME, "commit", "-qm", "one"]],
    "an empty commit": [[...ME, "commit", "--allow-empty", "-qm", "nothing"]],
    merge: [(d) => put(d, { "mine/untracked.txt": "u" }), [...ME, "merge", "--no-ff", "-q", "-m", "join", "side"]],
    "take from there": [["checkout", "side", "--", "src"], ["rm", "-rqf", "--ignore-unmatch", "src/deep"], ["rm", "-qf", "--ignore-unmatch", "--", "a.txt"], ["rm", "-rqf", "--ignore-unmatch", "none"]],
    "off the staged files": [["rm", "-rqf", "--cached", "--ignore-unmatch", "--", "a.txt", "none.txt"], ["reset", "-q", "--", ":(glob)**/.mnm/**"]],
    "put back": [(d) => put(d, { "a.txt": "oops", "src/b.js": null }), ["checkout", "-q", "--", "."]],
    branches: [["branch", "-f", "mnm/r/start", "side"], ["branch", "-f", "mnm/r/start", "main"], ["branch", "-f", "mnm/r/other", "main"], ["branch", "-D", "mnm/r/other"], ["for-each-ref", "--format=%(refname:short)", "refs/heads/mnm/r/st*"]],
    "copies of the project": [(d) => [["worktree", "add", "-q", "--detach", `${d}-w1`, "side"], ["worktree", "add", "-q", "-b", "mnm/r/main", `${d}-w2`, "main"], ["worktree", "remove", "--force", `${d}-w1`]]],
    "a commit read from its input": [(d) => [["fast-import", "--quiet", "--force", { input: outfit(must(d, "rev-parse", "HEAD")) }], ["rev-parse", "mnm/r/for-1"]]],
    "a commit on top of another": [(d) => [[...ME, "commit-tree", must(d, "rev-parse", "side^{tree}"), "-p", "HEAD", "-p", "side", "-m", "both"], ["reset", "-q", "--soft", must(d, "rev-parse", "side")]]],
  };
  const left = (d) => ({
    staged: must(d, "ls-files", "-s"), state: must(d, "status", "--porcelain", "-uall"), refs: must(d, "for-each-ref", "--format=%(refname) %(tree) %(contents) %(authorname) %(authoremail)"), log: must(d, "log", "--format=%x01%T %B %an %ae %cn %P", "--all").replace(/ [0-9a-f]{40}/g, " parent").split("\x01").map((c) => c.trim()).sort(),
    head: must(d, "symbolic-ref", "HEAD"), copies: must(d, "worktree", "list").replaceAll(`/${path.basename(d)}`, "/").replace(/ [0-9a-f]{7} /g, " "),
    disk: fs.readdirSync(d, { recursive: true }).map(String).filter((f) => !/^\.git([\\/]|$)/.test(f)).sort(), others: fs.readdirSync(tmp).filter((f) => f.startsWith(`${path.basename(d)}-`)).map((f) => [f.replace(path.basename(d), ""), must(path.join(tmp, f), "status", "--porcelain", "-b")]),
  });
  for (const [name, steps] of Object.entries(STEPS)) {
    const [mine, its] = [project(), project()].map((d, i) => {
      const go = (args) => {
        if (typeof args === "function") { for (const a of args(d) ?? []) go(a); return; }
        const input = args.at(-1).input, a = input === undefined ? args : args.slice(0, -1), r = i ? realGit(d, a, input) : fastGit(a, d, input);
        assert.ok(r?.out, `${name}: ${a.join(" ")} ${i ? r.err : "was left to the real git"}`);
      };
      steps.forEach(go);
      assert.equal(realGit(d, ["fsck", "--strict", "--no-dangling"]).err, undefined, name);
      return left(d);
    });
    assert.deepEqual(mine, its, name);
  }
});

test("a new project is one that git takes for its own", () => {
  const d = path.join(tmp, "new");
  fs.mkdirSync(d); put(d, { "a.txt": "a\n" });
  for (const a of [["init", "-q", "-b", "main"], ["config", "core.autocrlf", "false"], ["config", "user.name", "t"], ["config", "user.email", "t@t"], ["add", "-A"], ["commit", "-qm", "first"]]) assert.ok(fastGit(a, d)?.out, a.join(" "));
  assert.equal(must(d, "log", "--format=%s %an %ae"), "first t t@t"); assert.equal(must(d, "status", "--porcelain", "-b"), "## main"); must(d, "fsck", "--strict");
});

test("what it isn't sure about is left to git, and nothing has changed then", () => {
  const cases = {
    "rules for what to ignore": [(d) => put(d, { ".gitignore": "*.log\n", "x.log": "x" }), ["add", "-A"], ["ls-files", "-co", "--exclude-standard"], ["status", "--porcelain"]],
    "a rename": [(d) => { fs.renameSync(path.join(d, "a.txt"), path.join(d, "b.txt")); must(d, "add", "-A"); }, ["status", "--porcelain"]],
    "line ends that change": [(d) => { must(d, "config", "core.autocrlf", "true"); put(d, { "crlf.txt": "a\r\n" }); }, ["add", "-A"], ["checkout", "side", "--", "src"]],
    "two sides that both changed": [(d) => { put(d, { "a.txt": "mine\n" }); must(d, ...ME, "commit", "-qam", "mine"); }, [...ME, "merge", "--no-ff", "-q", "-m", "join", "side"], ["merge-base", "HEAD", "side"]],
    "packed objects": [(d) => { put(d, { "p.txt": "packed\n" }); must(d, "add", "-A"); must(d, ...ME, "commit", "-qm", "packed"); must(d, "gc", "-q", "--prune=now"); }, ["ls-tree", "-r", "HEAD"], ["show", "HEAD:a.txt"]],
    "a hook": [(d) => put(d, { ".git/hooks/pre-commit": "#!/bin/sh\nexit 1\n", "a.txt": "x\n" }), [...ME, "commit", "-qm", "x"]],
    "nothing to commit": [[...ME, "commit", "-qm", "x"]],
    "a branch that is checked out": [["branch", "-D", "main"], ["worktree", "add", "-q", path.join(tmp, "again"), "main"]],
    "no project": [(d) => fs.rmSync(path.join(d, ".git"), { recursive: true }), ["rev-parse", "HEAD"], ["rev-parse", "--show-toplevel"]],
  };
  for (const [name, [first, ...rest]] of Object.entries(cases)) {
    const d = project(), args = typeof first === "function" ? rest : [first, ...rest];
    if (typeof first === "function") first(d);
    for (const a of args) assert.equal(fastGit(a, d), null, `${name}: ${a.join(" ")}`);
  }
});
