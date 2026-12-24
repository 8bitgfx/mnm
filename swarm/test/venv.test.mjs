// A Python project's checks run with its own environment, also in a copy that has none, and test the copy's code.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { git, repo } from "./repos.mjs";
import { folder } from "./helpers.mjs";
import { sh } from "../mnm/basics/shell.mjs";
import { venvEnv, venvOf } from "../mnm/checks/venv.mjs";

process.env.MNM_HOME = folder({});

const win = process.platform === "win32", bin = win ? ".venv/Scripts" : ".venv/bin";

test("a copy uses the environment of the project it was made from, and its own code before anything installed", () => {
  const d = repo({ ".gitignore": ".venv\n", "src/shop/__init__.py": "" }), copy = `${d}-copy`;
  git(d, "worktree", "add", "-q", "--detach", copy);
  assert.deepEqual([venvOf(copy), venvEnv(copy, { PATH: "x" })], [null, {}], "nothing changes without one");
  fs.mkdirSync(path.join(d, bin), { recursive: true });
  fs.writeFileSync(path.join(d, bin, win ? "python.exe" : "python"), "");
  const env = venvEnv(copy, { Path: "x", PYTHONPATH: "mine" }), same = (a, b) => assert.equal(path.resolve(a).toLowerCase(), path.resolve(b).toLowerCase());
  const [first, second] = env.Path.split(path.delimiter);
  same(fs.realpathSync.native(first), fs.realpathSync.native(path.join(d, bin)));
  assert.equal(second, "x");
  assert.equal(env.PYTHONPATH, [path.join(copy, "src"), copy, "mine"].join(path.delimiter));
  assert.equal(venvOf(d).bin, path.resolve(d, bin));
});

test("where only python3 exists, a check that says python still runs", { skip: win }, async () => {
  const only = folder({}), both = folder({}), d = folder({}), was = process.env.PATH;
  const put = (dir, name, says) => fs.writeFileSync(path.join(dir, name), `#!/bin/sh\necho ${says} "$@"\n`, { mode: 0o755 });
  put(only, "python3", "three"); put(both, "python3", "three"); put(both, "python", "own");
  try {
    process.env.PATH = only; // node starts the shell by its full path
    assert.equal((await sh("python -m pytest 'a b'", d)).out, "three -m pytest a b\n");
    process.env.PATH = both;
    assert.equal((await sh("python x", d)).out, "own x\n", "a python of its own is left alone");
    assert.deepEqual(venvEnv(d, { PATH: folder({}) }), {}, "no python at all: nothing is made up");
  } finally { process.env.PATH = was; }
});
