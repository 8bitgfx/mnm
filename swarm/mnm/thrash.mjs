// Early failure detection for repair loops: spots repeated failures, A -> B -> A oscillation, and worsening streaks.

/**
 * Inspects a sequence of gate snapshots `[{ same, failCount }]` (oldest first, latest last).
 * Returns `{ stop: true, reason, kind }` when another repair round is likely to thrash, else `{ stop: false, reason: "", kind: null }`.
 */
export function detectLoop(history) {
  if (!Array.isArray(history) || history.length < 2) return { stop: false, reason: "", kind: null };
  const last = history.at(-1), prev = history.at(-2);
  // Two identical failures in a row (strictly non-empty).
  if (history.length >= 3 && last.same && last.same === prev.same && prev.same === history.at(-3).same) {
    return { stop: true, kind: "repeat", reason: "the last two repairs failed the exact same way" };
  }
  // Oscillation: current failure signature already appeared two or more rounds ago (e.g. A -> B -> A).
  if (last.same && history.slice(0, -2).some((h) => h.same === last.same)) {
    return { stop: true, kind: "oscillation", reason: "repair started oscillating back to an earlier failure" };
  }
  // Worsening streak: failing count strictly increased twice in a row, in the same checks. A build that works again, or tests
  // that no longer crash, show failures that nobody could see before: that is progress, though the number grows.
  if (history.length >= 3 && last.what === prev.what && prev.what === history.at(-3).what) {
    const a = history.at(-3).failCount, b = prev.failCount, c = last.failCount;
    if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c) && a > 0 && b > a && c > b) {
      return { stop: true, kind: "worsening", reason: `failures kept growing (${a} -> ${b} -> ${c})` };
    }
  }
  return { stop: false, reason: "", kind: null };
}

/**
 * What a gate looks like to detectLoop: how it failed, how many failures, and in which checks. No number when a check stopped
 * before its end or named nothing, because then nobody knows how many there are.
 */
export function snapshot(gate) {
  const bad = gate?.ok ? [] : (gate?.raw ?? gate?.results ?? []).filter((r) => !r?.ok && !r?.known);
  return { same: gate?.same, what: bad.map((r) => r.name).sort().join(), failCount: bad.some((r) => r.cut || !r.failing?.length) ? NaN : failCountOf(gate) };
}

/** Counts failing items in a gate result list for loop/worsening tracking. */
export function failCountOf(gate) {
  if (!gate || gate.ok) return 0;
  let total = 0;
  for (const r of gate.raw ?? gate.results ?? []) {
    if (r?.ok || r?.known) continue;
    total += Array.isArray(r?.failing) && r.failing.length ? r.failing.length : 1;
  }
  return total || 1;
}
