import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLoop, failCountOf } from "../mnm/thrash.mjs";

test("detectLoop catches repeated failures, A -> B -> A oscillation, and worsening streaks", () => {
  assert.equal(detectLoop([{ same: "a", failCount: 1 }]).stop, false);
  assert.equal(detectLoop([{ same: "a", failCount: 2 }, { same: "b", failCount: 1 }]).stop, false);

  const repeat = detectLoop([
    { same: "a", failCount: 1 },
    { same: "a", failCount: 1 },
    { same: "a", failCount: 1 },
  ]);
  assert.equal(repeat.stop, true);
  assert.equal(repeat.kind, "repeat");

  const osc = detectLoop([
    { same: "a", failCount: 1 },
    { same: "b", failCount: 1 },
    { same: "a", failCount: 1 },
  ]);
  assert.equal(osc.stop, true);
  assert.equal(osc.kind, "oscillation");

  const worse = detectLoop([
    { same: "a", failCount: 1 },
    { same: "b", failCount: 2 },
    { same: "c", failCount: 4 },
  ]);
  assert.equal(worse.stop, true);
  assert.equal(worse.kind, "worsening");
});

test("failCountOf sums failing tests per failed non-known check", () => {
  assert.equal(failCountOf({ ok: true, raw: [] }), 0);
  assert.equal(failCountOf({
    ok: false,
    raw: [
      { ok: true, name: "lint" },
      { ok: false, known: true, name: "old", failing: ["x", "y"] },
      { ok: false, name: "test", failing: ["a", "b", "c"] },
    ],
  }), 3);
});
