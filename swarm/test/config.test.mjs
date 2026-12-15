import assert from "node:assert/strict";
import { test } from "node:test";
import { userRules } from "../mnm/config.mjs";
import { folder, withHome } from "./helpers.mjs";

test("the user's rules reach the swarm, and a withdrawn one does not", async () => {
  const lines = [{ op: "add", id: "a", kind: "rule", text: "Always use tabs" }, { op: "add", id: "b", kind: "rule", text: "Old" }, { op: "retire", id: "b" }];
  const rules = lines.map((o) => JSON.stringify(o)).join("\n");
  await withHome({ "rules.jsonl": rules }, () => assert.deepEqual(userRules(folder({})), ["Always use tabs"]));
});
