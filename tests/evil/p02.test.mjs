// Hidden tests for P2: swarm.json with only other settings keeps all-auto effort.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { isAuto, loadConfig } from "../../swarm/mnm/config.mjs";

const ALL_AUTO = {
  council: "auto",
  manager: "auto",
  worker: { easy: "auto", medium: "auto", hard: "auto" },
};

// Contract: "P2: A swarm.json that holds only other settings, such as {\"workers\":3}, also gives an all-auto effort."
test("P2 swarm.json with only other settings gives all-auto effort", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-p2-"));
  const cases = [
    { workers: 3 },
    {},
    { mode: "build", ask: false, freeModels: false },
    { council: { debate: false }, quotaFloor: { council: 45 } },
  ];
  for (let i = 0; i < cases.length; i++) {
    const file = path.join(dir, `swarm-${i}.json`);
    fs.writeFileSync(file, JSON.stringify(cases[i]));
    const cfg = loadConfig(file);
    assert.deepEqual(cfg.effort, ALL_AUTO, `case ${i}`);
    assert.equal(isAuto(cfg), true, `case ${i} isAuto`);
  }
});

// Contract: "P2: A swarm.json that holds only other settings, such as {\"workers\":3}, also gives an all-auto effort."
test("P2 swarm.json with empty effort object {} still gives all-auto effort", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-p2b-"));
  const file = path.join(dir, "swarm.json");
  fs.writeFileSync(file, JSON.stringify({ workers: 3, effort: {} }));
  const cfg = loadConfig(file);
  assert.deepEqual(cfg.effort, ALL_AUTO);
  assert.equal(isAuto(cfg), true);
});
