// Critical-path task ordering and capacity-aware worker scheduling across lanes.
import { order } from "./plan.mjs";

const DIFFICULTY = { hard: 3, medium: 2, easy: 1 };

/**
 * Total workers allowed to run at once across every lane in one run.
 * Adapts to available provider capacity (and explicit `config.globalWorkers` if set) instead of a fixed magic cap.
 */
export function globalCap(config = {}, { providers = 1, lanes = 1 } = {}) {
  const perLane = Math.max(1, Math.floor(Number(config.workers) || 3));
  if (Number.isInteger(config.globalWorkers) && config.globalWorkers >= 1) {
    return Math.min(32, config.globalWorkers);
  }
  // Scale with active providers and lanes rather than clamping multi-provider runs to a fixed number.
  const activeProviders = Math.max(1, Math.floor(Number(providers) || 1));
  const laneCount = Math.max(1, Math.floor(Number(lanes) || 1));
  return Math.min(32, Math.max(perLane, perLane * Math.min(laneCount, activeProviders)));
}

/**
 * Computes critical-path priority for each task in a dependency-ordered list.
 * Tasks with longer downstream dependency chains and more dependents score higher so bottlenecks start before leaves.
 */
export function prioritize(tasks) {
  const ordered = order(tasks);
  const byKey = new Map(ordered.map((t) => [t.key, t]));
  const children = new Map(ordered.map((t) => [t.key, []]));
  for (const t of ordered) {
    for (const dep of t.needs) {
      if (children.has(dep)) children.get(dep).push(t.key);
    }
  }
  const depthMemo = new Map(), seenDepth = new Set();
  const depthOf = (key) => {
    if (depthMemo.has(key)) return depthMemo.get(key);
    if (seenDepth.has(key)) return 0; // cycle guard
    seenDepth.add(key);
    const t = byKey.get(key), w = DIFFICULTY[t?.difficulty] ?? 2;
    const kids = children.get(key) ?? [];
    const d = w + (kids.length ? Math.max(...kids.map(depthOf)) : 0);
    depthMemo.set(key, d);
    return d;
  };
  const reachOf = (key) => {
    const visited = new Set(), stack = [...(children.get(key) ?? [])];
    while (stack.length) {
      const cur = stack.pop();
      if (visited.has(cur)) continue;
      visited.add(cur);
      for (const nxt of children.get(cur) ?? []) stack.push(nxt);
    }
    return visited.size;
  };
  return ordered.map((t, index) => {
    const depth = depthOf(t.key), fanOut = reachOf(t.key);
    return { ...t, priority: depth * 10 + fanOut, orderIndex: index };
  });
}

/**
 * Picks the next ready waiter with the highest critical-path priority (tie-breaking by original order).
 * Returns its index in `waiting`, or -1 when nothing can run yet.
 */
export function pickNext(waiting, canRun) {
  let best = -1;
  for (let i = 0; i < waiting.length; i++) {
    const w = waiting[i];
    if (!canRun(w)) continue;
    if (best < 0 || w.priority > waiting[best].priority || (w.priority === waiting[best].priority && w.orderIndex < waiting[best].orderIndex)) {
      best = i;
    }
  }
  return best;
}

/**
 * Creates a deterministic, replay-safe scheduler that enforces both a per-lane cap and a run-wide capacity cap,
 * always waking the ready task with the highest critical-path priority.
 */
export function createScheduler({ perLane, global }) {
  const laneFree = new Map();
  let runFree = Math.max(1, global), waiting = [];
  const leftFor = (lane) => {
    if (!laneFree.has(lane)) laneFree.set(lane, Math.max(1, perLane));
    return laneFree.get(lane);
  };
  const drain = () => {
    while (runFree > 0) {
      const idx = pickNext(waiting, (w) => leftFor(w.lane) > 0 && w.ready());
      if (idx < 0) break;
      const [w] = waiting.splice(idx, 1);
      laneFree.set(w.lane, leftFor(w.lane) - 1);
      runFree--;
      w.go();
    }
  };
  return {
    enqueue(entry) {
      waiting.push(entry);
      drain();
    },
    release(lane) {
      laneFree.set(lane, leftFor(lane) + 1);
      runFree++;
      drain();
    },
    stats: () => ({ runFree, waiting: waiting.length }),
  };
}
