// Only a few heavy checks run at once on one computer, whichever jobs they come from, with CPU and memory left for the user,
// and a dead owner's place frees up.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

process.env.MNM_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-slots-"));
process.env.MNM_CHECKS = "2";
delete process.env.MNM_HEADROOM; // shard.mjs may switch these off for the other tests; here the real defaults count
delete process.env.MNM_SLOT_COOLDOWN;
const { budget, canAdmit, cooldownMs, headroomOn, inTurn, most, PATIENCE_MS, traffic, trafficLine, waitLine } = await import("../mnm/computer/slots.mjs");

const GB = 1024 ** 3, dir = path.join(process.env.MNM_HOME, "slots"), lastFile = path.join(process.env.MNM_HOME, "slots.last");
const plenty = { mem: () => ({ free: 60 * GB, total: 64 * GB }), cores: 16, every: 5 };
const idle = () => assert.deepEqual(fs.readdirSync(dir), [], "every place is given back");

/** A check that holds its place until `end()`. `in` resolves once it has started. */
function held(opts) {
  const start = Promise.withResolvers(), stop = Promise.withResolvers();
  const done = inTurn(async () => { start.resolve(); await stop.promise; }, { ...plenty, ...opts });
  return { in: start.promise, end: () => { stop.resolve(); return done; } };
}

test("no more checks run at once than the limit, and every one runs", async () => {
  assert.equal(most(), 2);
  delete process.env.MNM_CHECKS;
  try { assert.deepEqual([[2, 4], [8, 16], [28, 32], [64, 16], [128, 512]].map(([c, m]) => most(c, m * GB)), [2, 2, 3, 2, 3]); } finally { process.env.MNM_CHECKS = "2"; }
  let now = 0, peak = 0, waited = 0;
  const job = () => inTurn(async () => { now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 40)); now--; return "done"; }, { ...plenty, cooldown: 0, wait: () => waited++ });
  assert.deepEqual(await Promise.all(Array.from({ length: 6 }, job)), Array(6).fill("done"));
  assert.equal(peak, 2);
  assert.equal(waited, 4, "each one that waits says so once");
  idle();
});

test("a place left by a process that died is taken over, and reserves nothing", async () => {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "0"), "999999"); fs.writeFileSync(path.join(dir, "1"), "999998");
  // Hardly any memory and a long cooldown: only a check that counts as the first gets in.
  fs.writeFileSync(lastFile, String(Date.now()));
  const wait = () => assert.fail("it waited for the dead");
  assert.equal(await inTurn(async () => "ran", { every: 5, mem: () => ({ free: GB, total: 32 * GB }), cooldown: 60000, wait }), "ran");
  idle();
});

test("one check may always run, however little is free", async () => {
  const poor = { freeMem: 0.05 * 32 * GB, totalMem: 32 * GB, cores: 1, cooldown: 60000, sinceLaunch: 0 };
  assert.deepEqual(canAdmit({ ...poor, active: 0 }), { ok: true, reason: "first" });
  assert.equal(canAdmit({ ...poor, active: 1 }).ok, false);
  fs.writeFileSync(lastFile, String(Date.now()));
  assert.equal(await inTurn(async () => "ran", { cooldown: 60000, mem: () => ({ free: poor.freeMem, total: poor.totalMem }), cores: 1, wait: () => assert.fail("it waited") }), "ran");
});

test("a second check waits until there is memory for it, with a tenth left free", async () => {
  const at = (free) => canAdmit({ active: 1, limit: 4, freeMem: free * GB, totalMem: 32 * GB, cores: 16, sinceLaunch: Infinity }).reason;
  assert.equal(at(9.5), "memory"); // 2 x 3.2 reserved + 3.2 free
  assert.equal(at(9.7), "ok");
  assert.deepEqual([budget({ totalMem: 32 * GB, cores: 16 }).minFree, budget({ totalMem: 128 * GB, cores: 16 }).mem], [Math.round(3.2 * GB), 4 * GB]);

  let free = 9, waited;
  const mem = () => ({ free: free * GB, total: 32 * GB }), first = held({ cooldown: 0, mem }), told = new Promise((r) => { waited = r; });
  await first.in;
  let ran = false;
  const second = inTurn(async () => { ran = true; }, { ...plenty, cooldown: 0, mem, wait: waited });
  await told;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ran, false);
  free = 20;
  await second; // while the first still runs
  await first.end();
  idle();
});

test("checks reserve CPU: three on 8 cores whatever the limit, one on 2 cores", () => {
  const at = (active, cores, more) => canAdmit({ active, limit: 4, freeMem: 60 * GB, totalMem: 64 * GB, cores, sinceLaunch: Infinity, ...more }).reason;
  assert.deepEqual([at(2, 8), at(3, 8), at(1, 2), at(0, 2)], ["ok", "cpu", "cpu", "first"]);
  assert.equal(at(3, 8, { headroom: false }), "ok");
  assert.equal(at(4, 8, { headroom: false }), "slots");
});

test("the next check starts only some time after the last, and a wrong clock doesn't block it", async () => {
  let clock = 1_000_000, waited;
  const opts = { now: () => clock, cooldown: 3000 }, first = held(opts), told = new Promise((r) => { waited = r; });
  await first.in;
  assert.equal(fs.readFileSync(lastFile, "utf8"), "1000000");
  let ran = false;
  const second = inTurn(async () => { ran = true; }, { ...plenty, ...opts, wait: waited });
  await told;
  clock += 2999;
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(ran, false);
  clock += 1;
  await second;
  assert.equal(fs.readFileSync(lastFile, "utf8"), "1003000");
  for (const wrong of ["9999999999999", "-5", "?"]) {
    fs.writeFileSync(lastFile, wrong);
    await inTurn(async () => {}, { ...plenty, ...opts, wait: () => assert.fail(`it waited because of ${wrong}`) });
  }
  await first.end();
  idle();
});

test("a check in another process counts, for the number and the cooldown", async () => {
  const code = `const { inTurn } = await import(${JSON.stringify(pathToFileURL(path.resolve(import.meta.dirname, "../mnm/computer/slots.mjs")).href)});
    await inTurn(() => new Promise((ok) => { console.log("in"); process.stdin.once("data", ok); })); process.exit();`;
  const other = spawn(process.execPath, ["--input-type=module", "-e", code], { stdio: ["pipe", "pipe", "inherit"] }), closed = new Promise((r) => other.on("close", r));
  try {
    await new Promise((ok, no) => { other.stdout.once("data", ok); other.once("close", () => no(new Error("the other process ended early"))); });
    assert.deepEqual(fs.readdirSync(dir), ["0"]);
    assert.equal(fs.readFileSync(path.join(dir, "0"), "utf8"), String(other.pid), "only the pid, as older versions read it");
    const start = Number(fs.readFileSync(lastFile, "utf8"));
    assert.ok(Math.abs(Date.now() - start) < 60000);
    const next = (now, wait) => inTurn(async () => "ran", { ...plenty, now, cooldown: 60000, wait });
    let clock = start + 59999, waited = 0;
    assert.equal(await next(() => clock, () => { waited++; clock = start + 60000; }), "ran");
    assert.equal(waited, 1);
    // The other took its place but didn't get to write slots.last: the file's own time tells.
    fs.rmSync(lastFile);
    let told = false;
    const third = next(undefined, () => { told = true; other.stdin.write("end\n"); });
    assert.equal(await third, "ran");
    assert.ok(told);
  } finally { other.kill(); await closed; }
  idle();
});

test("the switches: no cooldown is 0, not the default, and nonsense is the default", () => {
  try {
    assert.deepEqual([cooldownMs(), headroomOn()], [3000, true]);
    for (const [raw, ms] of [["0", 0], ["250.7", 250], ["", 3000], [" ", 3000], ["-1", 3000], ["soon", 3000]]) {
      process.env.MNM_SLOT_COOLDOWN = raw;
      assert.equal(cooldownMs(), ms, `"${raw}"`);
    }
    process.env.MNM_SLOT_COOLDOWN = "0";
    assert.equal(canAdmit({ active: 1, limit: 2, freeMem: 60 * GB, totalMem: 64 * GB, cores: 16, sinceLaunch: 0 }).ok, true);
    process.env.MNM_HEADROOM = "0";
    assert.equal(headroomOn(), false);
    process.env.MNM_CHECKS = "2.9";
    assert.equal(most(), 2);
  } finally {
    delete process.env.MNM_SLOT_COOLDOWN;
    delete process.env.MNM_HEADROOM;
    process.env.MNM_CHECKS = "2";
  }
});

test("whoever waits longest goes next, one test file doesn't stand in line, and a dead one holds nobody up", async () => {
  const line = path.join(process.env.MNM_HOME, "slots.queue"), opts = { limit: 1, cooldown: 0 }, order = [];
  fs.mkdirSync(line, { recursive: true });
  fs.writeFileSync(path.join(line, "000000000000001-999999-000000"), "");
  const first = held(opts);
  await first.in;
  // The earlier it came, the less often it looks: by luck the last one would get in first.
  const rest = [60, 20, 1].map((every, n) => inTurn(async () => { order.push(n); }, { ...plenty, ...opts, every }));
  assert.equal(await inTurn(async () => "ran", { ...plenty, ...opts, light: true, wait: () => assert.fail("it waited") }), "ran");
  await first.end();
  await Promise.all(rest);
  assert.deepEqual([order, fs.readdirSync(line)], [[0, 1, 2], []]);
  idle();
});

test("memory that is taken all day holds nobody up for ever, and small things not at all", async () => {
  const at = (free, more) => canAdmit({ active: 1, limit: 2, freeMem: free * GB, totalMem: 34 * GB, cores: 28, sinceLaunch: Infinity, ...more }).ok;
  assert.deepEqual([at(3.8), at(3.8, { waited: PATIENCE_MS - 1 }), at(3.8, { waited: PATIENCE_MS }), at(3.8, { light: true })], [false, false, true, true]);
  assert.deepEqual([at(2, { waited: 10 * PATIENCE_MS }), at(2, { light: true })], [false, false], "never into the last of it");
  assert.equal(at(60, { active: 2, waited: 10 * PATIENCE_MS }), false, "and never more at once than the limit");

  let clock = 1_000_000, told;
  const opts = { ...plenty, cooldown: 0, now: () => clock, mem: () => ({ free: 3.8 * GB, total: 34 * GB }) }, waits = new Promise((r) => { told = r; }), first = held(opts);
  await first.in;
  const second = inTurn(async () => "ran", { ...opts, wait: told });
  assert.equal(await waits, 1, "its place in the line"); assert.match(waitLine(1), /1 running .*This one is number 1 in line\. It starts by itself\.$/); assert.equal(waitLine(0, ""), "");
  assert.match(trafficLine(), /^1 waiting for a turn on this computer, the first for 0 min; 1 running/);
  assert.deepEqual(traffic(Date.now() + 5 * 60000 + 100), { running: [5], waiting: 1, longest: 5 }); // a file can carry a time a moment ahead of the clock
  clock += PATIENCE_MS;
  assert.equal(await second, "ran"); // while the first still runs
  await first.end();
  assert.equal(trafficLine(), "");
  idle();
});
