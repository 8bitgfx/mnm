// Whose tokens they were: every AI of a run has its name and model in the cost list.
import assert from "node:assert/strict";
import { test } from "node:test";
import { byModel, owners } from "../mnm/reports/spend.mjs";

test("the Librarian's tokens are the Librarian's, not those of an AI without a name or a price", () => {
  const who = owners([
    { type: "cards", who: "Librarian", model: "opencode:deepseek-flash-free", thread: "t1", files: 3 },
    { type: "job", label: "Add it", model: "claude:claude-opus-5-5", step: "1-core add 0" },
  ], new Map([["1-core add 0", "t2"]]));
  assert.deepEqual(who.get("t1"), { who: "Librarian", model: "opencode:deepseek-flash-free" });
  assert.equal(who.get("t2").who, "Add it");
  assert.equal(byModel([{ ...who.get("t1"), tokens: 5, cached: 0, usd: 0, missing: 0 }])[0].model, "opencode:deepseek-flash-free");
});
