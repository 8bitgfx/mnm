// P16: With MNM_LONG_STEP=0 a build logs interim report events (final false, files named step-1-..., step-2-...)
// before the final one, and each has its .md and .json file. With the default limit a run whose phases take seconds logs none.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { swarm } from "../../swarm/test/fake-swarm.mjs";

// P16: "With MNM_LONG_STEP=0 a build logs interim report events (final false, files named step-1-..., step-2-...) before the final one, and each has its .md and .json file."
test("P16 MNM_LONG_STEP=0 writes numbered interim reports before the final report", async () => {
  const prev = process.env.MNM_LONG_STEP;
  process.env.MNM_LONG_STEP = "0";
  try {
    const { out, events } = await swarm({}, { "Round?": "You decide" }, { config: { showAndTell: true, simple: false } });
    assert.equal(out.ok, true);
    const run = events.find((e) => e.type === "start").runId;
    const reports = events.filter((e) => e.type === "report");
    const interims = reports.filter((e) => e.final === false);
    const finals = reports.filter((e) => e.final === true);

    assert.ok(interims.length >= 2, `expected at least 2 interim reports with MNM_LONG_STEP=0, got ${interims.length}`);
    assert.equal(finals.length, 1);
    assert.ok(events.indexOf(interims.at(-1)) < events.indexOf(finals[0]), "interims must come before final");

    interims.forEach((ev, i) => {
      assert.match(ev.file, new RegExp(`^step-${i + 1}-[a-z0-9-]+$`), `unexpected interim file name: ${ev.file}`);
      assert.equal(ev.plain, "A report on the work so far is ready.");
      const dir = path.join(process.env.MNM_HOME, "runs", run);
      assert.ok(fs.existsSync(path.join(dir, `${ev.file}.md`)), `missing ${ev.file}.md`);
      assert.ok(fs.existsSync(path.join(dir, `${ev.file}.json`)), `missing ${ev.file}.json`);
    });
  } finally {
    if (prev === undefined) delete process.env.MNM_LONG_STEP;
    else process.env.MNM_LONG_STEP = prev;
  }
});

// P16: "With the default limit a run whose phases take seconds logs none."
test("P16 default limit logs zero interim reports for a fast run", async () => {
  const prev = process.env.MNM_LONG_STEP;
  delete process.env.MNM_LONG_STEP;
  try {
    const { out, events } = await swarm({}, { "Round?": "You decide" }, { config: { showAndTell: true, simple: false } });
    assert.equal(out.ok, true);
    assert.equal(events.filter((e) => e.type === "report" && e.final === false).length, 0);
    assert.equal(events.filter((e) => e.type === "report" && e.final === true).length, 1);
  } finally {
    if (prev !== undefined) process.env.MNM_LONG_STEP = prev;
  }
});
