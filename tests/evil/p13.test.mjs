// Hidden tests for P13: CLI --reasoning accepts low/medium/high/max and rejects any other word.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { LEVELS } from "../../swarm/mnm/config.mjs";
import { makeGitRepo, ROOT } from "./_helper.mjs";

const CLI = path.join(ROOT, "swarm", "cli.mjs");
const FAKE_CLI = path.join(ROOT, "swarm", "test", "fake-cli.mjs");

const runCli = (args, env) =>
  new Promise((resolve) => {
    const p = spawn(process.execPath, [CLI, ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "", stderr = "";
    p.stdout.setEncoding("utf8").on("data", (c) => (stdout += c));
    p.stderr.setEncoding("utf8").on("data", (c) => (stderr += c));
    p.on("close", (status) => resolve({ status, stdout, stderr }));
  });

// Contract: "P13: The command line still accepts --reasoning low, medium, high and max with the same effect, and refuses any other word with an error that lists those four."
test("P13 CLI accepts --reasoning low, medium, high, max and sends matching LEVELS[level]", async (t) => {
  const captured = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.setEncoding("utf8").on("data", (c) => (body += c)).on("end", () => {
      const args = JSON.parse(body);
      captured.push(args);
      if (args[0] === "project" && args[1] === "add") {
        res.end(JSON.stringify({ code: 0, out: "Added" }));
        return;
      }
      if (args[0] === "workflow" && args[1] === "start") {
        res.end(JSON.stringify({ code: 0, out: JSON.stringify({ run: { runId: "run_0123456789abcdef" } }) }));
        return;
      }
      res.end(JSON.stringify({ code: 0, out: "{}" }));
    });
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const dir = makeGitRepo();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-evil-p13-"));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((ok) => server.close(ok));
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(home, { recursive: true, force: true }); } catch {}
  });

  const env = {
    ...process.env,
    MNM_HOME: home,
    MNM_T3: FAKE_CLI,
    MNM_TEST_T3: String(server.address().port),
  };

  for (const level of ["low", "medium", "high", "max"]) {
    captured.length = 0;
    const r = await runCli(["ask", "Test question", "--project", dir, "--reasoning", level], env);
    assert.equal(r.status, 0, `expected exit 0 for --reasoning ${level}, stderr: ${r.stderr}`);
    const startCall = captured.find((a) => a[0] === "workflow" && a[1] === "start");
    assert.ok(startCall, `expected workflow start for ${level}`);
    const inputIdx = startCall.indexOf("--input");
    const payload = JSON.parse(startCall[inputIdx + 1]);
    assert.deepEqual(payload.options?.effort, LEVELS[level], `effort mismatch for ${level}`);
  }
});

// Contract: "P13: ... and refuses any other word with an error that lists those four."
test("P13 CLI refuses invalid --reasoning words with an error listing low, medium, high, max", async (t) => {
  const dir = makeGitRepo();
  t.after(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
  for (const bad of ["Light", "Balanced", "Deep", "Deepest", "auto", "ultra", "xhigh"]) {
    const r = await runCli(["ask", "Test question", "--project", dir, "--reasoning", bad], process.env);
    assert.notEqual(r.status, 0, `expected non-zero exit for --reasoning ${bad}`);
    assert.doesNotMatch(r.stdout, /STARTED/);
    for (const word of ["low", "medium", "high", "max"]) {
      assert.ok(r.stderr.includes(word), `stderr for "${bad}" should mention "${word}": ${r.stderr}`);
    }
  }
});
