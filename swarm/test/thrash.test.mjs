import assert from "node:assert/strict";
import { test } from "node:test";
import { detectLoop, failCountOf, snapshot } from "../mnm/run/thrash.mjs";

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

test("more failures than before are no loop when they only came into sight", () => {
  const gate = (...raw) => snapshot({ ok: false, same: JSON.stringify(raw), raw }), bad = (name, n, o) => ({ name, ok: false, failing: Array.from({ length: n }, (_, i) => `${name} ${i}`), ...o });
  assert.equal(detectLoop([gate(bad("build", 1)), gate(bad("test", 3)), gate(bad("test", 3), bad("harsh tests", 5))]).stop, false, "the build works again, then the tests do");
  assert.equal(detectLoop([gate(bad("test", 1, { cut: true })), gate(bad("test", 3)), gate(bad("test", 5))]).stop, false, "the first run crashed, so it couldn't count them");
  assert.equal(detectLoop([gate({ name: "lint", ok: false, failing: null }), gate(bad("lint", 2)), gate(bad("lint", 3))]).stop, false, "nothing was named the first time");
  assert.equal(detectLoop([gate(bad("test", 1)), gate(bad("test", 3)), gate(bad("test", 5))]).kind, "worsening", "the same tests, and more of them each time");
});
