import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { bareFiles as filesOf } from "../mnm/agents/bare.mjs";

/** A made-up user with something in every program. */
function user(t) {
  const userHome = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-bare-")), t3 = path.join(userHome, ".t3");
  t.after(() => fs.rmSync(userHome, { recursive: true, force: true }));
  const put = (file, text) => { const at = path.join(userHome, file); fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, typeof text === "string" ? text : JSON.stringify(text)); };
  put(".codex/config.toml", 'model = "x"\n[mcp_servers.shop]\ncommand = "node"\n[mcp_servers.shop.env]\nTOKEN = "s3cret"\n[mcp_servers."far.away"]\nurl = "https://example.com"\n[mcp_servers.fastsh]\ncommand = "f"\n');
  put(".t3/userdata/settings.json", { mcpServers: { meshes: { enabled: true, transport: { type: "stdio", command: "m", env: { KEY: "s3cret" } } }, web: { transport: { type: "http", url: "https://example.com" } } } });
  put(".gemini/config/skills/paint/SKILL.md", "---\nname: paint\ndescription: Paints.\n---\n");
  put(".gemini/config/skills.json", { entries: [{ path: "~/more" }] });
  put("more/extra/SKILL.md", "---\nname: extra\n---\n");
  put(".t3/userdata/providers/antigravity/p1/config/plugins/kit/plugin.json", { name: "kit" });
  put(".t3/userdata/providers/antigravity/p1/antigravity-acp/builtin/skills/a_guide/SKILL.md", "---\nname: a-guide\n---\n");
  return { userHome, t3 };
}
const items = (...more) => [{ name: "t3-code", kind: "mcp", mode: "on" }, { name: "fastsh", kind: "mcp", mode: "on" }, { name: "mnm-swarm", kind: "skill", mode: "on" }, ...more];

/** What all of them would get, in one. */
const bareFiles = (items, at) => Object.assign({}, ...["codex", "opencode", "antigravity"].map((d) => filesOf(items, d, at)));

test("everything of the user's is off, and t3-code and fastsh stay", (t) => {
  const files = bareFiles(items({ name: "shop", kind: "mcp", mode: "demand" }), user(t));
  const toml = files[".codex/config.toml"];
  assert.match(toml, /\[mcp_servers\."shop"\]\ncommand = "off"\nenabled = false/);
  assert.match(toml, /\[mcp_servers\."far\.away"\]\nurl = "[^"]+"\nenabled = false/);
  assert.match(toml, /\[mcp_servers\."meshes"\]\ncommand = "off"\nenabled = false/, "T3 Code's own servers too");
  assert.match(toml, /\[mcp_servers\."web"\]\nurl = /);
  assert.match(toml, /plugins = false/);
  assert.match(toml, /include_instructions = false/);
  assert.doesNotMatch(toml, /fastsh|t3-code|\.env/);

  const { policies } = JSON.parse(files[".opencode/opencode.json"]);
  const may = (action, name) => policies.findLast((p) => p.action === action && new RegExp(`^${p.resource.replaceAll("*", ".*")}$`).test(name)).effect;
  for (const name of ["t3-code-0a1b", "fastsh", "t3u-0a1b-fastsh"]) assert.equal(may("mcp.use", name), "allow", name);
  for (const name of ["shop", "t3u-0a1b-meshes"]) assert.equal(may("mcp.use", name), "deny", name);
  assert.equal(may("skill.use", "mnm-swarm"), "deny");
  assert.equal(may("plugin.use", "any"), "deny");

  for (const name of ["paint", "extra", "a-guide"]) assert.match(files[`_agents/skills/${name}/SKILL.md`], new RegExp(`name: ${name}\n[^]*disable-model-invocation: true`));
  assert.deepEqual(JSON.parse(files["_agents/plugins/kit/plugin.json"]), { name: "kit" });
});

test("what the user turned on stays on", (t) => {
  const files = bareFiles(items({ name: "shop", kind: "mcp", mode: "on" }, { name: "paint", kind: "skill", mode: "on" }, { name: "kit@store", kind: "plugin", mode: "on" }), user(t));
  assert.doesNotMatch(files[".codex/config.toml"], /"shop"|include_instructions/);
  assert.ok(!files["_agents/skills/paint/SKILL.md"] && files["_agents/skills/extra/SKILL.md"]);
  assert.ok(!files["_agents/plugins/kit/plugin.json"]);
  assert.match(files[".opencode/opencode.json"], /"paint"/);
});

test("no file holds a secret, and an empty computer works", (t) => {
  const files = bareFiles(items(), user(t));
  for (const [file, text] of Object.entries(files)) {
    assert.ok(!text.includes("s3cret"), file);
  }
  const nobody = path.join(os.tmpdir(), "mnm-nobody-here");
  assert.deepEqual(Object.keys(bareFiles([], { userHome: nobody, t3: nobody })), [".codex/config.toml", ".opencode/opencode.json"]);
});
