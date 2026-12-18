// P9: who is expected in a run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULTS, merge } from "../../swarm/mnm/config.mjs";
import { expected, notComing } from "../../swarm/mnm/team.mjs";
import { without } from "./help.mjs";

test("P9 the default teams have the Wildcard right after the Lead, and a straight build has none", () => {
  const as = (o) => expected(merge(DEFAULTS, o));
  // "includes 'Wildcard' by default in both plan and build modes", "right after "Lead""
  assert.deepEqual(as({ mode: "plan" }), ["Questioner", "Dispatcher", "Lead", "Wildcard", "Scout", "Librarian", "Referee"]);
  assert.deepEqual(as({ mode: "build" }), ["Questioner", "Dispatcher", "Lead", "Wildcard", "Scout", "Librarian", "Harsh test writer", "Reviewer", "Referee"]);
  // "omits 'Wildcard' in straight builds (mode: 'build', straight: true)"
  assert.deepEqual(as({ mode: "build", straight: true }), ["Lead", "Harsh test writer", "Reviewer"]);
});

test("P9 with every mix of settings: there unless switched off, and nobody else moves", () => {
  const flags = ["straight", "harshTests", "review", "ask", "debate"];
  for (const mode of ["plan", "build"]) for (const size of ["auto", "small", "normal", "large"]) for (let bits = 0; bits < 1 << flags.length; bits++) {
    const f = Object.fromEntries(flags.map((k, i) => [k, !!(bits & (1 << i))])), { debate, ...rest } = f;
    const config = merge(DEFAULTS, { mode, size, ...rest, council: { debate } }), about = JSON.stringify({ mode, size, ...f });
    const on = expected({ ...config, wildcard: true }), off = expected({ ...config, wildcard: false }), here = mode === "plan" || !f.straight;
    assert.equal(on.filter((w) => w === "Wildcard").length, here ? 1 : 0, about);
    if (here) assert.equal(on[on.indexOf("Lead") + 1], "Wildcard", about);
    // "omits 'Wildcard' when wildcard is false"
    assert.ok(!off.includes("Wildcard"), about);
    assert.deepEqual(without(on, ["Wildcard"]), off, about);
    // "notComing() never drops 'Wildcard'"
    for (const search of [true, false]) assert.ok(!notComing(config, { size, search }).includes("Wildcard"), about);
  }
});
