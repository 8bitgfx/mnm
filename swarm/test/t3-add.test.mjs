// The panel put into a T3 Code checkout: everything it imports has to be there, or the full panel can't be built.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { shared } from "../panel/t3/shared.mjs";
import { folder } from "./helpers.mjs";

const PANEL = path.resolve(import.meta.dirname, "../panel");
const LAYOUT = 'import { appAtomRegistry } from "x";\n        {children}\n        <BackgroundThreadAnnouncer />\n';

test("what the panel shares with the swarm comes along, from the repo and from setup's copy", () => {
  const copy = folder({});
  for (const d of ["src", "t3"]) fs.cpSync(path.join(PANEL, d), path.join(copy, d), { recursive: true });
  fs.mkdirSync(path.join(copy, "mnm"));
  for (const f of shared(path.join(PANEL, "src"))) fs.copyFileSync(path.join(PANEL, "../mnm", f), path.join(copy, "mnm", f));
  for (const from of [PANEL, copy]) {
    const t3 = folder({ "apps/web/src/components/AppSidebarLayout.tsx": LAYOUT }), at = path.join(t3, "apps/web/src/mnm");
    execFileSync(process.execPath, [path.join(from, "t3/add.mjs"), t3]);
    const lost = fs.readdirSync(at).filter((f) => /\.(tsx?|mjs)$/.test(f)).flatMap((f) =>
      [...fs.readFileSync(path.join(at, f), "utf8").matchAll(/(?:from|import) "(\.[^"]+)"/g)].map((m) => m[1])
        .filter((to) => !to.startsWith("../components") && !["", ".ts", ".tsx"].some((end) => fs.existsSync(path.join(at, to + end)))).map((to) => `${f}: ${to}`));
    assert.deepEqual(lost.filter((l) => l.includes("mjs") || l.includes("./")).filter((l) => !/^T3Mount/.test(l)), []);
    assert.ok(fs.existsSync(path.join(at, "pushes.mjs")) && fs.existsSync(path.join(at, "outcome.mjs")));
  }
});
