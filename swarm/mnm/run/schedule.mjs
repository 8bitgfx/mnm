// Critical-path task ordering and capacity-aware worker scheduling across lanes.
import { order } from "./plan.mjs";

const DIFFICULTY = { hard: 3, medium: 2, easy: 1 };

const LOW = 25; // percent of a limit left, under which it is spent carefully

/**
 * True when every AI in `models` (as readModels lists them) is running out: under a quarter left, with more of the time
 * than that still to go. One that reports no limit has room.
 */
export const shortOfQuota = (models) => models.length > 0 && models.every(({ quota: q }) => q && q.left < LOW && q.left < (q.ahead ?? 100));

/**
 * Workers allowed at once across every part of one run: what `workers` promises, that many for each part. When quota is
 * short, only that many for each provider, so that a limit reached halfway cuts off fewer of them. `globalWorkers` wins.
 */
export function globalCap(config = {}, { providers = 1, lanes = 1, short = false } = {}) {
  const whole = (n, other) => Math.max(1, Math.floor(Number(n) || other));
  if (Number.isInteger(config.globalWorkers) && config.globalWorkers >= 1) return Math.min(32, config.globalWorkers);
  const parts = whole(lanes, 1);
  return Math.min(32, whole(config.workers, 3) * (short ? Math.min(parts, whole(providers, 1)) : parts));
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
 * It never waits for nothing: when no job of a lane is at work or still to come (`expect`, `over`) and none that waits is ready, all of those get `stuck()` instead of `go()`. That should
 * never happen, but a run that hangs tells nobody. Such a job counts as at work, without a worker, until `over`.
 */
export function createScheduler({ perLane, global }) {
  const laneFree = new Map();
  let runFree = Math.max(1, global), waiting = [];
  const leftFor = (lane) => {
    if (!laneFree.has(lane)) laneFree.set(lane, Math.max(1, perLane));
    return laneFree.get(lane);
  };
  const live = new Map(), add = (lane, n) => live.set(lane, (live.get(lane) ?? 0) + n); // jobs of a lane that are at work or announced
  const drain = () => {
    while (runFree > 0) {
      const idx = pickNext(waiting, (w) => leftFor(w.lane) > 0 && w.ready());
      if (idx < 0) break;
      const [w] = waiting.splice(idx, 1);
      laneFree.set(w.lane, leftFor(w.lane) - 1);
      runFree--;
      w.go();
    }
    for (const lane of new Set(waiting.filter((w) => w.stuck).map((w) => w.lane))) {
      const all = waiting.filter((w) => w.lane === lane);
      if (live.get(lane) > all.length || all.some((w) => w.ready())) continue;
      waiting = waiting.filter((w) => w.lane !== lane);
      for (const w of all) w.stuck?.();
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
    /** `n` jobs of this lane will come. They count as alive until `over`. */
    expect: (lane, n) => add(lane, n),
    /** So many jobs are over, or (below 0) go on after waiting for others. Whatever needed them may be ready now. */
    over(lane, n = 1) { add(lane, -n); drain(); },
    stats: () => ({ runFree, waiting: waiting.length }),
  };
}
