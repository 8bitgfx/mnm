// P6: the settings behind the Wildcard.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { checkSettings, DEFAULTS, loadConfig } from "../../swarm/mnm/config.mjs";

test("P6 it is on by default with nobody picked, thinks at medium, and old settings files keep that", () => {
  // "defaults wildcard to true, roles.wildcard to [], and council.effort.wildcard to 'medium'"
  const of = (c) => [c.wildcard, c.roles.wildcard, c.council.effort.wildcard, c.council.effort.quick];
  assert.deepEqual(of(DEFAULTS), [true, [], "medium", "medium"]);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-p6-")), "swarm.json"), load = (o) => { fs.writeFileSync(file, JSON.stringify(o)); return loadConfig(file); };
  assert.deepEqual(of(load({ roles: { council: ["x"] }, council: { debate: false } })), [true, [], "medium", "medium"], "written before there was a Wildcard");
  assert.deepEqual(of(load({ wildcard: false, roles: { wildcard: ["gemini-4-neon"] } })).slice(0, 2), [false, ["gemini-4-neon"]]);
});

test("P6 the panel and the command line may set it, and nonsense is refused with status 400", () => {
  // "checkSettings accepts { wildcard: false }, { wildcard: true }, and { roles: { wildcard: ['gemini-4-neon'] } }"
  for (const good of [{ wildcard: false }, { wildcard: true }, { roles: { wildcard: ["gemini-4-neon"] } }, { roles: { wildcard: [] } }]) assert.doesNotThrow(() => checkSettings(good), JSON.stringify(good));
  // "and rejects invalid values with status 400"
  const lists = ["gemini-4-neon", [""], [5], [null], { 0: "x" }, true, null, Array(101).fill("x"), ["x".repeat(201)]].map((wildcard) => ({ roles: { wildcard } }));
  for (const odd of [...["false", "", 0, 1, null, [], {}].map((wildcard) => ({ wildcard })), ...lists]) {
    assert.throws(() => checkSettings(odd), (e) => e.status === 400 && /^Wrong value for (roles\.)?wildcard$/.test(e.message), JSON.stringify(odd).slice(0, 80));
  }
});
