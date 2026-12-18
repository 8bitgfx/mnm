import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { folder, fresh, hold, load, node, ROOT, sleep, slotsIn } from "./help.mjs";

const base = { every: 5, limit: 2, cores: 8, cooldown: 0, headroom: true, mem: () => ({ free: 64e9, total: 64e9 }) };
const last = (home) => fs.readFileSync(path.join(home, "slots.last"), "utf8").trim();
const PID = String(process.pid), DEAD = "2147483644";

// P5: "inTurn waits (invoking wait once) when memory headroom ... blocks a 2nd concurrent job, admits it once headroom rises ...
// stores only numeric PIDs in slots/<i> ... and leaves slots/ empty ([])"
test("P5 a second job waits for memory, says so once, and goes when there is room", { timeout: 20000 }, () => fresh({}, async (home) => {
  const { inTurn } = await load("slots");
  let free = 8e9, waits = 0, asked = 0, ran = false;
  const opts = { ...base, mem: () => { asked++; return { free, total: 64e9 }; } };
  const release = await hold(inTurn, opts);
  const second = inTurn(() => { ran = true; return slotsIn(home).map((f) => fs.readFileSync(path.join(home, "slots", f), "utf8")); }, { ...opts, wait: () => waits++ });
  await sleep(200);
  assert.deepEqual([ran, waits, slotsIn(home)], [false, 1, ["0"]], "it took no place while it waited");
  assert.ok(asked > 2, "it looks again");
  free = 60e9;
  assert.deepEqual(await second, [PID, PID]);
  assert.equal(waits, 1);
  await release();
  assert.deepEqual(slotsIn(home), []);
}));

// P5: "cooldown blocks a 2nd concurrent job, admits it once ... cooldown elapses, stores the launch timestamp in path.join(home(), "slots.last")
// outside slots/". Contract: file times count only "when using real wall clock (now === Date.now)"; "0 if missing/invalid"; a launch "> currentNow + 5000" is ignored.
test("P5 a second job waits out the cooldown on the clock it was given", { timeout: 20000 }, () => fresh({}, async (home) => {
  const { inTurn } = await load("slots");
  let clock = 1_000_000, ran = false, waits = 0;
  const opts = { ...base, cooldown: 3000, now: () => clock };
  const release = await hold(inTurn, opts);
  assert.equal(last(home), "1000000");
  clock = 1_002_999;
  const second = inTurn(() => { ran = true; }, { ...opts, wait: () => waits++ });
  await sleep(100);
  assert.deepEqual([ran, waits, slotsIn(home)], [false, 1, ["0"]]);
  clock = 1_003_000;
  await second;
  assert.equal(last(home), "1003000");
  for (const odd of ["garbage", "", "9000000"]) {
    fs.writeFileSync(path.join(home, "slots.last"), odd);
    assert.equal(await inTurn(() => "ran", { ...opts, every: 60000 }), "ran", `slots.last: ${odd}`);
  }
  await release();
  assert.deepEqual(slotsIn(home), []);
}));

// P5, contract: "also take Math.max(lastLaunch, maxLiveSlotMtimeMs) so a concurrent process ... still observes the launch"
test("P5 a place taken a moment ago counts as a launch before slots.last is written", { timeout: 20000 }, () => fresh({}, async (home) => {
  const { inTurn } = await load("slots");
  const at = path.join(home, "slots", "0");
  fs.mkdirSync(path.dirname(at)); fs.writeFileSync(at, PID);
  let ran = false;
  const second = inTurn(() => { ran = true; }, { ...base, cooldown: 600000 });
  await sleep(100);
  assert.equal(ran, false);
  fs.rmSync(at); // nobody runs any more, so the next one may always go
  await second;
  assert.equal(ran, true);
}));

// P5: "reaps dead PIDs before counting active slots, and leaves slots/ empty ([]) after jobs succeed or throw". Contract: "Scan slots/ for numeric entries".
test("P5 dead owners don't count, a live one does, and a job that throws gives its place back", { timeout: 20000 }, () => fresh({}, async (home) => {
  const { inTurn } = await load("slots");
  const dir = path.join(home, "slots"), put = (f, t) => fs.writeFileSync(path.join(dir, f), t);
  fs.mkdirSync(dir);
  put("0", PID); put("1", DEAD); put("7", DEAD); // left by a run with more places
  assert.deepEqual(await inTurn(() => slotsIn(home), { ...base, every: 60000 }), ["0", "1"]);
  fs.rmSync(path.join(dir, "0"));
  for (const bad of [() => { throw new Error("boom"); }, async () => { await sleep(1); throw new Error("boom"); }]) {
    await assert.rejects(inTurn(bad, base), /^Error: boom$/);
    assert.deepEqual(slotsIn(home), []);
  }
  put("note.txt", PID);
  assert.equal(await inTurn(() => "ran", { ...base, limit: 1, every: 60000 }), "ran");
}));

// P5 between processes. Contract: "atomically create ... If EEXIST (another process claimed it first), re-loop and re-check"
test("P5 separate processes share the same two places", { timeout: 60000 }, () => fresh({ MNM_CHECKS: "2", MNM_HEADROOM: "0", MNM_SLOT_COOLDOWN: "0" }, async (home) => {
  await load("cap"); // new with this feature: the old version shared places too
  const dir = folder({ "job.mjs": `import fs from "node:fs";
    const { inTurn } = await import(${JSON.stringify(pathToFileURL(path.join(ROOT, "swarm", "mnm", "slots.mjs")).href)});
    const say = (x) => fs.appendFileSync("log.txt", x);
    for (let i = 0; i < 4; i++) await inTurn(async () => { say("+"); await new Promise((r) => setTimeout(r, 15)); say("-"); }, { every: 2 });` });
  const all = await Promise.all(Array.from({ length: 5 }, () => node(["job.mjs"], { cwd: dir })));
  assert.deepEqual(all.map((r) => [r.code, r.err]), Array(5).fill([0, ""]));
  const log = fs.readFileSync(path.join(dir, "log.txt"), "utf8");
  let now = 0, peak = 0;
  for (const c of log) peak = Math.max(peak, now += c === "+" ? 1 : -1);
  assert.equal(log.length, 40);
  assert.ok(peak <= 2, `${peak} at once`);
  assert.deepEqual(slotsIn(home), []);
}));
