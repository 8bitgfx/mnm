// Installing test dependencies on demand without racing across parallel test processes.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { ensureEffect, folder } from "./helpers.mjs";

const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

test("a worker cleans up its Git fixtures and leaves other workers' directories alone", () => {
  const tmp = folder({ "mnm-agent-sibling/keep": "other worker" });
  dirs.push(tmp);
  const code = `
    import { folder } from "./helpers.mjs";
    import { project } from "./fake-swarm.mjs";
    import { install } from "./fake-t3.mjs";
    import { repo } from "./repos.mjs";
    folder({});
    repo({ a: "a" });
    install({ agents: () => "ok" });
    const result = await Effect.runPromise(T3.agent.try("test", {
      project: project(), workspace: { baseRef: "HEAD" }, returns: Schema.String,
    }));
    if (result.outcome !== "done") throw new Error(result.reason);
  `;
  execFileSync(process.execPath, ["--input-type=module", "-e", code], {
    cwd: import.meta.dirname, env: { ...process.env, TMP: tmp, TEMP: tmp, TMPDIR: tmp },
  });
  assert.deepEqual(fs.readdirSync(tmp).filter((name) => name.startsWith("mnm-")), ["mnm-agent-sibling"]);
  assert.equal(fs.readFileSync(path.join(tmp, "mnm-agent-sibling/keep"), "utf8"), "other worker");
});

test("ensureEffect installs once across concurrent callers and skips once present", async () => {
  const dir = folder({});
  dirs.push(dir);
  let installs = 0;
  const install = async (d) => {
    installs++;
    await new Promise((r) => setTimeout(r, 80));
    fs.mkdirSync(path.join(d, "node_modules/effect"), { recursive: true });
    fs.writeFileSync(path.join(d, "node_modules/effect/package.json"), "{}");
  };
  await Promise.all(Array.from({ length: 5 }, () => ensureEffect({ dir, install })));
  assert.equal(installs, 1);
  await ensureEffect({ dir, install });
  assert.equal(installs, 1);
});
