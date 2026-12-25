// What MnM left in the temp folder goes after a week: only its own, never what a link leads to, and once a day.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { ours, tidy, tidyDaily } from "../mnm/basics/tidy.mjs";
import { folder, withHome } from "./helpers.mjs";

const DAY = 86400000, late = () => Date.now() + 8 * DAY;
const names = (dir) => fs.readdirSync(dir).sort();

test("only names MnM gives are its own", () => {
  for (const n of ["mnm-t-001dZn", "mnm-e2e-01OeHB", "mnm-try-aB3dEf", "mnm-evil-p1b-3fGIJP", "mnm_test_home_0_1w6igfxx", "mnm_research_home_1x2_e1vl", "mnm-ledger-0007d11abed040ba.lock"]) assert.ok(ours(n), n);
  for (const n of ["mnm-tests", "mnm-test-libraries", "mnm-packs", "mnm-kit-simple", "mnm-panel-verify", "mnm-my-Work12", "claude-t-001dZn", "xmnm-t-001dZn", "mnm-t-001dZn.zip", "npm-abc123", "mnm-t-..", "mnm.log"]) assert.ok(!ours(n), n);
});

test("every temp folder made in this repo is on the list", () => {
  const root = path.resolve(import.meta.dirname, "../.."), made = new Set();
  for (const top of ["bin", "swarm/mnm", "swarm/app", "swarm/test"]) for (const f of fs.readdirSync(path.join(root, top), { recursive: true })) {
    if (/\.mjs$/.test(f) && !f.includes("node_modules")) for (const m of fs.readFileSync(path.join(root, top, f), "utf8").matchAll(/(?:mkdtempSync\(path\.join\([\w.]+\(\), |tempDir\(|scratch\()"(mnm-[\w-]*-)"/g)) made.add(m[1]);
  }
  assert.ok(made.size > 30, `found only ${made.size}`);
  assert.deepEqual([...made].filter((n) => !ours(`${n}aB3dEf`)), []);
});

test("old ones go; new ones, other people's and what a link leads to stay", async () => {
  const dir = folder({ "mnm-t-aaaaA1/deep/x.txt": "x", "mnm-t-bbbbB2/x.txt": "x", "other-t-aaaaA1/x.txt": "x", "mnm-packs/x.txt": "x", "mnm-ledger-0007d11abed040ba.lock": "", "real/keep.txt": "x" });
  fs.symlinkSync(path.join(dir, "real"), path.join(dir, "mnm-t-aaaaA1", "link"), "junction"); // as the copies of a project have for its packages
  fs.symlinkSync(path.join(dir, "real"), path.join(dir, "mnm-t-linkL1"), "junction");
  const kept = new Date(late());
  fs.utimesSync(path.join(dir, "mnm-t-bbbbB2/x.txt"), kept, kept); // used lately, deep inside
  assert.deepEqual(await tidy({ dir }), [], "nothing is a week old yet");
  assert.equal((await tidy({ dir, now: late(), dry: true })).length, 2);
  assert.ok(fs.existsSync(path.join(dir, "mnm-t-aaaaA1")), "a dry run only looks");
  assert.deepEqual((await tidy({ dir, now: late() })).sort(), ["mnm-ledger-0007d11abed040ba.lock", "mnm-t-aaaaA1"]);
  assert.deepEqual(names(dir), ["mnm-packs", "mnm-t-bbbbB2", "mnm-t-linkL1", "other-t-aaaaA1", "real"]);
  assert.deepEqual(names(path.join(dir, "real")), ["keep.txt"]);
});

test("emptied folders count from when they were made, and read-only files go too", async () => {
  const dir = folder({ "mnm-t-aaaaA1/x.txt": "x" }), empty = path.join(dir, "mnm-agent-cccC33"), soon = new Date(late());
  fs.mkdirSync(path.join(empty, "src"), { recursive: true });
  fs.utimesSync(empty, soon, soon);
  fs.chmodSync(path.join(dir, "mnm-t-aaaaA1/x.txt"), 0o444);
  assert.equal((await tidy({ dir, now: late() })).length, 2);
  assert.deepEqual(names(dir), []);
});

test("one that is in use stays, and the rest still goes", { skip: process.platform !== "win32" && "only Windows keeps a folder that is in use" }, async () => {
  const dir = folder({ "mnm-t-aaaaA1/x.txt": "x", "mnm-t-bbbbB2/x.txt": "x" }), p = spawn(process.execPath, ["-e", "console.log(1);setInterval(()=>{},1000)"], { cwd: path.join(dir, "mnm-t-aaaaA1"), stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  try {
    await new Promise((ok) => p.stdout.once("data", ok));
    assert.deepEqual(await tidy({ dir, now: late() }), ["mnm-t-bbbbB2"]);
  } finally { await new Promise((ok) => { p.once("close", ok); p.kill(); }); }
});

test("what agents of Claude Code left goes only when the user wants it, one chat at a time", async () => {
  const chat = (n) => `claude/819b1958098bbd05/960ab9df-89ae-4872-b00a-286a4a96e5c${n}`, many = Object.fromEntries(Array.from({ length: 400 }, (_, i) => [`${chat(2)}/scratchpad/f${i}.txt`, "x"]));
  const dir = folder({ [`${chat(1)}/scratchpad/x.txt`]: "x", ...many, [`${chat(2)}/tasks/deep/last.txt`]: "x", "claude/819b1958098bbd05/notes/x.txt": "x", "claude/settings.json": "{}" }), used = new Date(late());
  fs.utimesSync(path.join(dir, chat(2), "tasks/deep/last.txt"), used, used); // the only one used lately, behind hundreds of others
  assert.deepEqual(await tidy({ dir, now: late() }), []);
  assert.deepEqual(await tidy({ dir, now: late(), agents: true }), [path.normalize(chat(1))]);
  assert.deepEqual(names(path.join(dir, "claude/819b1958098bbd05")), [path.basename(chat(2)), "notes"]);
});

test("once a day, and one at a time", () => withHome({}, async () => {
  const dir = folder({ "mnm-t-aaaaA1/x.txt": "x" }), home = process.env.MNM_HOME, lock = path.join(home, "tidying");
  fs.writeFileSync(lock, "");
  assert.equal(await tidyDaily({ dir, now: late() }), null, "another one is at it");
  const before = new Date(Date.now() - DAY);
  fs.utimesSync(lock, before, before); // that one was stopped
  assert.deepEqual(await tidyDaily({ dir, now: late() }), ["mnm-t-aaaaA1"]);
  assert.ok(!fs.existsSync(lock));
  assert.equal(await tidyDaily({ dir, now: late() }), null);
  fs.utimesSync(path.join(home, "tidied"), before, before);
  assert.deepEqual(await tidyDaily({ dir, now: late() }), []);
}));
