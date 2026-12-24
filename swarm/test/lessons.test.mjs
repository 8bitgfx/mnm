// What other projects learned about a package reaches this one, and nothing about those projects does.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { elsewhere, lessons } from "../mnm/kit/elsewhere.mjs";
import { sources } from "../mnm/memory/entries.mjs";
import { dispute, offFile, own, write } from "../mnm/memory/notes.mjs";
import { declared, namesPackage, versionsNamed } from "../mnm/memory/depends.mjs";
import { folder, repo, withHome } from "./helpers.mjs";

const start = (project) => `${JSON.stringify({ type: "start", project })}\n`;
const app = (deps, more = {}) => repo({ "package.json": { name: "zz-here", dependencies: deps }, ...more });
/** `here` and other projects, and what one of them noted. */
const among = (here, others, f) => withHome(Object.fromEntries([here, ...others].map((d, i) => [`runs/r${i}.jsonl`, start(d)])), f);
const gotcha = (dir, text, more = {}) => write(dir, { kind: "gotcha", text, by: "a builder", run: "r1", ...more });

test("a lesson about a package this project uses is told, with whether it was proven and for which version, and without its project", async () => {
  const here = app({ vitest: "^3.0.0" }), shop = repo({ "a.js": "1\n" });
  await among(here, [shop], async () => {
    gotcha(shop, "vitest 2.1.4 ignores the limit on workers when it reads the config twice");
    gotcha(shop, "jest needs a longer wait on a slow computer"); // not used here
    write(shop, { kind: "goal", text: "vitest should be quicker", by: "the user", run: "r1" });
    const got = await lessons(here, { text: "Make the vitest run quicker" });
    assert.match(got, /^\n\n# .*another project/);
    assert.match(got, /- \[watch out, unchecked, true for vitest 2\.1\.4\] vitest 2\.1\.4 ignores/);
    assert.equal(got.split("\n- ").length, 2);
    assert.ok(!got.includes(path.basename(shop)));
    assert.equal(await lessons(here, { text: "Translate the invoices" }), "", "it has nothing to do with this work");
    assert.match(await lessons(here), /vitest/, "nobody said what the work is");
  });
});

test("what fits the work comes first, a file that uses the package counts, and at most n are told", async () => {
  const here = app({ vitest: "3", zustand: "5" }, { "src/store.js": 'import { create } from "zustand";\n' }), shop = repo({ "a.js": "1\n" });
  await among(here, [shop], async () => {
    gotcha(shop, "vitest keeps old results until the folder is empty");
    gotcha(shop, "zustand calls each listener twice in strict mode", { proven: true });
    const got = await lessons(here, { text: "vitest is slow", files: ["src/store.js"] });
    assert.ok(got.indexOf("vitest keeps") > 0 && got.indexOf("vitest keeps") < got.indexOf("zustand calls"), got);
    assert.match(got, /proven there\] zustand/);
    assert.equal((await lessons(here, { text: "vitest is slow", files: ["src/store.js"] }, 1)).split("\n- ").length, 2);
  });
});

test("nothing that names the other project, its files, its folder, its goal or its code gets out", async () => {
  const here = app({ vitest: "3" }), shop = repo({ "package.json": { name: "quokkamart" }, "src/checkoutWizard.js": "// the very long way that a basket is counted twice\n" }), third = repo({ "package.json": { name: "zebrabank" } });
  await among(here, [shop, third], async () => {
    write(shop, { kind: "goal", text: "Sell warm blankets to tall people in winter", by: "the user", run: "r1" });
    for (const t of ["vitest fails in Quokka Mart only", "vitest can't load checkoutWizard", `vitest reads ${shop.replace(/\\/g, "/")}/x`, "vitest shows the very long way that a basket is counted", "vitest was slow to sell warm blankets to tall people", "vitest needs what zebrabank has", "vitest wants joe@corp-mail.com to log in"]) gotcha(shop, t);
    assert.equal(await lessons(here, { text: "vitest" }, 9), "");
    gotcha(shop, "vitest runs hooks backwards", { why: "Seen in checkoutWizard" });
    const got = await lessons(here, { text: "vitest" }, 9);
    assert.match(got, /runs hooks backwards$/, "the reason stays behind when only that gives it away");
  });
});

test("a note that its project shares in its own repo is not taken for a copy of its code", async () => {
  const text = "vitest forgets every snapshot when two of them have one name", here = app({ vitest: "3" }), shop = repo({ "a.js": "1\n", "mnm-notes/2026-01-01-x.txt": `MnM notes.\n${text}\n` });
  await among(here, [shop], async () => { gotcha(shop, text); assert.match(await lessons(here, { text: "vitest" }), /forgets every snapshot/); });
});

test("what is disputed, contradicted, meant to stay, or known here already is not told", async () => {
  const here = app({ vitest: "3" }), a = repo({ "a.js": "1\n" }), b = repo({ "b.js": "2\n" });
  await among(here, [a, b], async () => {
    dispute(a, gotcha(a, "vitest needs a proxy to start"), "It doesn't", "a builder");
    gotcha(a, "vitest hides colours from the terminal", { here: true });
    gotcha(a, "vitest adds setTimeout(limit) to getRunTime() of earlier runs");
    gotcha(b, "vitest counts setTimeout(limit) for each run, not together with getRunTime()");
    gotcha(a, "vitest prints every warning twice when watching files");
    gotcha(here, "vitest prints every warning twice when watching files here");
    write(a, { kind: "deadend", text: "Speed up vitest: ran out of time", by: "the checks", run: "r1", proven: true, end: "failed" });
    assert.equal(await lessons(here, { text: "vitest" }, 9), "");
    gotcha(b, "vitest wants a folder for its cache");
    assert.match(await lessons(here, { text: "vitest" }, 9), /folder for its cache/);
    fs.writeFileSync(offFile(b), ""); // the user keeps the notes of that project to themselves
    assert.equal(await lessons(here, { text: "vitest" }, 9), "");
  });
});

test("no other projects, or no packages: nothing, and quickly", async () => {
  const here = app({ vitest: "3" });
  await among(here, [], async () => assert.equal(await lessons(here, { text: "vitest" }), ""));
  const bare = repo({ "a.js": "1\n" }), shop = repo({ "a.js": "1\n" });
  await among(bare, [shop], async () => { gotcha(shop, "vitest is slow"); assert.equal(await lessons(bare, { text: "vitest" }), ""); });
});

test("the Helper gets no note that must stay in its project, and not the name of a project", async () => {
  const here = repo({ "a.js": "1\n" }), shop = repo({ "a.js": "1\n" });
  await among(here, [shop], async () => {
    gotcha(shop, "Retry request only after a pause", { here: true });
    assert.deepEqual(await elsewhere(here, "retry request"), []);
    gotcha(shop, "Retry request with a longer pause each time");
    const got = await elsewhere(here, "retry request");
    assert.equal(got.length, 1);
    assert.match(got[0], /^\[learned in another project, unchecked\]/);
  });
});

test("a find with a link to the web stays here when it also leads to another project", () => {
  const at = (what, where = "https://example.com/doc", effect = "") => sources({ found: [{ what, where, effect }] }, "x", ["shop", "big-shop"])[0].here;
  assert.equal(at("A queue that waits"), false);
  assert.equal(at("A queue that waits", "https://github.com/a/shop/blob/main/q.js"), false, "a public repository with the same name");
  assert.equal(at("A queue for a shop"), false, "a plain word");
  assert.equal(at("A queue, also in C:/Dev/shop/q.js"), true);
  assert.equal(at("A queue", "https://example.com/doc and shop/src/q.js"), true);
  assert.equal(at("A queue", undefined, "Like the one in big-shop"), true);
  assert.equal(at("A queue", undefined, "Learned in another project"), true);
  assert.equal(at("A queue", "src/q.js"), true);
});

test("every common manifest says which packages a project has", () => {
  const d = folder({
    "package.json": { devDependencies: { "@scope/one": "1" } }, "requirements-dev.txt": "# x\n-r a.txt\nScikit_Learn>=1.2\n", "Cargo.toml": '[dependencies]\nserde = "1"\nglam.workspace = true\n[package.metadata]\nfoo = "x"\n',
    "pyproject.toml": '[project]\nname = "mine"\ndependencies = [\n  "torch>=2.1", # why\n  "uvicorn[standard]>=0.3",\n]\n[project.optional-dependencies]\ndev = ["pytest"]\n[tool.ruff]\nselect = ["E"]\n',
    "go.mod": "module x\nrequire (\n\tgithub.com/spf13/cobra v1.8.0\n)\n", "inner/app/package.json": { dependencies: { deepone: "1" } }, "node_modules/hidden/package.json": { dependencies: { no: "1" } }, "x.csproj": '<PackageReference Include="Newtonsoft.Json" Version="13" />',
  });
  assert.deepEqual([...declared(d)].sort(), ["@scope/one", "deepone", "github-com/spf13/cobra", "glam", "newtonsoft-json", "pytest", "ruff", "scikit-learn", "serde", "torch", "uvicorn"]);
});

test("a package whose name is a word is only meant where it is used as a name", () => {
  assert.equal(namesPackage("Click the next button", "next"), false);
  for (const t of ["`next` drops it", "next 15.1 drops it", "import next from it", "next@15.1.0"]) assert.equal(namesPackage(t, "next"), true, t);
  assert.equal(namesPackage("PyVRP is slow", "pyvrp"), true);
  assert.equal(namesPackage("vitest-axe is slow", "vitest"), false);
  assert.equal(namesPackage("it happened once a lot", "lot", false), false, "installed only because another package wants it");
});

test("a note keeps the version it names itself, also when nothing is installed", async () => {
  assert.deepEqual(versionsNamed("In highspy 1.15.1 and lodash@4.17.21, torch==2.6, tau=0.08, from 0.5 to 1.2.3, about 12.5% and Python 3.12"), { highspy: "1.15.1", lodash: "4.17.21", torch: "2.6", python: "3.12" });
  await withHome({}, () => {
    const d = folder({ "pyproject.toml": '[project]\ndependencies = ["numba"]\n', "package.json": { name: "mine", version: "1.0.0" } });
    gotcha(d, "In numba 0.68 and highspy 1.15.1 a score of 0.5 is slow › mine@1.0.0 test");
    assert.deepEqual(own(d)[0].pkgs, { numba: "0.68", highspy: "1.15.1" });
  });
});
