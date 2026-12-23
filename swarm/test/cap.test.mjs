// A check's test runner gets a share of the cores through its environment or command line, and the project's files stay as they are.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { capCommand, runnerEnv, runnerWorkers, spare } from "../mnm/checks/cap.mjs";
import { sh } from "../mnm/basics/shell.mjs";
import { folder } from "./helpers.mjs";

const KEYS = [
  "VITEST_MAX_WORKERS",
  "PYTEST_XDIST_AUTO_NUM_WORKERS",
  "JEST_WORKERS",
  "PLAYWRIGHT_WORKERS",
  "MNM_TEST_JOBS",
  "CARGO_BUILD_JOBS",
  "RUST_TEST_THREADS",
  "GOMAXPROCS",
];
const capped = (cmd, dir) => capCommand(cmd, dir, { workers: 3, env: {} }).cmd;

test("the checks at work share the cores as far as memory and the user allow, and each gets at least one worker", () => {
  for (const [cores, slots, n] of [[28, 1, 21], [16, 2, 6], [12, 2, 4], [8, 1, 6], [4, 2, 1], [2, 2, 1], [1, 1, 1], [0, 0, 1], [32, 64, 1]]) assert.equal(runnerWorkers({ cores, slots, free: 64 * 1024 ** 3, env: {}, now: "here" }), n, `${cores} cores, ${slots} slots`);
  for (const [own, n] of [["6", 6], ["2.9", 2], ["0", 6], ["-3", 6], ["many", 6], ["", 6], ["Infinity", 6]]) assert.equal(runnerWorkers({ cores: 16, slots: 2, free: 64 * 1024 ** 3, env: { MNM_RUNNER_WORKERS: own }, now: "here" }), n, `MNM_RUNNER_WORKERS=${own}`);
  for (const [free, n] of [[8, 12], [3, 2], [0, 2]]) assert.equal(runnerWorkers({ cores: 28, slots: 1, free: spare() + (free - 2) * 1024 ** 3, env: {}, now: "here" }), n, `${free} GB free`);
  assert.deepEqual(["away", "here", "battery"].map((now) => runnerWorkers({ cores: 28, slots: 1, free: 64 * 1024 ** 3, env: {}, now })), [28, 21, 11]);
  assert.deepEqual([4, 8, 32, 128].map((n) => Math.round((10 * spare(n * 1024 ** 3)) / 1024 ** 3) / 10), [1, 1, 2.6, 4], "by the size of the computer");
});

test("the environment caps every runner, but keeps what the user set", () => {
  assert.deepEqual(runnerEnv(3, {}), Object.fromEntries(KEYS.map((k) => [k, "3"])));
  assert.equal(runnerEnv(0.5, {}).GOMAXPROCS, "1");
  const base = Object.freeze({ GOMAXPROCS: "9", VITEST_MAX_WORKERS: "4", JEST_WORKERS: "", OTHER: "x" }), env = runnerEnv(2, base);
  assert.deepEqual(Object.keys(env), KEYS.filter((k) => k !== "GOMAXPROCS" && k !== "VITEST_MAX_WORKERS"));
  assert.equal(env.JEST_WORKERS, "2");
  assert.deepEqual(capCommand("cargo test", "", { workers: 2.5, env: base }), { cmd: "cargo test", env, workers: 2 });
  const vBase = Object.freeze({ GOMAXPROCS: "9", VITEST_MAX_THREADS: "4", VITEST_MIN_FORKS: "2" });
  const vRes = capCommand("vitest run", "", { workers: 3, env: vBase });
  assert.equal(vRes.env.VITEST_MAX_THREADS, undefined);
  assert.equal(vRes.env.VITEST_MIN_THREADS, undefined);
  assert.equal(vRes.env.VITEST_MAX_FORKS, "3");
  assert.equal(vRes.env.VITEST_MIN_FORKS, undefined);
  const vHighMin = capCommand("vitest run", "", { workers: 2, env: { VITEST_MIN_FORKS: "4" } });
  assert.equal(vHighMin.env.VITEST_MAX_FORKS, undefined);
  assert.equal(vHighMin.env.VITEST_MAX_THREADS, "2");
  assert.equal(vHighMin.env.VITEST_MIN_THREADS, "1");
});

test("a runner that only listens to its command line gets the flag there", () => {
  for (const [cmd, want] of [
    ["node --test", "node --test --test-concurrency=3"],
    ["node --test a.test.mjs b.test.mjs", "node --test --test-concurrency=3 a.test.mjs b.test.mjs"],
    ["node --import tsx --test --test-reporter=spec test/", "node --import tsx --test --test-concurrency=3 --test-reporter=spec test/"],
    ['"C:\\Program Files\\nodejs\\node.exe" --test a.mjs', '"C:\\Program Files\\nodejs\\node.exe" --test --test-concurrency=3 a.mjs'],
    ['node --test-name-pattern "foo --test bar" --test p.test.mjs', 'node --test-name-pattern "foo --test bar" --test --test-concurrency=3 p.test.mjs'],
    ['node --test-name-pattern="foo --test bar" --test p.test.mjs', 'node --test-name-pattern="foo --test bar" --test --test-concurrency=3 p.test.mjs'],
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
    "node --test --test-concurrency=8", "node --test --test-concurrency 8 a.mjs", "node app.mjs --test", "node --no-warnings cli.mjs --test",
    "node -- --test", 'node -e "console.log(\'node --test\')"', 'node -p "1" --test', "node --test-reporter=spec a.mjs", "node-gyp --test",
    "jest --maxWorkers=8", "jest --maxWorkers 50%", "jest -w 8", "jest --runInBand", "jest -i", "jest -- src", "jest-cli", "npx playwright install",
    "playwright test --workers=8", "playwright test --workers 8", "playwright test -j 8", "playwright test -j8",
    "pytest -q", "cargo test", "go test ./...", "node test/shard.mjs", "npm run lint", "",
  ]) {
    const r = capCommand(cmd, "", { workers: 3, env: {} });
    assert.equal(r.cmd, cmd);
    assert.deepEqual(r.env, runnerEnv(3, {}));
  }
  const vr = capCommand("vitest run", "", { workers: 3, env: {} });
  assert.equal(vr.cmd, "vitest run");
  assert.deepEqual(vr.env, { ...runnerEnv(3, {}), VITEST_MAX_THREADS: "3", VITEST_MIN_THREADS: "1", VITEST_MAX_FORKS: "3", VITEST_MIN_FORKS: "1" });
});

test("Node positional, eval and quoted-flag invocations run without being corrupted", async () => {
  const d = folder({
    "cli.mjs": 'import { parseArgs } from "node:util"; const { values } = parseArgs({ options: { test: { type: "boolean" } }, strict: true }); if (!values.test) process.exit(1);',
    "p.test.mjs": 'import { test } from "node:test"; test("foo --test bar", () => {});',
  });
  for (const cmd of [
    "node --no-warnings cli.mjs --test",
    "node -e \"process.exit('run node --test here' === 'run node --test here' ? 0 : 42)\"",
  ]) {
    const c = capCommand(cmd, d, { workers: 2, env: {} });
    assert.equal(c.cmd, cmd);
    assert.equal((await sh(c.cmd, d, { env: c.env })).ok, true, cmd);
  }
  const q = capCommand('node --test-name-pattern "foo --test bar" --test p.test.mjs', d, { workers: 2, env: {} });
  assert.equal(q.cmd, 'node --test-name-pattern "foo --test bar" --test --test-concurrency=2 p.test.mjs');
  const qr = await sh(q.cmd, d, { env: q.env });
  assert.equal(qr.ok, true, qr.out);
  assert.match(qr.out, /(?:#|ℹ) pass 1\b/);
});

test("a package.json script gets the flag handed on, and the file isn't touched", () => {
  const d = folder({ "package.json": { scripts: {
    test: "node --test", node: "node --test", flags: "node --test --test-reporter=spec", "test:jest": "jest --ci", e2e: "playwright test",
    files: "node --test test/a.mjs", cli: "node --no-warnings cli.mjs --test", chained: "node --test && jest", piped: "jest | tee log", sub: "jest $(ls)",
    n1: "node --test --test-concurrency=8", j1: "jest -w 8", j2: "jest --runInBand", p1: "playwright test -j 8", vitest: "vitest run", empty: "", odd: 5,
  } } });
  const file = path.join(d, "package.json"), before = fs.readFileSync(file, "utf8");
  for (const [pm, sep] of [["npm", " -- "], ["bun", " -- "], ["yarn", " "], ["pnpm", " "]]) {
    for (const [name, flag] of [["node", "--test-concurrency=3"], ["flags", "--test-concurrency=3"], ["test:jest", "--maxWorkers=3"], ["e2e", "--workers=3"]]) {
      assert.equal(capped(`${pm} run ${name}`, d), `${pm} run ${name}${sep}${flag}`);
    }
  }
  for (const cmd of ["npm test", "npm t", "npm tst", "pnpm test", "pnpm t", "pnpm tst", "yarn test", "bun test", "npm test -- --watch"]) {
    assert.equal(capped(cmd, d), cmd);
  }
  for (const name of ["files", "cli", "chained", "piped", "sub", "n1", "j1", "j2", "p1", "vitest", "empty", "odd", "missing", "constructor", "node -- --watch"]) assert.equal(capped(`npm run ${name}`, d), `npm run ${name}`);
  assert.equal(capped("npm run node"), "npm run node", "no folder");
  for (const bad of [{}, { "package.json": "not json" }, { "package.json": {} }]) assert.equal(capped("npm run node", folder(bad)), "npm run node");
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.deepEqual(fs.readdirSync(d), ["package.json"]);
});

test("project configs with a lower worker limit or serial execution are never raised", () => {
  const pwCi = folder({
    "package.json": { scripts: { e2e: "playwright test" } },
    "playwright.config.ts": "// workers: 9\nexport default defineConfig({ workers: process.env.CI ? 1 : undefined });\n",
  });
  const rPw7 = capCommand("playwright test", pwCi, { workers: 7, env: {} });
  assert.equal(rPw7.cmd, "playwright test");
  assert.equal("PLAYWRIGHT_WORKERS" in rPw7.env, false);
  assert.equal(capCommand("npm run e2e", pwCi, { workers: 7, env: {} }).cmd, "npm run e2e");
  const rPwNoCi = capCommand("playwright test", pwCi, { workers: 7, env: { CI: "" } });
  assert.equal(rPwNoCi.cmd, "playwright test --workers=7");
  assert.equal(rPwNoCi.env.PLAYWRIGHT_WORKERS, "7");

  const pwFour = folder({ "playwright.config.ts": "export default { workers: 4 };" });
  assert.equal(capCommand("playwright test", pwFour, { workers: 7, env: {} }).cmd, "playwright test");
  assert.equal(capCommand("playwright test", pwFour, { workers: 2, env: {} }).cmd, "playwright test --workers=2");

  const jestPkg = folder({ "package.json": { scripts: { test: "jest" }, jest: { maxWorkers: 1 } } });
  const rJest = capCommand("npm run test", jestPkg, { workers: 7, env: {} });
  assert.equal(rJest.cmd, "npm run test");
  assert.equal("JEST_WORKERS" in rJest.env, false);
  assert.equal(capCommand("npm test", jestPkg, { workers: 7, env: {} }).cmd, "npm test");

  const jestPct = folder({ "jest.config.js": 'module.exports = { maxWorkers: "10%" };' });
  assert.equal(capCommand("jest", jestPct, { workers: 7, env: {}, cores: 28 }).cmd, "jest");
  const jestBigPct = folder({ "jest.config.js": 'module.exports = { maxWorkers: "50%" };' });
  assert.equal(capCommand("jest", jestBigPct, { workers: 7, env: {}, cores: 28 }).cmd, "jest --maxWorkers=7");
  const jestBand = folder({ "jest.config.mjs": "export default { runInBand: true };" });
  assert.equal(capCommand("jest", jestBand, { workers: 7, env: {} }).cmd, "jest");

  for (const cfg of [
    "export default { test: { maxWorkers: 1 } };",
    "export default { test: { fileParallelism: false } };",
    "export default { test: { fileParallelism: !process.env.CI } };",
  ]) {
    const vd = folder({ "vitest.config.ts": cfg });
    const rv = capCommand("vitest run", vd, { workers: 7, env: {} });
    assert.equal(rv.env.VITEST_MAX_WORKERS, undefined, cfg);
    assert.equal(rv.env.VITEST_MAX_THREADS, undefined, cfg);
    assert.equal(rv.env.VITEST_MIN_THREADS, undefined, cfg);
    assert.equal(rv.env.VITEST_MAX_FORKS, undefined, cfg);
    assert.equal(rv.env.VITEST_MIN_FORKS, undefined, cfg);
  }
  const vThreads = folder({ "vitest.config.ts": "export default { test: { poolOptions: { threads: { maxThreads: 1 } } } };" });
  const rvt = capCommand("vitest run", vThreads, { workers: 7, env: {} });
  assert.equal(rvt.env.VITEST_MAX_THREADS, undefined);
  assert.equal(rvt.env.VITEST_MIN_THREADS, undefined);
  assert.equal(rvt.env.VITEST_MAX_FORKS, "7");
  assert.equal(rvt.env.VITEST_MIN_FORKS, "1");
  const vHigh = folder({ "vite.config.ts": "export default { test: { maxWorkers: 16 } };" });
  const rvh = capCommand("vitest run", vHigh, { workers: 7, env: {} });
  assert.equal(rvh.env.VITEST_MAX_WORKERS, "7");
  assert.equal(rvh.env.VITEST_MAX_THREADS, "7");
  assert.equal(rvh.env.VITEST_MIN_THREADS, "1");
  assert.equal(rvh.env.VITEST_MAX_FORKS, "7");
  assert.equal(rvh.env.VITEST_MIN_FORKS, "1");
  const vMinForks = folder({
    "package.json": { scripts: { test: "vitest run" } },
    "vitest.config.ts": "export default { test: { pool: 'forks', poolOptions: { forks: { minForks: 8 } } } };",
  });
  for (const cmd of ["vitest run", "npm run test", "npm test", "pnpm test"]) {
    const r = capCommand(cmd, vMinForks, { workers: 3, env: {} });
    assert.equal(r.env.VITEST_MAX_FORKS, "3", cmd);
    assert.equal(r.env.VITEST_MIN_FORKS, "1", cmd);
    assert.equal(r.env.VITEST_MAX_THREADS, "3", cmd);
    assert.equal(r.env.VITEST_MIN_THREADS, "1", cmd);
  }
  const viteOnly = folder({ "package.json": { scripts: { test: "node --test" } }, "vite.config.ts": "export default { plugins: [] };" });
  assert.equal(capCommand("npm run test", viteOnly, { workers: 3, env: {} }).env.VITEST_MAX_THREADS, undefined);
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
