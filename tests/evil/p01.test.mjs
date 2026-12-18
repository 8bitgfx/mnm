// P1: DEFAULTS.showAndTell is true; checkSettings accepts showAndTell true and false and refuses a string.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSettings, DEFAULTS, loadConfig } from "../../swarm/mnm/config.mjs";
import { withHome } from "../../swarm/test/helpers.mjs";

// Contract: "DEFAULTS.showAndTell = true; ALLOWED.showAndTell = bool."
// P1: "DEFAULTS.showAndTell is true; checkSettings accepts showAndTell true and false and refuses a string."
test("P1 DEFAULTS.showAndTell is true and loadConfig inherits it", async () => {
  assert.equal(DEFAULTS.showAndTell, true);
  await withHome({}, () => {
    assert.equal(loadConfig().showAndTell, true);
  });
});

// P1: "checkSettings accepts showAndTell true and false and refuses a string."
test("P1 checkSettings accepts booleans and refuses strings and other non-booleans", () => {
  assert.doesNotThrow(() => checkSettings({ showAndTell: true }));
  assert.doesNotThrow(() => checkSettings({ showAndTell: false }));
  for (const bad of ["true", "false", "", 1, 0, null, [], {}]) {
    assert.throws(
      () => checkSettings({ showAndTell: bad }),
      (e) => e.status === 400,
      `expected 400 for showAndTell=${JSON.stringify(bad)}`,
    );
  }
});

// Contract: "DEFAULTS.showAndTell = true; ALLOWED.showAndTell = bool."
test("P1 swarm.json with showAndTell false overrides the default", async () => {
  await withHome({ "swarm.json": { showAndTell: false } }, () => {
    assert.equal(loadConfig().showAndTell, false);
  });
});
