// A new MnM next to the old one in T3 Code's folder: a run keeps the code it started with, and what nobody needs goes away.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { filesIn } from "../mnm/basics/files.mjs";
import { clear, place } from "../mnm/computer/versions.mjs";
import { folder } from "./helpers.mjs";

const flow = (version, body) => `import { x } from "./mnm/a.mjs";\nimport * as B from "./mnm/b.mjs";\nexport default workflow("mnm-swarm", { version: ${version}, payload }, ${body});\n`;
/** One release of MnM, as install() hands it over. */
const release = (name, version = 6) => {
  const d = folder({ "mnm-swarm.ts": flow(version, "swarm"), "a.mjs": `// ${name}`, "b.mjs": "// same" });
  return { flow: path.join(d, "mnm-swarm.ts"), helpers: { "a.mjs": path.join(d, "a.mjs"), "b.mjs": path.join(d, "b.mjs") } };
};
/** T3 Code with runs of these versions that haven't ended. */
const t3 = (...versions) => async (args) => JSON.stringify(args.includes("paused") ? [...versions.map((version) => ({ workflow: "mnm-swarm", version })), { workflow: "mine", version: 1 }] : []);
/** What T3 Code would load: { file: "version helper" }. */
const loads = (dir) => Object.fromEntries(fs.readdirSync(dir).filter((f) => /^[\w].*\.ts$/.test(f)).map((f) => {
  const text = fs.readFileSync(path.join(dir, f), "utf8"), [at, ...more] = new Set([...text.matchAll(/from "(\.\/[^/]+)\//g)].map((m) => m[1]));
  assert.equal(more.length, 0, "one folder of helpers for one version");
  return [f, `${/version: (\d+)/.exec(text)[1]} ${fs.readFileSync(path.join(dir, at, "a.mjs"), "utf8").slice(3)}`];
}));

test("a run keeps its version while newer ones go in, each with helpers of its own", async () => {
  const dir = path.join(folder({}), "workflows");
  await place(dir, release("one"), t3());
  assert.deepEqual(loads(dir), { "mnm-swarm.ts": "6 one" });
  await place(dir, release("two"), t3(6));
  assert.deepEqual(loads(dir), { "mnm-swarm-v6.ts": "6 one", "mnm-swarm.ts": "7 two" });
  await place(dir, release("three"), t3(6));
  await place(dir, release("four"), t3(6));
  assert.deepEqual(loads(dir), { "mnm-swarm-v6.ts": "6 one", "mnm-swarm-v8.ts": "8 three", "mnm-swarm.ts": "9 four" }, "what a run needs, the one before this, and this");
  await place(dir, release("five"), async () => { throw new Error("T3 Code is closed"); });
  assert.deepEqual(Object.keys(loads(dir)), ["mnm-swarm-v6.ts", "mnm-swarm-v8.ts", "mnm-swarm-v9.ts", "mnm-swarm.ts"], "nobody can tell, so all stay");
  await place(dir, release("six"), t3());
  assert.deepEqual(loads(dir), { "mnm-swarm-v10.ts": "10 five", "mnm-swarm.ts": "11 six" });
  assert.equal(fs.readdirSync(dir).filter((f) => f.startsWith("mnm-") && !f.endsWith(".ts")).length, 2, "and so do their helpers");
  fs.writeFileSync(path.join(dir, "mine.ts"), "");
  clear(dir);
  assert.deepEqual(fs.readdirSync(dir), ["mine.ts"]);
});

test("the same MnM again touches nothing, a higher number in the source counts, and a damaged helper is put back", async () => {
  const dir = folder({}), one = release("one");
  await place(dir, one, t3());
  const before = fs.statSync(path.join(dir, "mnm-swarm.ts")).mtimeMs, own = fs.readdirSync(dir).find((f) => !f.endsWith(".ts"));
  fs.rmSync(path.join(dir, own, "b.mjs"));
  await place(dir, one, () => assert.fail("asked T3 Code for nothing"));
  assert.equal(fs.statSync(path.join(dir, "mnm-swarm.ts")).mtimeMs, before, "T3 Code would start its engine again");
  assert.ok(fs.existsSync(path.join(dir, own, "b.mjs")));
  await place(dir, release("two", 20), t3());
  assert.equal(loads(dir)["mnm-swarm.ts"], "20 two");
});

test("a version from before this stays with its run as it was, and what went in can be taken back", async () => {
  const dir = folder({ "mnm-swarm.ts": flow(6, "older"), "mnm/a.mjs": "// older", "mnm/b.mjs": "" }), old = fs.readFileSync(path.join(dir, "mnm-swarm.ts"), "utf8");
  const back = await place(dir, release("new"), t3(6));
  assert.deepEqual(loads(dir), { "mnm-swarm-v6.ts": "6 older", "mnm-swarm.ts": "7 new" });
  assert.equal(fs.readFileSync(path.join(dir, "mnm-swarm-v6.ts"), "utf8"), old);
  back();
  assert.deepEqual(loads(dir), { "mnm-swarm.ts": "6 older" });
});

test("the real workflow is installed this way, and its helper command runs from there", () => {
  const dir = folder({}), env = { ...process.env, T3CODE_WORKFLOWS: dir, MNM_HOME: folder({}), MNM_T3: path.join(dir, "nobody.mjs") };
  const r = spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), "install"], { encoding: "utf8", env });
  assert.equal(r.status, 0, r.stderr);
  const own = fs.readdirSync(dir).find((f) => !f.endsWith(".ts")), text = fs.readFileSync(path.join(dir, "mnm-swarm.ts"), "utf8");
  assert.match(own, /^mnm-[0-9a-f]{12}$/);
  assert.doesNotMatch(text, /["'`]\.\/mnm\//, "nothing points at a folder that isn't there");
  for (const [, f] of text.matchAll(/from "\.\/([^"]+)"/g)) assert.ok(fs.existsSync(path.join(dir, f)), f);
  const at = (name) => path.join(dir, own, filesIn(path.join(dir, own)).find((f) => path.basename(f) === name) ?? "?");
  assert.ok(fs.existsSync(at("vault.py")));
  assert.equal(spawnSync(process.execPath, [at("kit.mjs"), "--help"], { encoding: "utf8", env }).error, undefined);
});
