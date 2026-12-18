// A check's test runner gets a share of the cores through its environment or command line, and the project's files stay as they are.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { capCommand, runnerEnv, runnerWorkers } from "../mnm/cap.mjs";
import { sh } from "../mnm/shell.mjs";
import { folder } from "./helpers.mjs";

const KEYS = ["VITEST_MAX_WORKERS", "PYTEST_XDIST_AUTO_NUM_WORKERS", "JEST_WORKERS", "PLAYWRIGHT_WORKERS", "MNM_TEST_JOBS", "CARGO_BUILD_JOBS", "RUST_TEST_THREADS", "GOMAXPROCS"];
const capped = (cmd, dir) => capCommand(cmd, dir, { workers: 3, env: {} }).cmd;

test("all checks together get half the cores, and each at least one worker", () => {
  for (const [cores, slots, n] of [[16, 2, 4], [12, 2, 3], [8, 1, 4], [4, 2, 1], [2, 2, 1], [1, 1, 1], [0, 0, 1], [32, 64, 1]]) assert.equal(runnerWorkers({ cores, slots, env: {} }), n, `${cores} cores, ${slots} slots`);
  for (const [own, n] of [["6", 6], ["2.9", 2], ["0", 4], ["-3", 4], ["many", 4], ["", 4], ["Infinity", 4]]) assert.equal(runnerWorkers({ cores: 16, slots: 2, env: { MNM_RUNNER_WORKERS: own } }), n, `MNM_RUNNER_WORKERS=${own}`);
});

test("the environment caps every runner, but keeps what the user set", () => {
  assert.deepEqual(runnerEnv(3, {}), Object.fromEntries(KEYS.map((k) => [k, "3"])));
  assert.equal(runnerEnv(0.5, {}).GOMAXPROCS, "1");
  const base = Object.freeze({ GOMAXPROCS: "9", JEST_WORKERS: "", OTHER: "x" }), env = runnerEnv(2, base);
  assert.deepEqual(Object.keys(env), KEYS.filter((k) => k !== "GOMAXPROCS"));
  assert.equal(env.JEST_WORKERS, "2");
  assert.deepEqual(capCommand("cargo test", "", { workers: 2.5, env: base }), { cmd: "cargo test", env, workers: 2 });
});

test("a runner that only listens to its command line gets the flag there", () => {
  for (const [cmd, want] of [
    ["node --test", "node --test --test-concurrency=3"],
    ["node --test a.test.mjs b.test.mjs", "node --test --test-concurrency=3 a.test.mjs b.test.mjs"],
    ["node --import tsx --test --test-reporter=spec test/", "node --import tsx --test --test-concurrency=3 --test-reporter=spec test/"],
    ['"C:\\Program Files\\nodejs\\node.exe" --test a.mjs', '"C:\\Program Files\\nodejs\\node.exe" --test --test-concurrency=3 a.mjs'],
    ["jest", "jest --maxWorkers=3"],
    ["npx jest --ci src", "npx jest --ci src --maxWorkers=3"],
    ["pnpm exec jest", "pnpm exec jest --maxWorkers=3"],
    ["playwright test", "playwright test --workers=3"],
    ["npx playwright test e2e", "npx playwright test e2e --workers=3"],
  ]) assert.equal(capped(cmd), want);
});

test("a command that is chained, capped already or something else stays as it is, and still gets the environment", () => {
  for (const cmd of [
    "node --test && echo ok", "node --test || true", "jest; echo", "jest | tee log", "jest & wait", "jest\necho", "jest `ls`", "jest $(ls)",
    "node --test --test-concurrency=8", "node --test --test-concurrency 8 a.mjs", "node app.mjs --test", "node --test-reporter=spec a.mjs", "node-gyp --test",
    "jest --maxWorkers=8", "jest --maxWorkers 50%", "jest -w 8", "jest --runInBand", "jest -i", "jest -- src", "jest-cli", "npx playwright install",
    "playwright test --workers=8", "playwright test --workers 8", "playwright test -j 8", "playwright test -j8",
    "vitest run", "pytest -q", "cargo test", "go test ./...", "node test/shard.mjs", "npm run lint", "",
  ]) {
    const r = capCommand(cmd, "", { workers: 3, env: {} });
    assert.equal(r.cmd, cmd);
    assert.deepEqual(r.env, runnerEnv(3, {}));
  }
});

test("a package.json script gets the flag handed on, and the file isn't touched", () => {
  const d = folder({ "package.json": { scripts: {
    node: "node --test", flags: "node --test --test-reporter=spec", "test:jest": "jest --ci", e2e: "playwright test",
    files: "node --test test/a.mjs", chained: "node --test && jest", piped: "jest | tee log", sub: "jest $(ls)",
    n1: "node --test --test-concurrency=8", j1: "jest -w 8", j2: "jest --runInBand", p1: "playwright test -j 8", vitest: "vitest run", empty: "", odd: 5,
  } } });
  const file = path.join(d, "package.json"), before = fs.readFileSync(file, "utf8");
  for (const [pm, sep] of [["npm", " -- "], ["bun", " -- "], ["yarn", " "], ["pnpm", " "]]) {
    for (const [name, flag] of [["node", "--test-concurrency=3"], ["flags", "--test-concurrency=3"], ["test:jest", "--maxWorkers=3"], ["e2e", "--workers=3"]]) {
      assert.equal(capped(`${pm} run ${name}`, d), `${pm} run ${name}${sep}${flag}`);
    }
  }
  for (const name of ["files", "chained", "piped", "sub", "n1", "j1", "j2", "p1", "vitest", "empty", "odd", "missing", "constructor", "node -- --watch"]) assert.equal(capped(`npm run ${name}`, d), `npm run ${name}`);
  assert.equal(capped("npm run node"), "npm run node", "no folder");
  for (const bad of [{}, { "package.json": "not json" }, { "package.json": {} }]) assert.equal(capped("npm run node", folder(bad)), "npm run node");
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.deepEqual(fs.readdirSync(d), ["package.json"]);
});

test("Node really runs the test files one after the other, called directly and through npm", async () => {
  const MS = 400, names = ["a", "b", "c"];
  const body = (n) => `import { test } from "node:test"; import fs from "node:fs";
test("${n}", async () => { const from = Date.now(); await new Promise((r) => setTimeout(r, ${MS})); fs.writeFileSync("${n}.json", JSON.stringify([from, Date.now()])); });`;
  for (const cmd of ["node --test a.test.mjs b.test.mjs c.test.mjs", "npm run test"]) {
    const d = folder({ "package.json": { scripts: { test: "node --test" } }, ...Object.fromEntries(names.map((n) => [`${n}.test.mjs`, body(n)])) });
    const c = capCommand(cmd, d, { workers: 1 }), t = Date.now(), r = await sh(c.cmd, d, { env: c.env, timeout: 60000 });
    assert.ok(r.ok, r.out);
    assert.ok(Date.now() - t >= 3 * (MS - 20), "the three sleeps add up");
    const spans = names.map((n) => JSON.parse(fs.readFileSync(path.join(d, `${n}.json`), "utf8"))).sort((x, y) => x[0] - y[0]);
    for (let i = 1; i < spans.length; i++) assert.ok(spans[i][0] >= spans[i - 1][1], `${cmd}: two files ran at once: ${JSON.stringify(spans)}`);
  }
});
