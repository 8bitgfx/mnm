import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { matches, outline, seek, squeeze } from "../mnm/squeeze.mjs";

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
  const kit = (id) => execFileSync(process.execPath, [fileURLToPath(new URL("../mnm/kit.mjs", import.meta.url)), "--run", id, "run", "--", `node -e "console.log('fine '.repeat(4000))"`], { encoding: "utf8", env: { ...process.env, MNM_HOME: home } });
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
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-kit-")), kit = fileURLToPath(new URL("../mnm/kit.mjs", import.meta.url));
  try {
    const out = execFileSync(process.execPath, [kit, "run", "--", "node", "-e", "console.log(process.argv[1] + '|' + \"b's\")", "one & two"], { encoding: "utf8", env: { ...process.env, MNM_HOME: home } });
    assert.match(out, /^one & two\|b's\n/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
