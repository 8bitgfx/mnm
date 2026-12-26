// Setup builds the panel from a copy of its folder, away from the repo: what it shares with the swarm must come along.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { bundlerFor } from "../panel/t3/direct.mjs";
import { shared } from "../panel/t3/shared.mjs";

const swarm = fileURLToPath(new URL("..", import.meta.url));

test("the panel goes into T3 Code from setup's copy of it, with what it shares beside it", () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-add-")), work = path.join(top, "t3-panel"), t3code = path.join(top, "t3code");
  for (const f of ["src", "t3"]) fs.cpSync(path.join(swarm, "panel", f), path.join(work, f), { recursive: true });
  for (const f of shared(path.join(work, "src"))) fs.cpSync(path.join(swarm, "mnm", f), path.join(work, "mnm", f));
  const layout = path.join(t3code, "apps/web/src/components/AppSidebarLayout.tsx");
  fs.mkdirSync(path.dirname(layout), { recursive: true });
  fs.writeFileSync(layout, 'import { appAtomRegistry } from "x";\nexport const A = () => (\n  <>\n    {children}\n    <BackgroundThreadAnnouncer />\n  </>\n);\n');
  const into = path.join(t3code, "apps/web/src/mnm"), contracts = path.join(t3code, "packages/contracts/package.json");
  fs.mkdirSync(path.dirname(contracts), { recursive: true });
  // T3 Code 0.1.18 took the front door out of its contracts; older ones have only that.
  for (const [exports, from] of [[{ ".": "./src/index.ts" }, "@t3tools/contracts"], [{ "./baseSchemas": "./src/baseSchemas.ts" }, "@t3tools/contracts/baseSchemas"]]) {
    fs.writeFileSync(contracts, JSON.stringify({ exports }));
    execFileSync(process.execPath, [path.join(work, "t3/add.mjs"), t3code], { stdio: "pipe", windowsHide: true, env: { ...process.env, MNM_HOME: top } });
    assert.ok(fs.readFileSync(path.join(into, "T3Mount.tsx"), "utf8").includes(`import { EnvironmentId, ThreadId } from "${from}";`), from);
  }
  for (const f of ["outcome", "pushes"]) {
    assert.ok(fs.existsSync(path.join(into, "shared", `${f}.mjs`)));
    assert.ok(!fs.existsSync(path.join(into, `${f}.mjs`)), "on Windows ./Pushes would find pushes.mjs");
  }
  const src = fs.readdirSync(into).filter((f) => /\.tsx?$/.test(f)).map((f) => fs.readFileSync(path.join(into, f), "utf8")).join("\n");
  for (const [, to] of src.matchAll(/from "(\.[^"]+\.mjs)"/g)) assert.ok(fs.existsSync(path.join(into, to)), to);
  assert.match(fs.readFileSync(path.join(into, "lead.ts"), "utf8"), /"\.\/shared\/outcome\.mjs"/);
  assert.match(fs.readFileSync(layout, "utf8"), /<SwarmInspectorMount \/>/);
  fs.rmSync(top, { recursive: true, force: true });
});

test("where Windows blocks T3's build tool, the same bundler is used from its own package, and only for the bundler", () => {
  const core = { bundledVersions: { rolldown: "1.3.4" } };
  assert.deepEqual(bundlerFor(core, { platform: "win32", arch: "x64" }), { name: "@rolldown/binding-win32-x64-msvc", version: "1.3.4", file: "rolldown-binding.win32-x64-msvc.node" });
  for (const [c, platform] of [[core, "linux"], [{}, "win32"], [{ bundledVersions: { rolldown: "1 & calc" } }, "win32"]]) assert.equal(bundlerFor(c, { platform, arch: "x64" }), null);
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "mnm-add-"))), web = path.join(top, "web"), out = path.join(top, "out.json");
  const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(web, f)), { recursive: true }); fs.writeFileSync(path.join(web, f), text); };
  put("package.json", "{}");
  const seen = "process.env.NAPI_RS_NATIVE_LIBRARY_PATH ?? null";
  for (const m of ["vite", "vite-plus"]) put(`node_modules/${m}/package.json`, JSON.stringify({ name: m, type: "module", exports: "./index.js" }));
  put("node_modules/vite-plus/index.js", `globalThis.plus = ${seen};`);
  put("node_modules/vite/index.js", `import fs from "node:fs"; const first = ${seen}; export const build = async (o) => fs.writeFileSync(o.build.outDir, JSON.stringify([first, globalThis.plus, ${seen}, o.configFile]));`);
  execFileSync(process.execPath, [path.join(swarm, "panel/t3/direct.mjs"), web, path.join(web, "c.ts"), out, path.join(top, "own.node")], { stdio: "pipe", windowsHide: true });
  const own = path.join(top, "own.node");
  assert.deepEqual(JSON.parse(fs.readFileSync(out, "utf8")), [own, own, null, path.join(web, "c.ts")]);
  fs.rmSync(top, { recursive: true, force: true });
});
