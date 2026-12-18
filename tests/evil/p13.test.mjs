// P13: the panel's own checks, which `npm test` in the root doesn't run. Lint and the root's tests run as the project's checks next to this.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { PANEL, panel } from "./helper.mjs";

const run = (...args) => new Promise((done) => {
  const { NODE_TEST_CONTEXT, ...env } = process.env; // or the tests in there think they are part of these
  execFile(process.execPath, args, { cwd: PANEL, env, maxBuffer: 1e8 }, (e, out, err) => done({ ok: !e, said: `${out}\n${err}`.slice(-4000) }));
});

// "npm test + npm run build in swarm/panel/ all pass". The build is `tsc --noEmit`, then the page, which P12 compares.
test("P13 the panel's types fit and its own tests pass", async () => {
  await panel(); // sees to its packages
  const [types, own] = await Promise.all([run(path.join(PANEL, "node_modules/typescript/bin/tsc"), "--noEmit"), run("--test", "test.mjs")]);
  assert.ok(types.ok, types.said); assert.ok(own.ok, own.said);
});
