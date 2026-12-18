// Hidden tests for P1: fresh install defaults to all-auto effort, never max.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { DEFAULTS, isAuto, loadConfig } from "../../swarm/mnm/config.mjs";

const ALL_AUTO = {
  council: "auto",
  manager: "auto",
  worker: { easy: "auto", medium: "auto", hard: "auto" },
};

// Contract: "P1: With no swarm.json, loadConfig().effort is auto for council, manager and all three worker values; no value is \"max\"."
test("P1 loadConfig() with no swarm.json returns all-auto effort and no max", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-p1-"));
  const missing = path.join(dir, "swarm.json");
  const cfg = loadConfig(missing);

  assert.deepEqual(DEFAULTS.effort, ALL_AUTO);
  assert.deepEqual(cfg.effort, ALL_AUTO);
  assert.equal(isAuto(cfg), true);

  const leafValues = [
    cfg.effort.council,
    cfg.effort.manager,
    cfg.effort.worker.easy,
    cfg.effort.worker.medium,
    cfg.effort.worker.hard,
  ];
  assert.ok(leafValues.every((v) => v === "auto" && v !== "max"));
});

// Contract: "No file of the user's is rewritten." / "With no swarm.json, loadConfig().effort is auto..."
test("P1 loadConfig() with no swarm.json does not create swarm.json on disk", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-p1b-"));
  const missing = path.join(dir, "swarm.json");
  loadConfig(missing);
  assert.equal(fs.existsSync(missing), false);
});
