// Setup builds the panel from a copy of its folder, away from the repo: what it shares with the swarm must come along.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { shared } from "../panel/t3/shared.mjs";

const swarm = fileURLToPath(new URL("..", import.meta.url));

test("the panel goes into T3 Code from setup's copy of it, with what it shares beside it", () => {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-add-")), work = path.join(top, "t3-panel"), t3code = path.join(top, "t3code");
  for (const f of ["src", "t3"]) fs.cpSync(path.join(swarm, "panel", f), path.join(work, f), { recursive: true });
  fs.mkdirSync(path.join(work, "mnm"));
  for (const f of shared(path.join(work, "src"))) fs.copyFileSync(path.join(swarm, "mnm", f), path.join(work, "mnm", f));
  const layout = path.join(t3code, "apps/web/src/components/AppSidebarLayout.tsx");
  fs.mkdirSync(path.dirname(layout), { recursive: true });
  fs.writeFileSync(layout, 'import { appAtomRegistry } from "x";\nexport const A = () => (\n  <>\n    {children}\n    <BackgroundThreadAnnouncer />\n  </>\n);\n');
  execFileSync(process.execPath, [path.join(work, "t3/add.mjs"), t3code], { stdio: "pipe", windowsHide: true, env: { ...process.env, MNM_HOME: top } });
  const into = path.join(t3code, "apps/web/src/mnm");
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
