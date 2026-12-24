import assert from "node:assert/strict";
import { test } from "node:test";
import { createScheduler, globalCap, pickNext, prioritize, shortOfQuota } from "../mnm/run/schedule.mjs";

test("globalCap gives every part its workers, also with one provider", () => {
  assert.equal(globalCap({ workers: 3 }, { providers: 1, lanes: 1 }), 3);
  assert.equal(globalCap({ workers: 3 }, { providers: 1, lanes: 4 }), 12);
  assert.equal(globalCap({ workers: 3 }, { providers: 4, lanes: 2 }), 6);
  assert.equal(globalCap({ workers: 12 }, { providers: 1, lanes: 4 }), 32);
});

test("globalCap holds back when quota is short, and globalWorkers wins over both", () => {
  assert.equal(globalCap({ workers: 3 }, { providers: 1, lanes: 4, short: true }), 3);
  assert.equal(globalCap({ workers: 3 }, { providers: 2, lanes: 4, short: true }), 6);
  assert.equal(globalCap({ workers: 3 }, { providers: 4, lanes: 2, short: true }), 6);
  assert.equal(globalCap({ workers: 3, globalWorkers: 5 }, { providers: 4, lanes: 4, short: true }), 5);
  assert.equal(globalCap({ workers: 3, globalWorkers: 99 }, { providers: 4, lanes: 4 }), 32);
});

test("shortOfQuota only when every AI is running out well before its limit starts over", () => {
  const ai = (left, ahead = null) => ({ quota: { left, ahead } });
  assert.equal(shortOfQuota([ai(10), ai(20, 60)]), true);
  assert.equal(shortOfQuota([ai(10), ai(80)]), false); // one has room
  assert.equal(shortOfQuota([ai(10), { quota: null }]), false); // no limit reported
  assert.equal(shortOfQuota([ai(10, 5)]), false); // starts over before that is used up
  assert.equal(shortOfQuota([]), false);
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

test("jobs that wait for each other end as stuck instead of waiting for ever, and nobody is stuck while another job may still help", () => {
  const pool = createScheduler({ perLane: 1, global: 1 }), said = [], done = new Set();
  const add = (name, needs, lane = "A") => pool.enqueue({ lane, priority: 1, orderIndex: 0, ready: () => needs.every((n) => done.has(n)), go: () => said.push(`${name} goes`), stuck: () => said.push(`${name} stuck`) });
  pool.expect("A", 3); pool.expect("B", 1);
  add("x", ["y"]); add("y", ["x"]); assert.deepEqual(said, [], "one is still to come");
  add("a", []); add("b", [], "B"); assert.deepEqual(said, ["a goes"], "b only waits for a free worker");
  pool.release("A"); done.add("a"); pool.over("A");
  assert.deepEqual(said, ["a goes", "b goes", "x stuck", "y stuck"]);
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
