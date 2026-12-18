import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { folder, KEYS, load } from "./help.mjs";

/** What `pm run <name>` becomes when it is capped to 3 and the script is `text`. Fails when a file of the project changed. */
async function script(text, { pm = "npm", name = "test" } = {}) {
  const { capCommand } = await load("cap");
  const pkg = JSON.stringify({ scripts: { [name]: text } }, null, 1), dir = folder({ "package.json": pkg });
  const r = capCommand(`${pm} run ${name}`, dir, { workers: 3, env: {} });
  assert.deepEqual(fs.readdirSync(dir), ["package.json"]);
  assert.equal(fs.readFileSync(path.join(dir, "package.json"), "utf8"), pkg);
  assert.deepEqual({ ...r.env }, Object.fromEntries(KEYS.map((k) => [k, "3"])));
  return r.cmd;
}

// P9: "appends -- --test-concurrency=N (space instead of -- for yarn) for package-manager run scripts whose package.json script is flag-only "node --test",
// leaves scripts with positional file arguments or existing --test-concurrency unchanged ... and never edits any file in dir"
test("P9 a flag-only node --test script gets its limit, one with files doesn't", async () => {
  for (const pm of ["npm", "pnpm", "bun"]) assert.equal(await script("node --test", { pm }), `${pm} run test -- --test-concurrency=3`);
  assert.equal(await script("node --test", { pm: "yarn" }), "yarn run test --test-concurrency=3");
  assert.equal(await script("node --test --test-reporter=spec", { name: "test:unit" }), "npm run test:unit -- --test-concurrency=3");
  // Node ignores the flag after a file, so adding it there would only look like a cap.
  for (const same of ["node --test test/", "node --test a.test.mjs --test-reporter=spec", "node --test --test-concurrency=8", "node test/shard.mjs",
    "node --test && node x.mjs", "node --test; x", "node --test | x", "node --test || x", "vitest run", "eslint ."]) {
    assert.equal(await script(same), "npm run test", same);
  }
});

// P9: "appends --maxWorkers=N / --workers=N for direct or single-command script jest and playwright test unless already capped or chained (&&, ||, ;, |)"
test("P9 jest and playwright get theirs, unless they are capped or chained", async () => {
  const { capCommand } = await load("cap"), direct = (c) => capCommand(c, "", { workers: 3, env: {} }).cmd;
  for (const [c, flag] of [["jest", "--maxWorkers=3"], ["npx jest --ci", "--maxWorkers=3"], ["pnpm exec jest", "--maxWorkers=3"], ["jest --watchAll=false", "--maxWorkers=3"],
    ["playwright test", "--workers=3"], ["npx playwright test e2e --project=web", "--workers=3"]]) {
    assert.equal(direct(c), `${c} ${flag}`);
    assert.equal(await script(c), `npm run test -- ${flag}`);
    assert.equal(await script(c, { pm: "yarn" }), `yarn run test ${flag}`);
  }
  for (const c of ["jest --maxWorkers=50%", "jest --maxWorkers 2", "jest -w 2", "jest --runInBand", "jest --ci -i", "playwright test --workers=1", "playwright test --workers 1",
    "playwright test -j 2", "playwright install", "jest-codemods src", "jest && echo done", "jest || true", "jest; echo x", "jest | tee x", "playwright test && echo done", "playwright test | tee x"]) {
    assert.equal(direct(c), c);
    assert.equal(await script(c), "npm run test", c);
  }
});

// P9, contract: "dir has a readable package.json whose scripts[script] is a non-empty string"; "All other commands ... keep cmd unchanged"
test("P9 a missing, broken or odd package.json leaves the command alone", async () => {
  const { capCommand } = await load("cap");
  const cap = (c, files) => capCommand(c, folder(files), { workers: 3, env: {} }).cmd, pkg = (scripts) => ({ "package.json": { scripts } });
  for (const files of [{}, { "package.json": "{ not json" }, { "package.json": "null" }, { "package.json": {} }, pkg(null), pkg({ test: 5 }), pkg({ test: "" }), pkg({ test: ["node --test"] }), pkg({ other: "node --test" })]) {
    assert.equal(cap("npm run test", files), "npm run test", JSON.stringify(files));
  }
  for (const name of ["constructor", "toString"]) assert.equal(cap(`npm run ${name}`, pkg({})), `npm run ${name}`);
  for (const c of ["npm test", "npm run test -- --x", "npm run test && echo", "npm run", "cargo test", "go test ./...", "python -m pytest -q", "vitest run"]) {
    assert.equal(cap(c, pkg({ test: "node --test" })), c);
  }
});
