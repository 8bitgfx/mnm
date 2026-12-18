// P2: A build with showAndTell on and simple on leaves report.md and report.json in ~/.mnm/runs/<run>/,
// logs one final report event before the end event, and the end event is the last event.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { swarm } from "../../swarm/test/fake-swarm.mjs";
import { loadMnm } from "./_helper.mjs";

const simpleReply = {
  answer: "Added a fast adder.",
  why: ["All checks passed."],
  sure: "Checked with automated tests.",
  name: "Add two numbers",
  changes: [{ before: "No add function", now: "add(a, b) returns sum", why: "Needed for math" }],
  how: "One builder wrote the function and tests verified it.",
  left: [],
};

// P2: "A build with showAndTell on and simple on leaves report.md and report.json in ~/.mnm/runs/<run>/, logs one final report event before the end event, and the end event is the last event."
test("P2 build with showAndTell and simple writes report.md and report.json and logs final report before end", async () => {
  const { out, events } = await swarm(
    { explain: () => simpleReply },
    { "Round?": "You decide" },
    { config: { simple: true, showAndTell: true } },
  );
  assert.equal(out.ok, true);
  const start = events.find((e) => e.type === "start");
  assert.equal(start?.showAndTell, true, "start event must carry showAndTell: true");
  const run = start.runId;

  const dir = path.join(process.env.MNM_HOME, "runs", run);
  const mdPath = path.join(dir, "report.md");
  const jsonPath = path.join(dir, "report.json");
  assert.ok(fs.existsSync(mdPath), `missing ${mdPath}`);
  assert.ok(fs.existsSync(jsonPath), `missing ${jsonPath}`);

  const parsed = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  assert.equal(parsed.final, true);
  assert.equal(parsed.file, "report");

  const finalReports = events.filter((e) => e.type === "report" && e.final === true);
  assert.equal(finalReports.length, 1, "expected exactly one final report event");
  const reportIdx = events.indexOf(finalReports[0]);
  const endIdx = events.findLastIndex((e) => e.type === "end");
  assert.equal(endIdx, events.length - 1, "end event must be the last event");
  assert.ok(reportIdx < endIdx, "final report event must be logged before end event");
  assert.equal(finalReports[0].file, "report");
  assert.ok(path.isAbsolute(finalReports[0].path), "report event path must be absolute");
  assert.equal(finalReports[0].plain, "The report is ready.");
});

// Contract: "readReport(run, file): { file, path, markdown, report } or null. Without file: the final report, else the newest interim one."
test("P2 readReport returns the written final report matching disk files", async () => {
  const { readReport } = await loadMnm("showtell.mjs");
  const { events } = await swarm(
    { explain: () => simpleReply },
    { "Round?": "You decide" },
    { config: { simple: true, showAndTell: true } },
  );
  const run = events.find((e) => e.type === "start").runId;
  const got = readReport(run);
  assert.ok(got, "readReport should return the final report");
  assert.equal(got.file, "report");
  assert.ok(path.isAbsolute(got.path));
  assert.equal(got.markdown, fs.readFileSync(got.path, "utf8"));
  assert.equal(got.report.final, true);
});
