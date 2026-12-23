// The parts CI gives to several computers.
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { graph } from "./reach.mjs";
import { affected, jobs, names, nearest, pieces, read, split, stillFailed } from "./shard.mjs";

test("every test is in exactly one piece of one part, and CI runs every part", () => {
  const files = read(), inAll = (ps) => ps.flatMap((p) => (p.only ?? names(files[p.file]) ?? [p.file]).map((n) => `${p.file} ${n}`)).sort();
  const want = inAll(Object.keys(files).map((file) => ({ file })));
  assert.ok(want.length > 300);
  for (const n of [1, 2, 6, 99]) assert.deepEqual(inAll(split(pieces(files), n).flat()), want);
  assert.equal(names('test("a", () => {});\ntest(name, () => {});\n'), null, "a name that can't be read: the file stays whole");
  assert.deepEqual(names('click("a", {}, f);\ntest("b", f);\n'), ["a", "b"], "the browser tests are cut in pieces too");
  const yml = fs.readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8");
  for (const os of ["ubuntu", "windows"]) {
    const parts = [...new Set([...yml.matchAll(new RegExp(`swarm-${os}-\\dof\\d`, "g"))].map((m) => m[0]))], of = Number(parts[0]?.at(-1));
    assert.deepEqual(parts.sort(), Array.from({ length: of }, (_, i) => `swarm-${os}-${i + 1}of${of}`), os);
  }
});

test("the tests take half the cores, or as many at once as MNM_TEST_JOBS says", () => {
  assert.equal(jobs({}, 28), 14);
  assert.equal(jobs({}, 4), 2);
  assert.equal(jobs({ MNM_TEST_JOBS: "3" }, 28), 3);
  assert.equal(jobs({ MNM_TEST_JOBS: "nonsense" }, 28), 14);
});

test("with file names only those run, and an unknown one is an error", () => {
  const go = (...a) => spawnSync(process.execPath, [fileURLToPath(new URL("shard.mjs", import.meta.url)), ...a], { encoding: "utf8", env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  const r = go("swarm/test/plan.test.mjs");
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /^ok\s+\d+s plan\.test\.mjs, \d+ tests\n\d+ tests in \d+ s, all passed\n$/);
  assert.match(go("nope.test.mjs").stderr, /No test file nope\.test\.mjs/);
});

test("with times from last time a long file is cut by what its tests took, and still none is lost", () => {
  const files = { "a.test.mjs": 'test("one", f);\ntest("two", f);\ntest("three", f);\n' };
  const got = pieces(files, { "a.test.mjs one": 20, "a.test.mjs two": 1, "a.test.mjs three": 1 });
  assert.deepEqual(got.map((p) => p.only), [["one"], ["two", "three"]]);
  assert.equal(pieces(files, { "a.test.mjs one": 1, "a.test.mjs two": 1, "a.test.mjs three": 1 }).length, 1);
});

test("a change runs the tests that reach it: through imports, names in a test, and folders; not through a comment", () => {
  const files = {
    "swarm/test/a.test.mjs": 'import { x } from "../mnm/deep/x.mjs";', "swarm/test/b.test.mjs": 'spawn("node", [path.join(dir, "tool.mjs")]);', "swarm/test/c.test.mjs": '// like x.mjs\nimport "node:fs";',
    "swarm/test/d.test.mjs": 'const all = fs.readdirSync(new URL("../mnm/", import.meta.url));',
    "swarm/mnm/deep/x.mjs": 'import { y } from "../y.mjs";\n// see tool.mjs', "swarm/mnm/y.mjs": 'const HERE = path.dirname(fileURLToPath(import.meta.url));\nfs.readFileSync(path.join(HERE, "words.md"));', "swarm/mnm/words.md": "", "swarm/mnm/tool.mjs": 'const { z } = await import("./z.mjs");', "swarm/mnm/z.mjs": "", "docs/A.md": "",
  };
  const reach = graph("", Object.keys(files), (f) => files[f]), tests = Object.keys(files).filter((f) => f.endsWith(".test.mjs"));
  const who = (changed, more) => { const r = affected({ tests, reach, changed, ...more }); return [r.run.map((f) => f[11]).join(""), !!r.why]; };
  assert.deepEqual(who(["swarm/mnm/words.md"]), ["ad", false]);
  assert.deepEqual(who(["swarm/mnm/z.mjs"]), ["bd", false]);
  assert.deepEqual(who(["swarm/test/c.test.mjs"]), ["c", false]);
  assert.deepEqual(who([]), ["", false]);
  assert.deepEqual(who(["docs/A.md"]), ["abcd", true], "a file nobody is known to need runs everything");
  assert.deepEqual(who(["swarm/panel/src/App.tsx"]), ["", false], "the panel has checks of its own");
  assert.deepEqual(who(null), ["abcd", true], "without a main branch to compare with");
  assert.deepEqual(who(["swarm/mnm/words.md"], { passed: { "swarm/test/a.test.mjs": 1 }, mark: (f) => f }), ["d", false], "what passed with the same files is proven");
  assert.deepEqual(who([".oxlintrc.json"]), ["", false], "the lint has a job of its own");
  const near = (changed, more) => nearest({ run: tests, reach, changed: new Set(changed), idOf: (f) => files[f], ...more }).map((f) => f[11]).join("");
  assert.equal(near(["swarm/mnm/deep/x.mjs"]), "ad", "who names it");
  assert.equal(near(["swarm/mnm/y.mjs"]), "d", "a only reaches it");
  assert.equal(near(["swarm/mnm/y.mjs"], { before: (t) => (t.includes("/b.") ? { ...files, "swarm/mnm/tool.mjs": "before" } : files) }), "b", "what changed since it passed here, not since the main branch");
});

test("a program that names its own folder doesn't reach all of the project, a test that looks through the project does", () => {
  const files = { "swarm/package.json": "", "swarm/cli.mjs": 'const at = path.join(import.meta.dirname, "swarm");', "swarm/other.mjs": "", "swarm/test/a.test.mjs": 'import "../cli.mjs";', "swarm/test/b.test.mjs": 'scan(path.resolve(import.meta.dirname, ".."));' };
  const reach = graph("", Object.keys(files), (f) => files[f]);
  assert.deepEqual([...reach("swarm/test/a.test.mjs")].sort(), ["swarm/cli.mjs", "swarm/package.json", "swarm/test/a.test.mjs"]);
  assert.equal(reach("swarm/test/b.test.mjs").size, 5);
});

test("a file that passes takes only its own failures off the list", () => {
  const list = [{ file: "a", only: ["x"] }, { file: "b" }];
  assert.deepEqual(stillFailed(list, [{ p: { file: "b" }, ok: true }, { p: { file: "c" }, ok: false }]), [{ file: "a", only: ["x"] }, { file: "c" }]);
});
