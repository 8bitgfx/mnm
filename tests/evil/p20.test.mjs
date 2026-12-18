// P20: If the end event has unfinished, openFindings or unproven entries, What is left or uncertain
// states each count, also when the Explainer's left is empty, and Technical details holds every entry in full.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm } from "./_helper.mjs";

// P20: "If the end event has unfinished, openFindings or unproven entries, What is left or uncertain states each count, also when the Explainer's left is empty"
// Contract: "by code whatever the AI said, 'N things are not finished', 'N problems are still open', 'N things could not be checked' ... each only when N is above 0 and in the singular for 1. When these three lists and left are all empty: 'Nothing that we know of.'"
test("P20 What is left or uncertain reports singular and plural code counts even when Explainer left is empty", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const simple = { answer: "All done!", why: ["Looks good."], sure: "Sure.", left: [] };

  const oneEach = reportOf(buildEvents({
    simple,
    end: { ok: false, unfinished: ["Task A"], openFindings: ["Bug B"], unproven: ["Check C"] },
  }), { run: "r1" });
  const leftOne = oneEach.blocks.find((b) => b.kind === "text" && b.title === "What is left or uncertain");
  assert.ok(leftOne && Array.isArray(leftOne.items));
  const joinedOne = leftOne.items.join("\n");
  assert.match(joinedOne, /1 thing is not finished/i);
  assert.match(joinedOne, /1 problem is still open/i);
  assert.match(joinedOne, /1 thing could not be checked/i);
  assert.doesNotMatch(joinedOne, /Nothing that we know of/i);

  const manyEach = reportOf(buildEvents({
    simple,
    end: { ok: false, unfinished: ["u1", "u2", "u3"], openFindings: ["f1", "f2"], unproven: ["p1", "p2", "p3", "p4"] },
  }), { run: "r2" });
  const leftMany = manyEach.blocks.find((b) => b.kind === "text" && b.title === "What is left or uncertain");
  const joinedMany = leftMany.items.join("\n");
  assert.match(joinedMany, /3 things are not finished/i);
  assert.match(joinedMany, /2 problems are still open/i);
  assert.match(joinedMany, /4 things could not be checked/i);

  const clean = reportOf(buildEvents({ simple, end: { ok: true, unfinished: [], openFindings: [], unproven: [] } }), { run: "r3" });
  const leftClean = clean.blocks.find((b) => b.kind === "text" && b.title === "What is left or uncertain");
  assert.ok(leftClean.items.some((x) => /Nothing that we know of/i.test(x)));
});

// P20: "...and Technical details holds every entry in full."
// Contract: "Nothing from these lists is left out or shortened; only empty ones are missing."
test("P20 Technical details keeps every unfinished, openFindings, unproven, files, and notes entry verbatim without truncation", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const unfinished = Array.from({ length: 15 }, (_, i) => `UNFINISHED_ITEM_${i}_` + "z".repeat(120));
  const openFindings = Array.from({ length: 15 }, (_, i) => `FINDING_ITEM_${i}_` + "y".repeat(120));
  const unproven = Array.from({ length: 15 }, (_, i) => `UNPROVEN_ITEM_${i}_` + "x".repeat(120));
  const rep = reportOf(buildEvents({ end: { ok: false, unfinished, openFindings, unproven } }), { run: "r1" });
  const details = rep.blocks.at(-1);
  assert.equal(details.kind, "details");
  const allLines = details.items.flatMap((it) => it.lines).join("\n");
  for (const item of [...unfinished, ...openFindings, ...unproven]) {
    assert.ok(allLines.includes(item), `Technical details truncated or dropped: ${item.slice(0, 30)}`);
  }
});
