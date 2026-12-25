// Who does what, and noticing when somebody did another one's job.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { part, roleOf, strayed } from "../mnm/agents/roles.mjs";
import { wrote } from "../mnm/memory/thread.mjs";

test("a role is known by its name, and a job by what it builds is a worker", () => {
  assert.deepEqual(["Lead", "Checker", "Helper 1", "Helper", "Shop login"].map(roleOf), ["Lead", "Checker", "Helper", "Helper", "Worker"]);
  assert.match(part("Lead", true), /settle the question/);
  assert.ok(part("Worker").length < 900 && part("Helper").length < 1100, "everybody pays for every line");
});

test("the Wildcard has a part of its own, and may write code", () => {
  assert.equal(roleOf("Wildcard"), "Wildcard");
  assert.match(part("Wildcard"), /You only propose one bold alternative the safe plan passed over, and say how a helper can test it\.\nNot yours: running that test, building it out/);
  assert.deepEqual(strayed("Wildcard", ["src/a.mjs"]), []);
});

test("code in the wrong hands is counted, scripts of those who may try things are not", () => {
  const files = ["C:/tmp/scratch/gates.mjs", "C:/tmp/scratch/gates.mjs", "notes.md"];
  assert.equal(strayed("Lead", files).length, 1);
  assert.equal(strayed("Lead", files, true).length, 0, "a council's Lead may show a claim with a script");
  assert.equal(strayed("Dispatcher", files).length, 1);
  assert.equal(strayed("Checker", files).length + strayed("Shop login", files).length, 0);
});

test("what somebody wrote is read from T3 Code's record, also through a shell", async (t) => {
  const { DatabaseSync } = await import("node:sqlite").catch(() => ({}));
  if (!DatabaseSync) return t.skip("this Node has no sqlite");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-t3-")), old = process.env.T3CODE_HOME;
  fs.mkdirSync(path.join(home, "userdata"));
  const db = new DatabaseSync(path.join(home, "userdata/statev2.sqlite"));
  db.exec("CREATE TABLE orchestration_v2_projection_turn_items (thread_id TEXT, ordinal INTEGER, type TEXT, payload_json TEXT)");
  const add = (type, p) => db.prepare("INSERT INTO orchestration_v2_projection_turn_items VALUES ('t', 1, ?, ?)").run(type, JSON.stringify(p));
  add("file_change", { fileName: "C:\\p\\a.js" });
  add("command_execution", { input: "cat > \"/tmp/x/b.mjs\" <<'E'\nhi\nE" });
  add("command_execution", { input: "Set-Content -Path c.py -Value 1; cat readme.md > /dev/null; node d.js" });
  db.close();
  process.env.T3CODE_HOME = home;
  try { assert.deepEqual((await wrote("t")).sort(), ["/dev/null", "/tmp/x/b.mjs", "C:/p/a.js", "c.py"]); assert.deepEqual(await wrote(undefined), []); } finally {
    if (old === undefined) delete process.env.T3CODE_HOME; else process.env.T3CODE_HOME = old;
  }
});
