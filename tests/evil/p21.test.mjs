// P21: Every edge in a flow names an existing node, also when two parts have tasks with the same id,
// when needs names an unknown task and when there are more than 16 tasks.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertValidFlow, buildEvents, loadMnm, rng } from "./_helper.mjs";

// P21: "Every edge in a flow names an existing node, also when two parts have tasks with the same id, when needs names an unknown task and when there are more than 16 tasks."
// Contract: "Task ids can repeat between parts, so needs is looked up inside its own part. ... at most 16 nodes, and one node 'and N more' if there are more."
test("P21 duplicate task ids across lanes, unknown needs, and >16 tasks produce valid scoped edges and overflow node", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const dupLanes = [
    { id: "ui", title: "UI", goal: "Build UI", tasks: [{ id: "end", title: "UI setup", needs: [], difficulty: "easy" }, { id: "wire", title: "UI wire", needs: ["end", "ghost"], difficulty: "easy" }] },
    { id: "api", title: "API", goal: "Build API", tasks: [{ id: "end", title: "API setup", needs: [], difficulty: "easy" }, { id: "wire", title: "API wire", needs: ["end", "missing"], difficulty: "easy" }] },
  ];
  const repDup = reportOf(buildEvents({ lanes: dupLanes }), { run: "r1" });
  const partsFlow = repDup.blocks.find((b) => b.kind === "flow" && b.title === "How the parts fit together");
  assert.ok(partsFlow, "expected 'How the parts fit together' flow");
  assertValidFlow(assert, partsFlow);

  // Verify API wire connects to API setup (same lane), NOT UI setup
  const apiSetup = partsFlow.nodes.find((n) => n.label.includes("API setup"));
  const apiWire = partsFlow.nodes.find((n) => n.label.includes("API wire"));
  const uiSetup = partsFlow.nodes.find((n) => n.label.includes("UI setup"));
  assert.ok(apiSetup && apiWire && uiSetup);
  assert.ok(partsFlow.edges.some((e) => e.from === apiSetup.id && e.to === apiWire.id), "API wire must depend on API setup");
  assert.ok(!partsFlow.edges.some((e) => e.from === uiSetup.id && e.to === apiWire.id), "API wire must not depend on UI setup");

  // >16 tasks: 22 tasks -> 15 task nodes + "and 7 more" (at most 16 nodes total)
  const bigTasks = Array.from({ length: 22 }, (_, i) => ({
    id: `t${i}`, title: `Task ${i}`, needs: i > 0 ? [`t${i - 1}`, "t21"] : [], difficulty: "easy",
  }));
  const repBig = reportOf(buildEvents({ lanes: [{ id: "big", title: "Big", goal: "Lots", tasks: bigTasks }] }), { run: "r2" });
  const bigFlow = repBig.blocks.find((b) => b.kind === "flow" && b.title === "How the parts fit together");
  assert.ok(bigFlow);
  assertValidFlow(assert, bigFlow);
  assert.ok(bigFlow.nodes.length <= 16, `expected <= 16 nodes (15 + overflow), got ${bigFlow.nodes.length}`);
  assert.ok(bigFlow.nodes.some((n) => /and 7 more/i.test(n.label)), "expected 'and 7 more' overflow node");
});

// P21: Seeded fuzz over random multi-lane task graphs with duplicate/weird/reserved ids and broken needs.
test("P21 seeded random task graphs always yield valid flows across all flow blocks", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const next = rng(21001);
  const pool = ["end", "123", "a-b", "t1", "t2", "日本語", ""];

  for (let trial = 0; trial < 20; trial++) {
    const laneCount = 1 + Math.floor(next() * 5);
    const lanes = Array.from({ length: laneCount }, (_, l) => {
      const taskCount = 1 + Math.floor(next() * 8);
      return {
        id: l === 0 ? "end" : `lane_${l}`,
        title: `Lane ${l}`,
        goal: `Goal ${l}`,
        tasks: Array.from({ length: taskCount }, (_, k) => ({
          id: pool[Math.floor(next() * pool.length)] + (next() < 0.5 ? k : ""),
          title: `Task ${l}-${k}`,
          needs: [pool[Math.floor(next() * pool.length)], "unknown_dep"],
          difficulty: "easy",
        })),
      };
    });
    const rep = reportOf(buildEvents({ lanes }), { run: `fuzz-${trial}` });
    for (const block of rep.blocks.filter((b) => b.kind === "flow")) {
      assertValidFlow(assert, block);
    }
  }
});
