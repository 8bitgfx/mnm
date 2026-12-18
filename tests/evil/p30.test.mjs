// P30: mnm swarm build --off report starts the run with showAndTell false.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { project } from "../../swarm/test/fake-swarm.mjs";
import { ROOT } from "./_helper.mjs";

async function runCli(args) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8").on("data", (c) => (body += c)).on("end", () => {
      const argv = JSON.parse(body);
      seen.push(argv);
      const out = argv[0] === "workflow" && argv[1] === "start" ? '{"runId":"abcdef0123456789"}' : "{}";
      res.end(JSON.stringify({ code: 0, out }));
    });
  });
  await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
  try {
    const res = spawnSync(
      process.execPath,
      [path.join(ROOT, "swarm/cli.mjs"), ...args],
      {
        encoding: "utf8",
        input: "",
        env: { ...process.env, MNM_TEST_T3: String(srv.address().port) },
      },
    );
    const startCall = seen.find((a) => a[0] === "workflow" && a[1] === "start");
    const payload = startCall ? JSON.parse(startCall.at(-1)) : null;
    return { res, payload };
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
}

// P30: "mnm swarm build --off report starts the run with showAndTell false."
// Contract: "Command line: --off report gives { showAndTell: false }."
test("P30 cli build --off report launches workflow with options.showAndTell === false", async () => {
  const dir = project();
  const { res, payload } = await runCli(["build", "--off", "report", "--project", dir, "Add a button"]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.ok(payload, "expected workflow start payload");
  assert.equal(payload.options?.showAndTell, false);
  assert.equal(payload.options?.mode, "build");
});

// P30: combining --off report with another --off flag keeps both
test("P30 cli build --off tests,report turns off both harshTests and showAndTell", async () => {
  const dir = project();
  const { res, payload } = await runCli(["build", "--off", "tests,report", "--project", dir, "Add a button"]);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.equal(payload?.options?.harshTests, false);
  assert.equal(payload?.options?.showAndTell, false);
});
