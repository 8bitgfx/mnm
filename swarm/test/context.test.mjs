import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { applyWorktreeContext, ARTIFACTS, ARTIFACTS_OFF, claudeLocalSettings, contextView, discover, LOCKED, resolveContext, swarmUsage } from "../mnm/context.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "mnm-ctx-"));

test("discover reads MCP servers, Claude plugins, skills, and built-in tools without reading secrets", () => {
  const dir = tmp();
  const t3 = path.join(dir, ".t3");
  try {
    fs.mkdirSync(path.join(dir, ".claude", "skills", "cool-skill"), { recursive: true });
    fs.mkdirSync(path.join(dir, ".claude", "skills", ".trash", "old"), { recursive: true });
    fs.mkdirSync(path.join(dir, ".codex"), { recursive: true });
    fs.mkdirSync(path.join(t3, "userdata"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".claude.json"), JSON.stringify({ mcpServers: { "roblox-studio": { command: "x" }, fastsh: { command: "y" } } }));
    fs.writeFileSync(path.join(dir, ".claude", "settings.json"), JSON.stringify({ enabledPlugins: { "drip@drip-design": true, "off@x": false } }));
    fs.writeFileSync(path.join(dir, ".claude", "skills", "cool-skill", "SKILL.md"), "---\nname: cool-skill\n---\n");
    fs.writeFileSync(path.join(dir, ".claude", "skills", ".trash", "old", "SKILL.md"), "ignored");
    fs.writeFileSync(path.join(dir, ".codex", "config.toml"), "[mcp_servers.node_repl]\ncommand = \"node\"\n");

    const items = discover({ userHome: dir, t3 });
    const has = (kind, name) => items.some((x) => x.kind === kind && x.name === name);
    assert.ok(has("mcp", "roblox-studio"));
    assert.ok(has("mcp", "fastsh"));
    assert.ok(has("mcp", "node_repl"));
    assert.ok(has("mcp", "t3-code"));
    assert.ok(has("plugin", "drip@drip-design"));
    assert.ok(!has("plugin", "off@x"));
    assert.ok(has("skill", "cool-skill"));
    assert.ok(has("skill", "mnm-swarm"));
    assert.ok(!has("skill", ".trash"));
    assert.ok(has("tool", "ScheduleWakeup"));
    assert.ok(has("tool", ARTIFACTS));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("resolveContext supports locked core, on/demand/off modes, legacy booleans, and strict settings output", async () => {
  const dir = tmp();
  const runs = path.join(dir, "runs");
  const t3 = path.join(dir, ".t3");
  const wt = path.join(dir, "worktree");
  fs.mkdirSync(runs, { recursive: true });
  fs.mkdirSync(path.join(t3, "userdata"), { recursive: true });
  fs.mkdirSync(wt, { recursive: true });
  try {
    fs.writeFileSync(path.join(runs, "run-1.jsonl"), `${JSON.stringify({ type: "thinking", thread: "th-1" })}\n`);
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(path.join(t3, "userdata", "statev2.sqlite"));
    db.exec("CREATE TABLE orchestration_v2_projection_turn_items (thread_id TEXT, ordinal INTEGER, type TEXT, payload_json TEXT)");
    const ins = db.prepare("INSERT INTO orchestration_v2_projection_turn_items VALUES (?, ?, ?, ?)");
    ins.run("th-1", 1, "dynamic_tool", JSON.stringify({ toolName: "meshy.meshy_retexture", input: "{}" }));
    ins.run("th-1", 2, "dynamic_tool", JSON.stringify({ toolName: "mcp__fastsh__run", input: "{}" }));
    ins.run("th-1", 3, "dynamic_tool", JSON.stringify({ toolName: "Skill", input: JSON.stringify({ skill: "used-skill" }) }));
    db.close();

    fs.mkdirSync(path.join(dir, ".claude", "skills", "used-skill"), { recursive: true });
    fs.mkdirSync(path.join(dir, ".claude", "skills", "unused-skill"), { recursive: true });
    fs.writeFileSync(path.join(dir, ".claude", "skills", "used-skill", "SKILL.md"), "ok");
    fs.writeFileSync(path.join(dir, ".claude", "skills", "unused-skill", "SKILL.md"), "ok");
    fs.writeFileSync(path.join(dir, ".claude.json"), JSON.stringify({ mcpServers: { "roblox-studio": {}, meshy: {}, fastsh: {} } }));
    fs.writeFileSync(path.join(dir, ".claude", "settings.json"), JSON.stringify({ enabledPlugins: { "drip@drip-design": true } }));

    const counts = await swarmUsage({ runs, dbFile: path.join(t3, "userdata", "statev2.sqlite") });
    const raw = discover({ userHome: dir, t3 });
    // Attempt to disable locked items must be ignored!
    const resolved = resolveContext(raw, { "t3-code": "off", "mnm-swarm": false, "roblox-studio": true, fastsh: "demand" }, counts);
    const byName = Object.fromEntries(resolved.map((x) => [x.name, x]));

    for (const locked of LOCKED) {
      assert.equal(byName[locked].locked, true);
      assert.equal(byName[locked].mode, "on");
    }
    assert.equal(byName.fastsh.mode, "demand");
    assert.equal(byName.meshy.mode, "demand", "used optional MCP defaults to on-demand, not auto-loaded");
    assert.equal(byName["used-skill"].mode, "demand", "used optional skill defaults to on-demand");
    assert.equal(byName["unused-skill"].mode, "off", "unused skill defaults to off");
    assert.equal(byName["drip@drip-design"].mode, "off");
    assert.equal(byName["roblox-studio"].mode, "on", "legacy boolean true maps to on");

    const local = claudeLocalSettings(resolved);
    assert.deepEqual(local.enabledPlugins, { "drip@drip-design": false });
    assert.equal(local.skillOverrides["used-skill"], "user-invocable-only");
    assert.equal(local.skillOverrides["unused-skill"], "user-invocable-only");
    assert.ok(local.permissions.deny.includes("Skill(unused-skill)"), "off skill is blocked completely");
    assert.ok(!local.permissions.deny.includes("Skill(used-skill)"), "on-demand skill remains invocable");
    assert.equal(local.env[ARTIFACTS_OFF], "1");
    assert.equal(local.deniedMcpServers, undefined, "locked t3-code, demand fastsh/meshy, and on roblox-studio stay allowed");

    // Full view + applyWorktreeContext with default (no overrides)
    const view = await contextView({ context: {} }, { userHome: dir, t3, runs, dbFile: path.join(t3, "userdata", "statev2.sqlite") });
    assert.ok(view.summary.on >= 3); // t3-code, mnm-swarm, fastsh
    assert.ok(view.summary.demand >= 2); // meshy, used-skill
    assert.ok(view.summary.off > 0);
    const written = await applyWorktreeContext(wt, { context: {} }, { userHome: dir, t3, runs, dbFile: path.join(t3, "userdata", "statev2.sqlite") });
    assert.equal(written, path.join(wt, ".claude", "settings.local.json"));
    const saved = JSON.parse(fs.readFileSync(written, "utf8"));
    assert.deepEqual(saved.deniedMcpServers, [{ serverName: "roblox-studio" }]);
    assert.ok(saved.permissions.deny.includes("Skill(unused-skill)"));
    assert.ok(!saved.permissions.deny.includes("Skill(used-skill)"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
