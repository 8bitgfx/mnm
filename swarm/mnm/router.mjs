// Picks models. Code ranks every allowed model; an AI may then choose, but only from the shortlist.
import { withLevel } from "./config.mjs";
import { LADDER, METRICS, NEEDS, SPEED, benchmarksFor, costOf, costUnit, evidence, groupUnit } from "./benchmarks.mjs";

/**
 * What counts for each kind of work. `quick`, `search` and `tests` are work of their own, done by a model from the managers'
 * list. Twice the price costs a model a sixth of `cost`, so a better model wins wherever the difference is a real one.
 */
const WEIGHTS = {
  council: { quality: 0.92, speed: 0.04, cost: 0.04 },
  wildcard: { quality: 0.85, speed: 0.08, cost: 0.07 }, // one bold idea, tried once
  manager: { quality: 0.75, speed: 0.1, cost: 0.15 },
  quick: { quality: 0.4, speed: 0.3, cost: 0.3 }, // the Dispatcher: one look and one word
  search: { quality: 0.7, speed: 0.12, cost: 0.18 }, // the Scout. He reads a lot, so a worker does it, and the Lead checks what he brings
  tests: { quality: 0.7, speed: 0.1, cost: 0.2 }, // writes a lot, but a wrong test costs a ruling and a round of checks
  plain: { quality: 0.5, speed: 0.2, cost: 0.3 }, // the Explainer, when no local model is on
  "worker/easy": { quality: 0.4, speed: 0.2, cost: 0.4 },
  "worker/medium": { quality: 0.45, speed: 0.2, cost: 0.35 },
  "worker/hard": { quality: 0.8, speed: 0.08, cost: 0.12 },
};
const TIE = { score: 0.96, quality: 0.05 }; // as good, and closer than this? That is noise, and then the cheaper one does it
const PRIOR_JOBS = 5; // our own record outweighs the public benchmarks after about this many jobs

const glob = (p) => new RegExp("^" + p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", "i");
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const mean = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
const weighted = (pairs) => pairs.reduce((a, [w, x]) => a + w * x, 0) / pairs.reduce((a, [w]) => a + w, 0);
const clamp = (x) => Math.min(1, Math.max(0, x));
const needOf = (role, difficulty) => (role === "worker" ? `worker/${difficulty}` : role);

/** `up`: when the level isn't there, take the next higher one instead of the next lower. */
export function pickEffort(available, wanted, stepDown = 0, up = false) {
  const have = LADDER.filter((e) => available.includes(e));
  if (!have.length) return null;
  if (up) return have.find((e) => LADDER.indexOf(e) >= LADDER.indexOf(wanted)) ?? have.at(-1);
  const target = Math.max(0, LADDER.indexOf(wanted) - stepDown);
  return have.filter((e) => LADDER.indexOf(e) <= target).pop() ?? have[0];
}

/** The level of a building job in `need`, or null when it isn't one. Building stays building, also when a manager's model does it. */
const building = (need) => (need.startsWith("worker/") ? need.slice(7) : null);

/**
 * Our own record of a model for one kind of work, whichever account it ran on: { own, count }. `own` is what is shown, or null.
 * `count` is what is reckoned with: whoever can do a harder job can do an easier one, and what fails at an easy one won't do
 * better at a hard one, so those count half.
 */
function ownRecord(record, model, kind) {
  const steps = ["easy", "medium", "hard"], at = steps.indexOf(kind), own = { n: 0, passed: 0, seconds: [] }, count = { n: 0, passed: 0 };
  for (const [key, r] of Object.entries(record)) {
    const [id, level] = key.split("|"), k = steps.indexOf(level);
    if (id.slice(id.indexOf(":") + 1) !== model) continue;
    if (level === kind) { own.n += r.n; own.passed += r.passed; own.seconds.push(...r.seconds); }
    else if (at >= 0 && k > at) { count.n += r.passed / 2; count.passed += r.passed / 2; }
    else if (at >= 0 && k >= 0) count.n += (r.n - r.passed) / 2;
  }
  return { own: own.n ? own : null, count: { n: count.n + own.n, passed: count.passed + own.passed } };
}

/** Reviewers have a list of models of their own, but think and spend like the rest of the council, and so does the Wildcard; the Explainer like the workers. */
export const kindOf = (role) => ({ reviewer: "council", wildcard: "council", explainer: "worker" })[role] ?? role;

/**
 * Every model this role may use now, best first. Each carries the numbers behind its rank.
 * `aa` is the merged benchmark data from loadBenchmarks(). `need` picks which benchmarks count (see NEEDS in
 * benchmarks.mjs): it defaults to the role, and "quick", "search", "tests" and "plain" are for the Dispatcher, the Scout, the harsh test writer and the Explainer.
 */
export function rank({ role, difficulty = "medium", need, models, config, aa = {}, record = {}, avoidFamilies = [], exclude = [] }) {
  // Nobody picked for the Wildcard? Then it is somebody of the council.
  const names = config.roles[role === "wildcard" && !config.roles.wildcard?.length ? "council" : role], allow = names.map(glob), asked = role;
  role = kindOf(role);
  const floor = config.quotaFloor[role];
  need ??= asked === "wildcard" ? asked : needOf(role, difficulty);
  const w = WEIGHTS[need];
  const { effort } = withLevel(config, "high"); // nobody has picked a level yet
  const level = building(need), wanted = level ? effort.worker[level] : role === "worker" ? effort.worker[difficulty] : effort[role];
  // Passing building jobs says nothing about judging work. Whoever judges is measured by how often a second reviewer agreed.
  const book = level ?? (need === "council" ? "review" : null);
  const usual = median(Object.entries(record).filter(([k]) => k.endsWith(`|${level}`)).flatMap(([, r]) => r.seconds)); // how long such a job takes anybody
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
  const not = exclude.map((id) => id.slice(id.indexOf(":") + 1)); // whoever failed would fail on another account too
  const listed = usable.filter((m) => m.order >= 0);
  const able = (listed.length || !only.length ? listed : usable.map((m) => ({ ...m, order: 0 }))).filter((m) => !not.includes(m.model));
  const full = able.filter((m) => !m.quota || m.quota.left >= floor);
  const rows = full.length || !only.length ? full : able.filter((m) => m.quota.left > 0);
  // Searching and trying things out writes none of the project's code. Where no worker model is switched on or free, a manager's does it, so a setup with one big model works too.
  if (!rows.length && asked === "worker" && (need === "search" || config.mode === "plan")) {
    return rank({ role: "manager", difficulty, need, models, config: { ...config, effort: { ...effort, manager: wanted } }, aa, record, avoidFamilies, exclude });
  }
  for (const r of rows) {
    // A free model that lacks the level thinks longer instead of shorter: that costs nothing, and a job that comes back does.
    r.effort = r.free ? pickEffort(r.efforts, wanted, 0, true) : pickEffort(r.efforts, wanted, r.quota && r.quota.left < floor * 2 ? 1 : 0);
    Object.assign(r, book ? ownRecord(record, r.model, book) : { own: null, count: { n: 0, passed: 0 } });
    r.role = role;
    r.need = need;
    r.aa = benchmarksFor(aa, r.model, r.effort); // the listing for the reasoning level we will actually use
    r.ev = evidence(aa, r.aa, need);
    r.evidence = [...r.ev.items].sort((a, b) => b.w - a.w).slice(0, 3);
    r.coverage = r.ev.coverage;
  }
  // A measure only some were tested on would count for or against those alone. Whoever lacks it gets what the others have on average.
  const others = {};
  for (const r of rows.filter((r, i) => rows.findIndex((x) => x.model === r.model) === i)) for (const i of r.ev.items) (others[i.metric] ??= []).push(i.n);
  for (const r of rows) {
    const { ev } = r;
    const q = ev.q == null ? null : weighted(Object.entries(others).map(([metric, xs]) => [NEEDS[need][metric], ev.items.find((i) => i.metric === metric)?.n ?? mean(xs)]));
    // With no benchmark data, trust the order the user listed the models in, and be careful with free ones.
    const listed = r.free || r.local ? 0.5 : 0.9 - 0.1 * Math.min(5, r.order);
    const trust = Math.min(1, ev.coverage / 0.6); // thin evidence counts for less
    const prior = q == null ? listed : trust * q + (1 - trust) * listed;
    const jobs = PRIOR_JOBS * (0.5 + 0.5 * trust);
    const quality = ((prior * jobs) + r.count.passed) / (jobs + r.count.n);
    const fast = groupUnit(aa, r.aa, SPEED);
    // Ours against what such a job usually takes here: twice as fast is worth as much as twice the tokens a second.
    const speed = clamp((fast ?? 0.5) + (r.own?.seconds.length >= 3 ? 0.3 * Math.log2(usual / median(r.own.seconds)) : 0));
    const cheap = r.free || r.local ? 1 : costUnit(aa, r.aa) ?? 0.5;
    // Behind pace, and less than half left? Lean on someone else. Before that a busy hour is no reason to take a worse or dearer one.
    const pace = r.quota?.ahead ? clamp(r.quota.left / Math.min(50, r.quota.ahead)) : 1;
    const avoid = avoidFamilies.includes(r.family);
    r.score = (w.quality * quality + w.speed * speed + w.cost * cheap) * (0.5 + 0.5 * pace) * (avoid ? 0.6 : 1);
    // Free and fast is not a reason to trust a model with hard work. Quality data or three passed jobs is.
    if ((r.free || r.local) && q == null && level === "hard" && (r.own?.passed ?? 0) < 3) r.score *= 0.6;
    // Work that comes back is paid for twice, so free is no bargain when most of it does.
    if (level && r.count.n >= 3) r.score *= clamp(0.4 + r.count.passed / r.count.n);
    r.parts = { quality, speed, cheap, fast, pace };
    r.usd = costOf(r.aa);
    r.why = why(r, ev, avoid);
  }
  rows.sort((a, b) => b.score - a.score || (b.quota?.left ?? 50) - (a.quota?.left ?? 50) || a.order - b.order);
  if (need !== "council" && rows.length) {
    const usd = (r) => (r.free || r.local ? 0 : r.usd ?? Infinity);
    const best = rows.filter((r) => r.score >= rows[0].score * TIE.score && r.parts.quality >= rows[0].parts.quality - TIE.quality).reduce((a, r) => (usd(r) < usd(a) ? r : a));
    rows.unshift(...rows.splice(rows.indexOf(best), 1));
  }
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
  else if (r.usd != null) f.push(`${p.cheap >= 0.7 ? "cheap" : p.cheap <= 0.3 ? "costly" : "mid-priced"} at about $${r.usd.toFixed(2)} a task`);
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
      r.local ? "free, runs on the user's computer" : r.free ? "free" : !council && r.usd != null ? `about ${METRICS.costTask.fmt(r.usd)}` : null,
      r.quota ? `${Math.round(r.quota.left)}% quota left` : "quota unknown",
      r.own ? `passed ${r.own.passed} of ${r.own.n} of our jobs` : "untried here"];
    return `- ${r.id}: ${f.filter(Boolean).join(", ")}`;
  }).join("\n");
}

/**
 * Use the AI's choice if it is on the shortlist, otherwise the code's. With few models everybody is on it, and the planner
 * chose before the first job came back. So one that is clearly worse by now isn't taken.
 */
export function choose(rows, wanted, n = 4) {
  const r = rows.slice(0, n).find((x) => x.id === wanted && x.score >= rows[0].score * 0.75) ?? rows[0];
  if (!r) return null;
  const options = r.effortId && r.effort ? { options: [{ id: r.effortId, value: r.effort }] } : {};
  return { id: r.id, family: r.family, effort: r.effort, honoured: r.id === wanted, model: { instanceId: r.instanceId, model: r.model, ...options } };
}
