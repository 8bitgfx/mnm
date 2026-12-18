// P29: GET /api/runs/:id/report returns 200 with file, path, markdown and report;
// 404 for a run without reports or an unknown report; 400 for a file such as ../x.
// Without file it returns the final report, or the newest interim one when there is no final one.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { startServer } from "../../swarm/server.mjs";
import { loadMnm } from "./_helper.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-p29-"));
let server, port, prevHome;

before(async () => {
  prevHome = process.env.MNM_HOME;
  process.env.MNM_HOME = dir;
  server = await startServer(0, { pollMs: 50 });
  port = server.address().port;
});

after(() => {
  server.closeAllConnections();
  server.close();
  if (prevHome === undefined) delete process.env.MNM_HOME;
  else process.env.MNM_HOME = prevHome;
  fs.rmSync(dir, { recursive: true, force: true });
});

const get = (url) => new Promise((resolve, reject) => {
  const req = http.request({ host: "127.0.0.1", port, method: "GET", path: url }, (res) => {
    let text = "";
    res.on("data", (c) => (text += c));
    res.on("end", () => resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null }));
  });
  req.on("error", reject);
  req.end();
});

const writePair = (run, file, reportObj, md) => {
  const folder = path.join(dir, "runs", run);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `${file}.json`), JSON.stringify(reportObj));
  fs.writeFileSync(path.join(folder, `${file}.md`), md);
};

// P29: "GET /api/runs/:id/report returns 200 with file, path, markdown and report; 404 for a run without reports or an unknown report; 400 for a file such as ../x. Without file it returns the final report, or the newest interim one when there is no final one."
test("P29 /api/runs/:id/report serves final, newest interim, specific file, 404 for missing, and 400 for traversal/invalid", async () => {
  const { readReport } = await loadMnm("showtell.mjs");
  fs.mkdirSync(path.join(dir, "runs"), { recursive: true });

  // Run with only interim reports
  const interimRun = "run-interim";
  fs.writeFileSync(path.join(dir, "runs", `${interimRun}.jsonl`), JSON.stringify({ type: "start", runId: interimRun }) + "\n");
  writePair(interimRun, "step-1-plan", { run: interimRun, file: "step-1-plan", final: false, step: "plan", ok: null, title: "So far: Planning is done", verdict: "Still working", at: "2026-01-01T00:01:00.000Z", blocks: [] }, "# Plan\n");
  writePair(interimRun, "step-2-build", { run: interimRun, file: "step-2-build", final: false, step: "build", ok: null, title: "So far: Building is done", verdict: "Still working", at: "2026-01-01T00:05:00.000Z", blocks: [] }, "# Build\n");

  const latest = await get(`/api/runs/${interimRun}/report`);
  assert.equal(latest.status, 200);
  assert.equal(latest.json.file, "step-2-build");
  assert.equal(latest.json.markdown, "# Build\n");
  assert.equal(latest.json.report.step, "build");
  assert.ok(path.isAbsolute(latest.json.path));

  // Add final report: default now returns final, while ?file=step-1-plan still returns interim
  writePair(interimRun, "report", { run: interimRun, file: "report", final: true, step: null, ok: true, title: "Final", verdict: "Done", at: "2026-01-01T00:09:00.000Z", blocks: [] }, "# Final\n");
  const fin = await get(`/api/runs/${interimRun}/report`);
  assert.equal(fin.status, 200);
  assert.equal(fin.json.file, "report");
  assert.equal(fin.json.markdown, "# Final\n");

  const picked = await get(`/api/runs/${interimRun}/report?file=step-1-plan`);
  assert.equal(picked.status, 200);
  assert.equal(picked.json.file, "step-1-plan");

  // 404 cases
  assert.equal((await get("/api/runs/no-such-run/report")).status, 404);
  assert.equal((await get(`/api/runs/${interimRun}/report?file=no-such-file`)).status, 404);

  // 400 cases: path traversal, uppercase, extension, too long (>80)
  for (const bad of ["../x", "..%2Fx", "a/b", "Report", "report.md", "a".repeat(81)]) {
    const res = await get(`/api/runs/${interimRun}/report?file=${encodeURIComponent(bad)}`);
    assert.equal(res.status, 400, `expected 400 for file=${bad}, got ${res.status}`);
    assert.equal(readReport(interimRun, bad), null, `readReport must return null for invalid file=${bad}`);
  }
});
