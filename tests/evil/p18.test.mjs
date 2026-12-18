// P18: For every finished run the blocks before details hold at least as many flow, bars and table blocks
// as text blocks, details is the last block, and there is exactly one.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm, planEvents, rng } from "./_helper.mjs";

const VISUAL = new Set(["flow", "bars", "table"]);

// P18: "For every finished run the blocks before details hold at least as many flow, bars and table blocks as text blocks, details is the last block, and there is exactly one."
// Contract: "details is always the last block and there is exactly one. ... A block without data is left out, never empty."
test("P18 seeded suite of finished build and plan runs keeps visual >= text and exactly one trailing details block", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const next = rng(18001);

  for (let i = 0; i < 30; i++) {
    const isPlan = next() < 0.4;
    const withSimple = next() < 0.6;
    const ok = next() < 0.7;
    const unproven = next() < 0.3 ? ["Unchecked edge case"] : [];
    const simple = withSimple
      ? {
          answer: `Summary ${i}`,
          why: ["Reason one", "Reason two"],
          sure: "Tested",
          name: `Job ${i}`,
          changes: [{ before: `Old ${i}`, now: `New ${i}`, why: `Why ${i}` }],
          how: "Team built and checked it.",
          left: unproven.length ? ["Check edge case"] : [],
        }
      : null;
    const events = isPlan
      ? planEvents({ simple, end: { ok, unproven } })
      : buildEvents({
          simple,
          gates: next() < 0.7
            ? [{ at: "2026-01-01T00:06:00.000Z", type: "gate", name: "final", ok, results: [{ name: "test", ok, counts: { passed: 5, failed: ok ? 0 : 1 } }] }]
            : [],
          end: { ok, unproven },
        });
    const rep = reportOf(events, { run: `r-${i}` });

    const detailsBlocks = rep.blocks.filter((b) => b.kind === "details");
    assert.equal(detailsBlocks.length, 1, `run ${i}: expected exactly 1 details block`);
    assert.equal(rep.blocks.at(-1)?.kind, "details", `run ${i}: details must be the last block`);

    const before = rep.blocks.slice(0, -1);
    const visuals = before.filter((b) => VISUAL.has(b.kind)).length;
    const texts = before.filter((b) => b.kind === "text").length;
    assert.ok(visuals >= texts, `run ${i} (plan=${isPlan}, simple=${withSimple}): visuals=${visuals} < texts=${texts}`);
  }
});

// Contract: "details is always the last block and there is exactly one."
test("P18 stopped, idle, and interim runs also have exactly one trailing details block", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const cases = [
    reportOf(buildEvents({ end: { ok: false, outcome: "cancelled", summary: "User cancelled." } }), { run: "stop" }),
    reportOf(buildEvents({ end: { ok: true, idle: true, summary: "Already done." } }), { run: "idle" }),
    reportOf(buildEvents({ end: null }), { run: "int", file: "step-1-build", step: "build" }),
  ];
  for (const rep of cases) {
    assert.equal(rep.blocks.filter((b) => b.kind === "details").length, 1, rep.run);
    assert.equal(rep.blocks.at(-1)?.kind, "details", rep.run);
  }
});
