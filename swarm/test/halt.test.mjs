// A run that the user stops ends its own commands too, so that it can say at once that it is over.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { runChecks } from "../mnm/checks/gates.mjs";
import { ended, missingEnd, SETTLE } from "../mnm/computer/halt.mjs";
import * as F from "../mnm/contact/follow.mjs";
import { look as watchLook } from "../mnm/contact/watch.mjs";
import { jsonLines, readText } from "../mnm/basics/files.mjs";
import { note, once, runFile } from "../mnm/run/runs.mjs";
import { sh } from "../mnm/basics/shell.mjs";
import { inTurn } from "../mnm/computer/slots.mjs";
import { folder, repo } from "./helpers.mjs";

const sql = await import("node:sqlite").catch(() => null), skip = sql ? false : "this Node has no SQLite";
const home = folder({ "userdata/x": "" });
process.env.T3CODE_HOME = home; process.env.MNM_HOME = folder({});
Object.assign(process.env, { MNM_SLOT_COOLDOWN: "0", MNM_HEADROOM: "0", MNM_SLOT_WAIT: "50" });

const t3 = (text, ...args) => { const db = new sql.DatabaseSync(path.join(home, "userdata/statev2.sqlite")); try { return db.prepare(text).run(...args); } finally { db.close(); } };
const start = (run) => t3("INSERT INTO workflow_runs VALUES (?, 'running', NULL)", run);
const stop = (run) => t3("UPDATE workflow_runs SET status = 'cancelled', ended_at = '2026-01-01' WHERE run_id = ?", run);
if (sql) t3("CREATE TABLE workflow_runs (run_id, status, ended_at)");

/** A command whose own child writes its pid and then stays for a minute, as a test runner's workers do. */
const SLOW = {
  "slow.mjs": `import { spawn } from "node:child_process"; spawn(process.execPath, ["child.mjs"], { stdio: "inherit" });`,
  "child.mjs": `import fs from "node:fs"; fs.writeFileSync("pid.tmp", String(process.pid)); fs.renameSync("pid.tmp", "pid"); setTimeout(() => {}, 60000);`,
};
const until = async (f, what) => { for (const end = Date.now() + 20000; ;) { const v = f(); if (v) return v; if (Date.now() > end) throw new Error(`Never came: ${what}`); await new Promise((r) => setTimeout(r, 50)); } };
const pidIn = (dir) => until(() => fs.existsSync(path.join(dir, "pid")) && Number(fs.readFileSync(path.join(dir, "pid"), "utf8")), "the command's child");
const gone = (pid) => until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, "the end of the command's child");
const soon = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("It still goes on")), 15000).unref())]);

test("a stopped run ends its running command with all its children, and starts no other", { skip }, async () => {
  const dir = folder(SLOW);
  start("a");
  const step = once("a", "checks", () => sh("node slow.mjs", dir)), pid = await pidIn(dir);
  stop("a");
  await assert.rejects(soon(step), /run was stopped/);
  await gone(pid);
  await assert.rejects(once("a", "next", () => sh("node -e 0", dir)), /run was stopped/);
});

test("a stopped run leaves the queue for checks, and other runs go on", { skip }, async () => {
  const dir = folder({});
  start("b"); start("c");
  let free;
  const holds = inTurn(() => new Promise((ok) => { free = ok; }), { limit: 1 });
  const waits = once("b", "checks", () => inTurn(() => "never", { limit: 1 }));
  stop("b");
  await assert.rejects(soon(waits), /run was stopped/);
  free(); await holds;
  assert.equal((await once("c", "checks", () => inTurn(() => sh("node -e 0", dir), { limit: 1 }))).ok, true);
});

test("a check that was cut off by the stop doesn't count as failed, and gives its place back", { skip }, async () => {
  const dir = repo({ ...SLOW, ".gitignore": "pid*\n", "package.json": { scripts: { test: "node slow.mjs" } } });
  start("d");
  const step = once("d", "checks", () => runChecks(dir)), pid = await pidIn(dir);
  stop("d");
  await assert.rejects(soon(step), /run was stopped/);
  await gone(pid);
  assert.deepEqual(fs.readdirSync(path.join(process.env.MNM_HOME, "slots")), []);
  const passes = path.join(process.env.MNM_HOME, "passes");
  assert.deepEqual(fs.existsSync(passes) ? fs.readdirSync(passes) : [], []);
});

test("without T3 Code's data, and outside a run, commands work as before", async () => {
  const before = process.env.T3CODE_HOME, dir = folder({});
  process.env.T3CODE_HOME = folder({});
  try { assert.equal((await once("e", "x", () => sh("node -e 0", dir))).ok, true); } finally { process.env.T3CODE_HOME = before; }
  assert.equal((await sh("node -e 0", dir)).ok, true);
});

test("a run that T3 Code already ended without an end event in its log is reconciled after the settle window", { skip }, async () => {
  const recent = new Date(Date.now() - 1000).toISOString(), old = new Date(Date.now() - SETTLE - 5000).toISOString();
  t3("INSERT INTO workflow_runs VALUES (?, 'cancelled', ?)", "t3-recent", recent);
  t3("INSERT INTO workflow_runs VALUES (?, 'cancelled', ?)", "t3-stale", old);
  note("recent", { type: "start", goal: "Recent cancel", runId: "t3-recent" });
  note("stale", { type: "start", goal: "Stale cancel", runId: "t3-stale" });

  assert.equal(ended("t3-stale").status, "cancelled");
  assert.equal(missingEnd(jsonLines(readText(runFile("recent")))), null, "gives onEnd time to write the real end event");
  assert.equal(F.look("recent").end, undefined);

  const stale = F.look("stale");
  assert.equal(stale.end.outcome, "cancelled");
  assert.equal(stale.end.ok, false);
  assert.match(F.overview(), /stale\s+ended, not everything held/);
  assert.match(F.status("stale"), /MNM NOT FINISHED stale/);

  await watchLook(async () => "[]");
  assert.ok(!jsonLines(readText(runFile("recent"))).some((e) => e.type === "end"), "recent run stays untouched");
  assert.equal(jsonLines(readText(runFile("stale"))).findLast((e) => e.type === "end")?.outcome, "cancelled");
});
