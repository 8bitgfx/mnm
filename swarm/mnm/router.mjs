// Picks models. Code ranks every allowed model; an AI may then choose, but only from the shortlist.
import { withLevel } from "./config.mjs";
import { LADDER, METRICS, SPEED, benchmarksFor, costUnit, evidence, groupUnit } from "./benchmarks.mjs";

/** What counts for each kind of work. `quick`, `search` and `tests` are work of their own, done by a model from the managers' list. */
const WEIGHTS = {
  council: { quality: 0.9, speed: 0.05, cost: 0.05 },
  manager: { quality: 0.6, speed: 0.15, cost: 0.25 },
  quick: { quality: 0.25, speed: 0.35, cost: 0.4 }, // the Dispatcher: one look and one word
  search: { quality: 0.5, speed: 0.2, cost: 0.3 }, // the Scout
  tests: { quality: 0.5, speed: 0.15, cost: 0.35 }, // writes a lot, and the Judge catches a wrong test
  "worker/easy": { quality: 0.3, speed: 0.3, cost: 0.4 },
  "worker/medium": { quality: 0.45, speed: 0.25, cost: 0.3 },
  "worker/hard": { quality: 0.75, speed: 0.1, cost: 0.15 },
};
const PRIOR_JOBS = 5; // our own record outweighs the public benchmarks after about this many jobs

const glob = (p) => new RegExp("^" + p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", "i");
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const clamp = (x) => Math.min(1, Math.max(0, x));
const needOf = (role, difficulty) => (role === "worker" ? `worker/${difficulty}` : role);

export function pickEffort(available, wanted, stepDown = 0) {
  const have = LADDER.filter((e) => available.includes(e));
  if (!have.length) return null;
  const target = Math.max(0, LADDER.indexOf(wanted) - stepDown);
  return have.filter((e) => LADDER.indexOf(e) <= target).pop() ?? have[0];
}

/** Reviewers have a list of models of their own, but think and spend like the rest of the council; so does the Explainer, like the workers. */
export const kindOf = (role) => ({ reviewer: "council", explainer: "worker" })[role] ?? role;

/**
 * Every model this role may use now, best first. Each carries the numbers behind its rank.
 * `aa` is the merged benchmark data from loadBenchmarks(). `need` picks which benchmarks count (see NEEDS in
 * benchmarks.mjs): it defaults to the role, and "quick", "search" and "tests" are for the Dispatcher, the Scout and the harsh test writer.
 */
export function rank({ role, difficulty = "medium", need, models, config, aa = {}, record = {}, avoidFamilies = [], exclude = [] }) {
  const names = config.roles[role], allow = names.map(glob);
  role = kindOf(role);
  const floor = config.quotaFloor[role];
  need ??= needOf(role, difficulty);
  const w = WEIGHTS[need];
  const { effort } = withLevel(config, "high"); // nobody has picked a level yet
  const wanted = role === "worker" ? effort.worker[difficulty] : effort[role];
  // Models the user picked by hand for this run. They win over the role lists: one that no role lists may do any job,
  // and a role left with none may use them all.
  const only = (config.only ?? []).map(glob), off = (config.off ?? []).map(glob);
  const on = (list, m) => list.findIndex((re) => re.test(m.model) || re.test(m.id)); // its place in the list, or -1
  const usable = models
    .filter((m) => config.providers[m.instanceId] !== false && (config.freeModels || !m.free || only.length) && on(off, m) < 0)
    .filter((m) => !only.length || on(only, m) >= 0).map((m) => {
      // "*deepseek*" was never meant for a small one on the user's own computer: that has to be named.
      const order = on(m.local ? allow.map((re, i) => (names[i].startsWith("*") ? /^$/ : re)) : allow, m), anywhere = only.length && !Object.values(config.roles).some((r) => on(r.map(glob), m) >= 0);
      return { ...m, order: order < 0 && anywhere ? allow.length : order };
    });
  const listed = usable.filter((m) => m.order >= 0);
  const able = (listed.length || !only.length ? listed : usable.map((m) => ({ ...m, order: 0 }))).filter((m) => !exclude.includes(m.id));
  const full = able.filter((m) => !m.quota || m.quota.left >= floor);
  const rows = full.length || !only.length ? full : able.filter((m) => m.quota.left > 0);
  for (const r of rows) {
    r.effort = pickEffort(r.efforts, wanted, r.quota && r.quota.left < floor * 2 ? 1 : 0);
    // Passing building jobs says nothing about judging work. Whoever judges is measured by how often a second reviewer agreed.
    r.own = record[`${r.id}|${role === "worker" || difficulty === "hard" ? difficulty : "review"}`] ?? null;
    r.role = role;
    r.need = need;
    r.aa = benchmarksFor(aa, r.model, r.effort); // the listing for the reasoning level we will actually use
    const ev = evidence(aa, r.aa, need);
    r.evidence = [...ev.items].sort((a, b) => b.w - a.w).slice(0, 3);
    r.coverage = ev.coverage;
    // With no benchmark data, trust the order the user listed the models in, and be careful with free ones.
    const listed = r.free || r.local ? 0.5 : 0.9 - 0.1 * Math.min(5, r.order);
    const trust = Math.min(1, ev.coverage / 0.6); // thin evidence counts for less
    const prior = ev.q == null ? listed : trust * ev.q + (1 - trust) * listed;
    const jobs = PRIOR_JOBS * (0.5 + 0.5 * trust);
    const quality = ((prior * jobs) + (r.own?.passed ?? 0)) / (jobs + (r.own?.n ?? 0));
    const fast = groupUnit(aa, r.aa, SPEED);
    const speed = r.own?.seconds.length >= 3 ? clamp(120 / median(r.own.seconds)) : fast ?? 0.5;
    const cheap = r.free || r.local ? 1 : costUnit(aa, r.aa) ?? 0.5;
    // Behind pace for the week? Lean on someone else.
    const pace = r.quota?.ahead ? clamp(r.quota.left / r.quota.ahead) : 1;
    const avoid = avoidFamilies.includes(r.family);
    r.score = (w.quality * quality + w.speed * speed + w.cost * cheap) * (0.5 + 0.5 * pace) * (avoid ? 0.6 : 1);
    // Free and fast is not a reason to trust a model with hard work. Quality data or three passed jobs is.
    if ((r.free || r.local) && ev.q == null && need === "worker/hard" && (r.own?.passed ?? 0) < 3) r.score *= 0.6;
    // Work that comes back is paid for twice, so free is no bargain when most of it does.
    if (role === "worker" && r.own?.n >= 3) r.score *= clamp(0.4 + r.own.passed / r.own.n);
    r.parts = { quality, speed, cheap, fast, pace };
    r.why = why(r, ev, avoid);
  }
  rows.sort((a, b) => b.score - a.score || (b.quota?.left ?? 50) - (a.quota?.left ?? 50) || a.order - b.order);
  // The same model on two providers is one choice: the better-placed provider.
  return rows.filter((r, i) => rows.findIndex((x) => x.model === r.model) === i);
}

/** One plain sentence on why this model sits where it does. */
function why(r, ev, avoid) {
  const f = [], p = r.parts;
  const strong = ev.items.filter((i) => i.n >= 0.6).sort((a, b) => b.w * b.n - a.w * a.n).slice(0, 2);
  const weak = ev.items.filter((i) => i.n < 0.3).sort((a, b) => b.w - a.w).slice(0, 1);
  if (strong.length) f.push(`strong on ${strong.map((i) => i.text).join(" and ")}`);
  if (weak.length) f.push(`weak on ${weak[0].text}`);
  if (!ev.items.length) f.push(r.aa ? "no benchmark covers this job, placed by your list order" : "no benchmark data, placed by your list order");
  else if (ev.coverage < 0.4) f.push("thin evidence, so your list order counts too");
  if (p.fast != null && p.fast >= 0.7) f.push("fast");
  else if (p.fast != null && p.fast <= 0.3) f.push("slow");
  if (r.local) f.push("on your own computer, so free");
  else if (r.free) f.push("free");
  else if (r.aa?.m?.costTask != null) f.push(`${p.cheap >= 0.7 ? "cheap" : p.cheap <= 0.3 ? "costly" : "mid-priced"} at $${r.aa.m.costTask.toFixed(2)} a task`);
  if (r.own?.n) f.push(`passed ${r.own.passed} of ${r.own.n} of our jobs`);
  if (r.quota) f.push(p.pace < 0.8 ? `${Math.round(r.quota.left)}% quota left, behind pace, so used less` : `${Math.round(r.quota.left)}% quota left`);
  if (avoid) f.push("same maker as the other side, ranked down");
  return f.join("; ");
}

/** The table an AI sees when it picks: the few numbers that mattered for the role, named. */
export function menu(rows, n = 4) {
  return rows.slice(0, n).map((r, i) => {
    const m = r.aa?.m ?? {}, worker = r.role === "worker", council = r.role === "council";
    const f = [i === 0 ? "code's pick" : null,
      ...(r.evidence?.length ? r.evidence.slice(0, worker ? 2 : 3).map((e) => e.text) : ["no benchmark data"]),
      !council && m.tps != null ? METRICS.tps.fmt(m.tps) : null,
      r.local ? "free, runs on the user's computer" : r.free ? "free" : !council && m.costTask != null ? METRICS.costTask.fmt(m.costTask) : null,
      r.quota ? `${Math.round(r.quota.left)}% quota left` : "quota unknown",
      r.own ? `passed ${r.own.passed} of ${r.own.n} of our jobs` : "untried here"];
    return `- ${r.id}: ${f.filter(Boolean).join(", ")}`;
  }).join("\n");
}

/** Use the AI's choice if it is on the shortlist, otherwise the code's. */
export function choose(rows, wanted, n = 4) {
  const r = rows.slice(0, n).find((x) => x.id === wanted) ?? rows[0];
  if (!r) return null;
  const options = r.effortId && r.effort ? { options: [{ id: r.effortId, value: r.effort }] } : {};
  return { id: r.id, family: r.family, effort: r.effort, honoured: r.id === wanted, model: { instanceId: r.instanceId, model: r.model, ...options } };
}
