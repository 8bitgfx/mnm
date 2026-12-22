import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { shellUse } from "../mnm/thread.mjs";

test("shellUse counts fastsh MCP tool calls separately from plain shell commands", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-thread-"));
  const prev = process.env.T3CODE_HOME;
  fs.mkdirSync(path.join(dir, "userdata"), { recursive: true });
  try {
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(path.join(dir, "userdata", "statev2.sqlite"));
    db.exec("CREATE TABLE orchestration_v2_projection_turn_items (thread_id TEXT, ordinal INTEGER, type TEXT, payload_json TEXT)");
    const ins = db.prepare("INSERT INTO orchestration_v2_projection_turn_items VALUES (?, ?, ?, ?)");
    ins.run("t1", 1, "command_execution", JSON.stringify({ input: "echo fastsh" }));
    ins.run("t1", 2, "command_execution", JSON.stringify({ input: "ls" }));
    ins.run("t1", 3, "dynamic_tool", JSON.stringify({ toolName: "mcp__fastsh__run", input: "{}" }));
    ins.run("t1", 4, "dynamic_tool", JSON.stringify({ toolName: "PowerShell", input: "echo fastsh" }));
    ins.run("t2", 1, "dynamic_tool", JSON.stringify({ toolName: "mcp__fastsh__run", input: "{}" }));
    db.close();

    process.env.T3CODE_HOME = dir;
    assert.deepEqual(await shellUse("t1"), { fastsh: 1, shell: 2 });
    assert.deepEqual(await shellUse("t2"), { fastsh: 1, shell: 0 });
    assert.deepEqual(await shellUse("missing"), { fastsh: 0, shell: 0 });
  } finally {
    if (prev === undefined) delete process.env.T3CODE_HOME;
    else process.env.T3CODE_HOME = prev;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
