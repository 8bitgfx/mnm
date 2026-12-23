import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { matches, outline, seek, squeeze } from "../mnm/kit/squeeze.mjs";

test("long output keeps the failure and the end, and says a thing once", () => {
  const out = squeeze(`${"ok 1 - fine\n".repeat(900)}not ok 901 - adds\n  expected 5, got 4\n${"Error: boom 12\n".repeat(400)}${"ok 2 - fine\n".repeat(900)}# fail 1\n`);
  assert.ok(out.length < 3800, String(out.length));
  assert.match(out, /not ok 901 - adds\n {2}expected 5, got 4/); assert.match(out, /# fail 1/);
  assert.ok(out.match(/boom/g).length < 8);
});

test("a shortened list of matches still names every file, JSON shows its make-up, and a log search finds the best lines", () => {
  const out = Array.from({ length: 900 }, (_, i) => `src/f${i % 30}.js:${i}:const old = api(${i}); // ${"x".repeat(60)}`).join("\n"), short = matches(out, 4000);
  assert.ok(short.length < 5000); assert.match(short, /900 lines in 30 files/);
  for (let i = 0; i < 30; i++) assert.match(short, new RegExp(`src/f${i}\\.js \\(30\\)`));
  assert.equal(matches("a.js:1:x"), "a.js:1:x");
  assert.match(outline(JSON.stringify({ rows: Array.from({ length: 500 }, (_, i) => ({ id: i, name: "n" })) })), /rows: list of 500: \{ id: number, name: text \}[\s\S]*First 3 of 500 rows/);
  assert.equal(outline("not json"), null);
  assert.match(seek(`${"noise\n".repeat(50)}database refused\n${"the connection\n".repeat(300)}`, ["database", "connection"], 60), /^51: database refused/);
});

test("a helper tells the run how much reading it saved, and never starts a log of its own", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-kit-")), log = path.join(home, "runs", "abc.jsonl");
  const kit = (id) => execFileSync(process.execPath, [fileURLToPath(new URL("../mnm/kit/kit.mjs", import.meta.url)), "--run", id, "run", "--", `node -e "console.log('fine '.repeat(4000))"`], { encoding: "utf8", env: { ...process.env, MNM_HOME: home } });
  try {
    fs.mkdirSync(path.dirname(log)); fs.writeFileSync(log, "");
    assert.match(kit("abc"), /exit 0/);
    const e = JSON.parse(fs.readFileSync(log, "utf8"));
    assert.equal(e.type, "saved"); assert.ok(e.from > 15000 && e.to < 2000, JSON.stringify(e));
    kit("other");
    assert.deepEqual(fs.readdirSync(path.dirname(log)), ["abc.jsonl"]);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test("a command handed over in words keeps its quotes", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-kit-")), kit = fileURLToPath(new URL("../mnm/kit/kit.mjs", import.meta.url));
  try {
    const out = execFileSync(process.execPath, [kit, "run", "--", "node", "-e", "console.log(process.argv[1] + '|' + \"b's\")", "one & two"], { encoding: "utf8", env: { ...process.env, MNM_HOME: home } });
    assert.match(out, /^one & two\|b's\n/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test("kit run waits its turn, and caps the test runner it starts", async () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-kit-"))), slots = path.join(dir, "home", "slots"), saw = path.join(dir, "saw");
  const { VITEST_MAX_WORKERS, PYTEST_XDIST_AUTO_NUM_WORKERS, ...env } = process.env;
  fs.mkdirSync(slots, { recursive: true });
  fs.writeFileSync(path.join(slots, "0"), String(process.pid)); // somebody else's check
  // What it finds while it runs: whose turn it is, and its caps.
  fs.writeFileSync(path.join(dir, "a.test.cjs"), `require("node:fs").writeFileSync("saw", JSON.stringify([require("node:fs").readFileSync("home/slots/0", "utf8"),
    process.execArgv.filter((a) => /concurrency/.test(a)), process.env.VITEST_MAX_WORKERS, process.env.PYTEST_XDIST_AUTO_NUM_WORKERS])); require("node:test")("a", () => {});`);
  try {
    const p = spawn(process.execPath, [fileURLToPath(new URL("../mnm/kit/kit.mjs", import.meta.url)), "run", "--", "node", "--test"], { // one file by name would not stand in line
      cwd: dir, env: { ...env, MNM_HOME: path.join(dir, "home"), MNM_CHECKS: "1", MNM_SLOT_WAIT: "10", MNM_RUNNER_WORKERS: "3" },
    });
    let out = "";
    for (const s of [p.stdout, p.stderr]) s.on("data", (b) => { out += b; });
    const ended = new Promise((r) => p.on("close", r));
    await new Promise((r) => setTimeout(r, 1000));
    assert.ok(!fs.existsSync(saw) && p.exitCode === null, `it didn't wait: ${out}`);
    fs.rmSync(path.join(slots, "0"));
    assert.equal(await ended, 0, out);
    assert.match(out, /\[exit 0/); assert.match(out, /1 waiting for a turn on this computer[^\n]*starts by itself/);
    assert.deepEqual(JSON.parse(fs.readFileSync(saw, "utf8")), [String(p.pid), ["--test-concurrency=3"], "3", "3"]);
    assert.deepEqual(fs.readdirSync(slots), [], "its place is given back");
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

test("kit help notes that kit run waits its turn and caps runner workers", () => {
  const out = execFileSync(process.execPath, [fileURLToPath(new URL("../mnm/kit/kit.mjs", import.meta.url))], {
    encoding: "utf8", env: { ...process.env, MNM_HOME: os.tmpdir() },
  });
  const line = out.split("\n").find((l) => l.startsWith("kit run "));
  assert.match(line ?? "", /wait.*turn/i);
  assert.match(line ?? "", /cap.*worker/i);
});

test("kit run --quick doesn't stand in line, and is stopped when it isn't quick", () => {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-kit-"))), home = path.join(dir, "home"), kit = fileURLToPath(new URL("../mnm/kit/kit.mjs", import.meta.url));
  fs.mkdirSync(path.join(home, "slots"), { recursive: true });
  fs.writeFileSync(path.join(home, "slots", "0"), String(process.pid)); // somebody else's long check
  const run = (...words) => spawnSync(process.execPath, [kit, "run", "--quick", "--", "node", "-e", ...words], { cwd: dir, encoding: "utf8", timeout: 30000, env: { ...process.env, MNM_HOME: home, MNM_CHECKS: "1", MNM_SLOT_WAIT: "10", MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0", MNM_QUICK_MS: "3000" } });
  try {
    assert.match(run("console.log(6*7)").stdout, /42[\s\S]*\[exit 0/);
    const long = run("setTimeout(()=>{},20000)");
    assert.equal(long.status, 1); assert.match(long.stdout, /Too long for --quick/);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
