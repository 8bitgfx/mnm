// Hidden tests for P3: saved full effort is loaded unchanged without rewriting swarm.json.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { isAuto, LEVELS, loadConfig } from "../../swarm/mnm/config.mjs";

// Contract: "P3: A swarm.json with a full saved effort, such as LEVELS.max, is loaded unchanged, and loading writes nothing to the file."
test("P3 saved LEVELS.max is loaded unchanged and file bytes are untouched", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-p3-"));
  const file = path.join(dir, "swarm.json");
  const raw = `{\n  "workers": 2,\n  "effort": ${JSON.stringify(LEVELS.max, null, 2)}\n}\n`;
  fs.writeFileSync(file, raw, "utf8");
  const mtimeBefore = fs.statSync(file).mtimeMs;

  const cfg = loadConfig(file);
  assert.deepEqual(cfg.effort, LEVELS.max);
  assert.equal(isAuto(cfg), false);
  assert.equal(fs.readFileSync(file, "utf8"), raw);
  assert.equal(fs.statSync(file).mtimeMs, mtimeBefore);
});

// Contract: "Somebody who saved a level keeps it, max included. ... No file of the user's is rewritten."
test("P3 every saved level and custom full effort is loaded unchanged without modifying the file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-p3b-"));
  const efforts = [
    LEVELS.low,
    LEVELS.medium,
    LEVELS.high,
    LEVELS.max,
    { council: "low", manager: "high", worker: { easy: "medium", medium: "high", hard: "max" } },
  ];
  for (let i = 0; i < efforts.length; i++) {
    const file = path.join(dir, `swarm-${i}.json`);
    const raw = JSON.stringify({ effort: efforts[i] }, null, 4);
    fs.writeFileSync(file, raw, "utf8");
    const cfg = loadConfig(file);
    assert.deepEqual(cfg.effort, efforts[i]);
    assert.equal(fs.readFileSync(file, "utf8"), raw);
  }
});
