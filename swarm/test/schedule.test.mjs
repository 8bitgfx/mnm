import assert from "node:assert/strict";
import { test } from "node:test";
import { createScheduler, globalCap, pickNext, prioritize } from "../mnm/schedule.mjs";

test("globalCap scales with active providers and lanes rather than a fixed magic cap", () => {
  assert.equal(globalCap({ workers: 3 }, { providers: 1, lanes: 4 }), 3);
  assert.equal(globalCap({ workers: 3 }, { providers: 2, lanes: 4 }), 6);
  assert.equal(globalCap({ workers: 3 }, { providers: 4, lanes: 4 }), 12);
  assert.equal(globalCap({ workers: 3 }, { providers: 4, lanes: 2 }), 6);
  assert.equal(globalCap({ workers: 3, globalWorkers: 5 }, { providers: 4, lanes: 4 }), 5);
  assert.equal(globalCap({ workers: 3, globalWorkers: 99 }, { providers: 4, lanes: 4 }), 32);
});

test("prioritize ranks critical-path and high fan-out tasks ahead of leaf tasks", () => {
  const tasks = [
    { id: "leaf", title: "Leaf", needs: [], difficulty: "easy", files: ["a.js"], instructions: "", model: "" },
    { id: "root", title: "Root", needs: [], difficulty: "medium", files: ["b.js"], instructions: "", model: "" },
    { id: "mid", title: "Mid", needs: ["root"], difficulty: "hard", files: ["c.js"], instructions: "", model: "" },
    { id: "end", title: "End", needs: ["mid"], difficulty: "hard", files: ["d.js"], instructions: "", model: "" },
  ];
  const out = prioritize(tasks);
  const byId = Object.fromEntries(out.map((t) => [t.id, t]));
  assert.ok(byId.root.priority > byId.leaf.priority, "root unblocks a chain so it must outrank an isolated leaf");
  assert.ok(byId.mid.priority > byId.end.priority, "mid unblocks end so it must outrank end");
  assert.equal(pickNext(out, () => true), out.findIndex((t) => t.id === "root"));
});

test("createScheduler enforces both per-lane and global caps and wakes highest priority first", () => {
  const pool = createScheduler({ perLane: 2, global: 3 });
  const started = [];
  const add = (name, lane, priority, orderIndex, ready = () => true) =>
    pool.enqueue({ lane, priority, orderIndex, ready, go: () => started.push(name) });

  add("a1-low", "A", 10, 0);
  add("a2-mid", "A", 20, 1);
  add("a3-high", "A", 99, 2); // blocked by per-lane cap (2)
  add("b1-high", "B", 80, 0); // takes the 3rd global slot
  add("b2-veryhigh", "B", 90, 1); // blocked by global cap (3)

  assert.deepEqual(started, ["a1-low", "a2-mid", "b1-high"]);
  pool.release("A");
  assert.deepEqual(started, ["a1-low", "a2-mid", "b1-high", "a3-high"]);
  pool.release("B");
  assert.deepEqual(started, ["a1-low", "a2-mid", "b1-high", "a3-high", "b2-veryhigh"]);
});
