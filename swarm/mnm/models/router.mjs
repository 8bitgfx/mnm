// Picks models. Code ranks every allowed model; an AI may then choose, but only from the shortlist.
import { speedCap, SPEEDS, withLevel } from "../basics/config.mjs";
import { FOCUS, LADDER, measuresFor, METRICS, SPEED, benchmarksFor, costOf, costUnit, enough, evidence, groupUnit } from "./benchmarks.mjs";

/**
 * What counts for each kind of work. `quick`, `search` and `tests` are work of their own, done by a model from the strong workers' (`manager` in the settings)
 * list. Twice the price costs a model a sixth of `cost`, so a better model wins wherever the difference is a real one.
 */
const WEIGHTS = {
  council: { quality: 0.92, speed: 0.04, cost: 0.04 },
  wildcard: { quality: 0.85, speed: 0.08, cost: 0.07 }, // one bold idea, tried once
  manager: { quality: 0.65, speed: 0.15, cost: 0.2 }, // the strong pool: mostly routine, so the frontier only where it is clearly better
  quick: { quality: 0.4, speed: 0.3, cost: 0.3 }, // the Dispatcher: one look and one word
  search: { quality: 0.55, speed: 0.2, cost: 0.25 }, // a Helper looking for what exists. That reads a lot, so a worker does it, and the Lead checks what comes back
  tests: { quality: 0.6, speed: 0.15, cost: 0.25 }, // writes a lot, but a wrong test costs a ruling and a round of checks
  plain: { quality: 0.5, speed: 0.2, cost: 0.3 }, // the Explainer, when no local model is on
  "worker/easy": { quality: 0.4, speed: 0.2, cost: 0.4 },
  "worker/medium": { quality: 0.45, speed: 0.2, cost: 0.35 },
  "worker/hard": { quality: 0.7, speed: 0.12, cost: 0.18 }, // a try that fails goes to a stronger one anyway
};
/**
 * How much of its score a model has to keep to think less than the level says. Judging keeps nearly all of it. Work that the checks
 * catch may lose a little more: what fails goes to another model, at the full level.
 */
const KEEP_LATE = 0.8; // for a model that runs out of time at its level: work that is a little worse beats work that isn't there
const KEEP = { council: 0.95, wildcard: 0.9, tests: 0.9, "worker/hard": 0.9 }, KEEP_REST = 0.85;
/** How many models an AI gets to choose from. */
export const TOP = 5;
/**
 * What an AI said a job needs, made safe: smart, fast and cheap from 1 to 5, where 3 changes nothing, and at most three things of
 * FOCUS it hangs on. Null when that says nothing.
 */
export function weighOf(x) {
  if (!x || typeof x !== "object") return null;
  const n = (v) => (Number.isFinite(v) ? Math.min(5, Math.max(1, v)) : 3);
  const w = { smart: n(x.smart), fast: n(x.fast), cheap: n(x.cheap), focus: [...new Set(Array.isArray(x.focus) ? x.focus : [])].filter((f) => Object.hasOwn(FOCUS, f)).slice(0, 3) };
  return w.smart === 3 && w.fast === 3 && w.cheap === 3 && !w.focus.length ? null : w;
}
/** The weights of a kind of work, shifted to what this job needs. Whoever judges is always picked by strength: there only the focus counts. */
export function weightsFor(need, weigh) {
  const w = WEIGHTS[need];
  if (!weigh || need === "council" || need === "wildcard") return w;
  const raw = { quality: w.quality * weigh.smart, speed: w.speed * weigh.fast, cost: w.cost * weigh.cheap }, all = raw.quality + raw.speed + raw.cost;
  return { quality: raw.quality / all, speed: raw.speed / all, cost: raw.cost / all };
}

/**
 * `room`: how much the quota left on a model's account counts, so the account with more left does more of the work.
 * `spread`: how much a model already busy in this run is ranked down, so one run doesn't put everything on one model
 * (half as much for another model of the same maker). The council gets the best: little of either counts there.
 */
const SHARE = {
  council: { room: 0.05, spread: 0 },
  wildcard: { room: 0.1, spread: 0 },
  manager: { room: 0.3, spread: 0.15 },
  quick: { room: 0.3, spread: 0.15 },
  search: { room: 0.3, spread: 0.2 },
  tests: { room: 0.3, spread: 0.2 },
  plain: { room: 0.3, spread: 0.1 },
  "worker/easy": { room: 0.3, spread: 0.25 },
  "worker/medium": { room: 0.3, spread: 0.2 },
  "worker/hard": { room: 0.1, spread: 0.1 },
};
/** What a role is for, in a few words, for the one line that says why a model was picked. */
const AIM = {
  council: "judging, so strength counts most",
  manager: "routine work for a strong model, so price and speed count too",
  quick: "one quick look, so cheap and fast wins",
  search: "a lot of reading, so cheap and fast counts",
  tests: "tests must be right, but price counts too",
  plain: "plain words, so cheap and fast wins",
  "worker/easy": "easy work, so cheap and fast wins",
  "worker/medium": "medium work, so price counts as much as strength",
  "worker/hard": "hard work, so strength counts most",
};
const TIE = { score: 0.96, quality: 0.05 }; // as good, and closer than this? That is noise, and then the cheaper one does it
const NEAR = { score: 0.7, quality: 0.1 }; // as good or nearly, so it takes the place of a model that runs out of time. It may cost more: 45 minutes for nothing are dearer
const PRIOR_JOBS = 5;

/** "claude-opus-5-5" as { line: "claude-opus-#", version: [5, 5] }, so that a newer one of the same line is known as such. */
const lineOf = (name) => { let version = []; return { line: name.toLowerCase().replace(/\d+(?:[-.]\d+)*/, (v) => { version = v.split(/[-.]/).map(Number); return "#"; }), version }; };
/** `pattern` "claude-opus-5-5+" means that version or a newer one: a list with exact names never gets to a model that came out after it. */
function newer(pattern) {
  const least = lineOf(pattern.slice(0, -1));
  return { test(name) {
    const { line, version } = lineOf(name);
    if (`${line}-#` === least.line) return true; // an alias without a version is the newest one
    if (line !== least.line) return false;
    const at = least.version.findIndex((v, i) => v !== (version[i] ?? 0));
    return at < 0 || (version[at] ?? 0) > least.version[at];
  } };
}
const glob = (p) => (p.endsWith("+") ? newer(p) : new RegExp("^" + p.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$", "i"));
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const mean = (xs) => xs.reduce((a, x) => a + x, 0) / xs.length;
const weighted = (pairs) => pairs.reduce((a, [w, x]) => a + w * x, 0) / pairs.reduce((a, [w]) => a + w, 0);
const clamp = (x) => Math.min(1, Math.max(0, x));
const needOf = (role, difficulty) => (role === "worker" ? `worker/${difficulty}` : role);

/**
 * Picks which role tier should execute a build task. How hard it thinks follows from `need` and the model (rank).
 * - Tiny, well-scoped `easy` tasks (1-2 explicit files) go to cheap/fast workers.
 * - Everything else goes directly to frontier/manager models.
 * - A second try thinks at the full level (`full`). Not after one that ran out of time (`late`): more thinking takes longer still,
 *   so then it is no higher than that try's level (`effort`).
 */
export function routeWorker(difficulty = "medium", files = [], round = 0, late = false, effort = null) {
  const count = Array.isArray(files) ? files.filter((f) => typeof f === "string" && f.trim()).length : 0;
  if (round > 0) return { role: "manager", need: "worker/hard", full: !late || (effort ? { atMost: effort } : false), tiny: false };
  if (difficulty === "easy" && count > 0 && count <= 2) {
    return { role: "worker", need: "worker/easy", full: false, tiny: true };
  }
  return { role: "manager", need: difficulty === "hard" ? "worker/hard" : "worker/medium", full: false, tiny: false };
}

/** Wilson score interval bounds for Bernoulli success rate (default z=1.645 -> 90% two-sided / 95% one-sided). */
export function wilsonBounds(passed, n, z = 1.645) {
  if (!(n > 0)) return { low: 0, high: 1 };
  const p = clamp(passed / n), z2 = z * z, denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / denom;
  return { low: clamp(center - margin), high: clamp(center + margin) };
}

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
 * better at a hard one, so adjacent levels contribute gently and decay as direct evidence at this difficulty grows.
 */
function ownRecord(record, model, kind) {
  const steps = ["easy", "medium", "hard"], at = steps.indexOf(kind), own = { n: 0, passed: 0, seconds: [], levels: {} }, borrowed = { n: 0, passed: 0 };
  for (const [key, r] of Object.entries(record)) {
    const [id, level] = key.split("|"), k = steps.indexOf(level);
    if (id.slice(id.indexOf(":") + 1) !== model) continue;
    if (level === kind) {
      own.n += r.n; own.passed += r.passed; own.seconds.push(...r.seconds);
      for (const [at, l] of Object.entries(r.levels ?? {})) { const sum = (own.levels[at] ??= { n: 0, passed: 0 }); sum.n += l.n; sum.passed += l.passed; }
    }
    else if (at >= 0 && k > at) { borrowed.n += r.passed; borrowed.passed += r.passed; }
    else if (at >= 0 && k >= 0) { borrowed.n += r.n - r.passed; }
  }
  const weight = 0.5 / (1 + own.n / 4);
  return { own: own.n ? own : null, count: { n: own.n + borrowed.n * weight, passed: own.passed + borrowed.passed * weight } };
}

/**
 * How often a model ran out of time at long jobs like this one, at this level: { late, n, here, slow }, or null when it never did. Whoever is late at an
 * easier job or with less thinking is late here too, and whoever is in time at a harder one or with more is in time here. This project
 * counts alone once it has two such turns. `slow`: twice or more, and in half of them. Newer turns weigh more there and all of them fade, so a model comes back.
 */
export function lateness(record, model, kind, effort) {
  const steps = ["easy", "medium", "hard"], at = steps.indexOf(kind);
  if (at < 1) return null; // an easy job is a short one
  const fits = (t, d) => (t.late ? d <= 0 : d >= 0);
  const all = (record.turns ?? []).filter((t) => t.model === model && steps.includes(t.difficulty) && fits(t, steps.indexOf(t.difficulty) - at) && (!t.effort || !effort || fits(t, LADDER.indexOf(t.effort) - LADDER.indexOf(effort))));
  const own = all.filter((t) => t.here), here = own.length >= 2, turns = here ? own : all, late = turns.filter((t) => t.late);
  if (!late.length) return null;
  const share = weighted(turns.map((t, i) => [0.85 ** i, t.late ? 1 : 0]));
  return { late: late.length, n: turns.length, here, slow: late.length >= 2 && share >= 0.5 && late.reduce((s, t) => s + t.fresh, 0) >= 1 };
}
const lateText = (l) => `ran out of time in ${l.late} of ${l.n} long jobs${l.here ? " here" : ""}`;

/** Reviewers have a list of models of their own, but think and spend like the rest of the council, and so does the Wildcard; the Explainer like the workers. */
export const kindOf = (role) => ({ reviewer: "council", wildcard: "council", explainer: "worker" })[role] ?? role;

/** These settings with `effort` as the level of this role, for one job. What the user left to MnM still adapts to the model. */
export function thinking(config, role, effort) {
  if (!effort) return config;
  const base = withLevel(config, "high"), kind = kindOf(role);
  return { ...base, effort: { ...base.effort, [kind]: kind === "worker" ? { easy: effort, medium: effort, hard: effort } : effort } };
}

/**
 * Every model this role may use now, best first. Each carries the numbers behind its rank.
 * `aa` is the merged benchmark data from loadBenchmarks(). `need` picks which benchmarks count (see NEEDS in
 * benchmarks.mjs), `other` is a model family that may not have this job while any other can, and `weigh` what this one job needs (weighOf), or else the whole run. `full`: no less thinking than the level says, for a second try; { atMost } instead: no more than that, after one that ran out of time. `need` defaults to the role, and "quick", "search", "tests" and "plain" are for the Dispatcher, the Scout, the harsh test writer and the Explainer.
 */
export function rank({ role, difficulty = "medium", need, models, config, aa = {}, record = {}, avoidFamilies = [], exclude = [], busy = [], weigh, other, full }) {
  const asks = weighOf(weigh) ?? weighOf(config.weigh), focus = asks?.focus ?? [];
  // Nobody picked for the Wildcard? Then it is somebody of the council.
  const names = config.roles[role === "wildcard" && !config.roles.wildcard?.length ? "council" : role], allow = names.map(glob), asked = role;
  role = kindOf(role);
  const floor = config.quotaFloor[role];
  need ??= asked === "wildcard" ? asked : needOf(role, difficulty);
  const w = weightsFor(need, asks), measures = measuresFor(need, focus), share = SHARE[need];
  const { effort, adapts = [] } = withLevel(config, "high"); // nobody has picked a level yet
  const level = building(need), adapt = full !== true && adapts.includes(level || role === "worker" ? `worker/${level ?? difficulty}` : role), wanted = level ? effort.worker[level] : role === "worker" ? effort.worker[difficulty] : effort[role];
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
  // Whoever checks the Lead's work comes from another company, also when that one is short of quota: down to what a worker may use up.
  const kept = other ? able.filter((m) => m.family !== other) : [], spare = (min) => kept.filter((m) => !m.quota || m.quota.left >= min);
  const foreign = spare(floor).length ? spare(floor) : spare(Math.min(floor, config.quotaFloor.worker));
  const supplied = foreign.length ? foreign : able.filter((m) => !m.quota || m.quota.left >= floor);
  const rows = supplied.length || !only.length ? supplied : able.filter((m) => m.quota.left > 0);
  // Searching and trying things out writes none of the project's code. Where no worker model is switched on or free, a manager's does it, so a setup with one big model works too.
  if (!rows.length && asked === "worker" && (need === "search" || need === "quick" || config.mode === "plan")) {
    return rank({ role: "manager", difficulty, need, models, config: { ...config, adapts, effort: { ...effort, manager: wanted } }, aa, record, avoidFamilies, exclude, busy, weigh, full });
  }
  for (const r of rows) {
    // A free model that lacks the level thinks longer instead of shorter: that costs nothing, and a job that comes back does.
    r.effort = r.free ? pickEffort(r.efforts, wanted, 0, true) : pickEffort(r.efforts, wanted, r.quota && r.quota.left < floor * 2 ? 1 : 0);
    if (full?.atMost && LADDER.indexOf(r.effort) > LADDER.indexOf(full.atMost)) r.effort = pickEffort(r.efforts, full.atMost);
    Object.assign(r, book ? ownRecord(record, r.model, book) : { own: null, count: { n: 0, passed: 0 } });
    // As good with less thinking? Then that. Not where our own jobs mostly failed that way.
    const failed = (l) => { const was = r.own?.levels[l]; return was?.n >= 3 && was.passed * 2 < was.n; }, late = (l) => lateness(record, r.model, level, l);
    const less = adapt ? enough(aa, r.model, r.efforts, r.effort, KEEP[need] ?? KEEP_REST, failed) : null;
    r.eased = less && `${less.level} reasoning keeps ${Math.round(less.kept * 100)}% of its ${r.effort} score`;
    if (less) r.effort = less.level;
    r.late = late(r.effort);
    // Out of time at this level? Less thinking first, where that is known to be faster and good enough. Another model only when it isn't (below).
    const sooner = adapt && r.late?.slow ? enough(aa, r.model, r.efforts, r.effort, KEEP_LATE, (l, cheaper) => !cheaper || failed(l) || late(l)?.slow) : null;
    if (sooner) {
      r.eased = `${sooner.level} reasoning, because it ${lateText(r.late)} on ${r.effort}`;
      r.effort = sooner.level;
      r.late = late(r.effort);
    }
    r.role = role;
    r.need = need;
    // Whoever builds is a worker to the user, also when a manager's model does it. A faster mode eats a limit sooner, so not when little is left.
    const cap = r.quota && r.quota.left < floor * 2 ? "off" : speedCap(config, r.instanceId, level ? "worker" : asked);
    r.faster = (r.speeds ?? []).filter((s) => SPEEDS.indexOf(s.speed) <= SPEEDS.indexOf(cap)).at(-1) ?? null;
    r.aa = benchmarksFor(aa, r.model, r.effort); // the listing for the reasoning level we will actually use
    r.ev = evidence(aa, r.aa, need, focus);
    r.evidence = [...r.ev.items].sort((a, b) => b.w - a.w).slice(0, 3);
    r.coverage = r.ev.coverage;
  }
  // A measure only some were tested on would count for or against those alone. Whoever lacks it gets what the others have on average.
  const others = {};
  const uniqueRows = rows.filter((r, i) => rows.findIndex((x) => x.model === r.model) === i);
  const totalOwn = uniqueRows.reduce((s, r) => s + (r.own?.n ?? 0), 0);
  for (const r of uniqueRows) for (const i of r.ev.items) (others[i.metric] ??= []).push(i.n);
  for (const r of rows) {
    const { ev } = r;
    const q = ev.q == null ? null : weighted(Object.entries(others).map(([metric, xs]) => [measures[metric], ev.items.find((i) => i.metric === metric)?.n ?? mean(xs)]));
    // With no benchmark data, trust the order the user listed the models in, and be careful with free ones.
    const listed = r.free || r.local ? 0.5 : 0.9 - 0.1 * Math.min(5, r.order);
    const trust = Math.min(1, ev.coverage / 0.6); // thin evidence counts for less
    const prior = q == null ? listed : trust * q + (1 - trust) * listed;
    const jobs = PRIOR_JOBS * (0.5 + 0.5 * trust);
    const quality = ((prior * jobs) + r.count.passed) / (jobs + r.count.n);
    const ci = wilsonBounds(r.count.passed, r.count.n);
    const fast = groupUnit(aa, r.aa, SPEED);
    // Ours against what such a job usually takes here: twice as fast is worth as much as twice the tokens a second.
    const speed = clamp((fast ?? 0.5) + (r.own?.seconds.length >= 3 ? 0.3 * Math.log2(usual / median(r.own.seconds)) : 0));
    const cheap = r.free || r.local ? 1 : costUnit(aa, r.aa) ?? 0.5;
    // Behind pace, and less than half left? Lean on someone else. Before that a busy hour is no reason to take a worse or dearer one.
    const pace = r.quota?.ahead ? clamp(r.quota.left / Math.min(50, r.quota.ahead)) : 1;
    const avoid = avoidFamilies.includes(r.family);
    // Free and on your own computer spend none of your limits; a limit nobody reports counts as half used.
    const left = r.local || r.free ? 100 : r.quota?.left ?? 50, room = 1 - share.room + share.room * clamp(left / 100);
    const same = busy.filter((b) => b.model === r.model).length, kin = busy.filter((b) => b.model !== r.model && b.family && b.family === r.family).length;
    r.busy = same + kin / 2;
    const spread = 1 / (1 + share.spread * r.busy);
    // Deterministic exploration lift for promising under-sampled models once peers have real data (never on council or avoided families).
    const ownN = r.own?.n ?? 0;
    const explore = book && need !== "council" && !avoid && ownN < 3 && totalOwn >= 6 && prior >= 0.45
      ? 0.04 * Math.sqrt(Math.log(totalOwn + 1) / (ownN + 1))
      : 0;
    r.score = (w.quality * quality + w.speed * speed + w.cost * cheap + explore) * (0.5 + 0.5 * pace) * (avoid ? 0.6 : 1) * room * spread;
    // Free and fast is not a reason to trust a model with hard work. Quality data or three passed jobs is.
    if ((r.free || r.local) && q == null && level === "hard" && (r.own?.passed ?? 0) < 3) r.score *= 0.6;
    // Work that comes back is paid for twice, but penalize by the Wilson upper bound so a few noisy failures don't slash a strong model.
    if (level && r.count.n >= 3) r.score *= clamp(0.55 + 0.45 * ci.high);
    r.parts = { quality, speed, cheap, fast, pace, left, room, spread, explore, ci };
    r.avoided = avoid;
    r.usd = costOf(r.aa);
    r.why = why(r, ev, avoid);
  }
  rows.sort((a, b) => b.score - a.score || (b.quota?.left ?? 50) - (a.quota?.left ?? 50) || a.order - b.order);
  if (need !== "council" && rows.length) {
    const usd = (r) => (r.free || r.local ? 0 : r.usd ?? Infinity);
    const best = rows.filter((r) => r.score >= rows[0].score * TIE.score && r.parts.quality >= rows[0].parts.quality - TIE.quality).reduce((a, r) => (usd(r) < usd(a) ? r : a));
    rows.unshift(...rows.splice(rows.indexOf(best), 1));
  }
  // Whoever keeps running out of time goes below the best that is about as good and doesn't. Nobody like that? Then it keeps its place.
  for (const s of rows.filter((r) => r.late?.slow).reverse()) {
    const other = rows.find((r) => !r.late?.slow && r.score >= s.score * NEAR.score && r.parts.quality >= s.parts.quality - NEAR.quality);
    if (!other) continue;
    s.yields = true;
    if (rows.indexOf(other) < rows.indexOf(s)) continue;
    rows.splice(rows.indexOf(s), 1);
    rows.splice(rows.indexOf(other) + 1, 0, s);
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
  else if (p.explore > 0) f.push("explored to gather local evidence");
  if (r.late) f.push(lateText(r.late));
  if (r.quota) f.push(p.pace < 0.8 ? `${Math.round(r.quota.left)}% quota left, behind pace, so used less` : `${Math.round(r.quota.left)}% quota left`);
  if (avoid) f.push("same maker as the other side, ranked down");
  if (r.eased) f.push(r.eased);
  if (r.faster) f.push(`${r.faster.speed} mode, as you allowed`);
  if (r.busy && r.parts.spread < 1) f.push(`already busy in this run, ranked down to spread the work`);
  return f.join("; ");
}

const pct = (r) => `${Math.round(r.parts.left)}%`;
/**
 * One plain line on why the first of `rows` is the pick: what this role is for, and what made it win over a model that is
 * stronger on paper, if there is one. Deterministic: it reads only the numbers rank() put on the rows.
 */
export function reason(rows) {
  const [r] = rows;
  if (!r) return "no model is available for this job";
  const aim = AIM[r.need] ?? "";
  if (rows.length === 1) return `${r.model}: the only model allowed for this job with enough quota left`;
  const stronger = rows.slice(1).filter((x) => x.parts.quality > r.parts.quality + 0.02).sort((a, b) => b.parts.quality - a.parts.quality)[0];
  if (!stronger) {
    const next = rows[1], edge = [];
    if (r.family && next.family && r.family !== next.family && next.avoided) edge.push(`another company than the Lead's`);
    if (!r.free && !r.local && r.parts.left - next.parts.left >= 15) edge.push(`more quota left (${pct(r)} against ${pct(next)})`);
    return `${r.model}: the strongest for this job${edge.length ? `, with ${edge.join(" and ")}` : ""}; ${aim}`;
  }
  const because = [];
  if (r.parts.cheap - stronger.parts.cheap >= 0.1) because.push(r.free || r.local ? "free" : "cheaper");
  if (r.parts.speed - stronger.parts.speed >= 0.1) because.push("faster");
  if (r.free || r.local) { if (!stronger.free && !stronger.local && stronger.parts.left < 85) because.push(`spends none of your limits (${stronger.model} has ${pct(stronger)} left)`); }
  else if (r.parts.left - stronger.parts.left >= 15) because.push(`on an account with more quota left (${pct(r)} against ${pct(stronger)})`);
  if (stronger.yields) because.push(`${stronger.model} ${lateText(stronger.late)}`);
  if (stronger.avoided && !r.avoided) because.push("from another company than the Lead");
  if (stronger.parts.spread < r.parts.spread) because.push(`${stronger.model} is already busy in this run`);
  if (stronger.parts.pace < r.parts.pace) because.push(`${stronger.model} is using its limit too fast`);
  return `${r.model} over the stronger ${stronger.model}: ${because.length ? because.join(", ") : "better on the whole for this job"}; ${aim}`;
}

/** The table an AI sees when it picks: the few numbers that mattered for the role, named. */
export function menu(rows, n = TOP) {
  return rows.slice(0, n).map((r, i) => {
    const m = r.aa?.m ?? {}, worker = r.role === "worker", council = r.role === "council";
    const f = [i === 0 ? "code's pick" : null,
      ...(r.evidence?.length ? r.evidence.slice(0, worker ? 2 : 3).map((e) => e.text) : ["no benchmark data"]),
      !council && m.tps != null ? METRICS.tps.fmt(m.tps) : null,
      r.local ? "free, runs on the user's computer" : r.free ? "free" : !council && r.usd != null ? `about ${METRICS.costTask.fmt(r.usd)}` : null,
      r.eased,
      r.faster && `${r.faster.speed} mode`,
      r.quota ? `${Math.round(r.quota.left)}% quota left` : "quota unknown",
      r.own ? `passed ${r.own.passed} of ${r.own.n} of our jobs` : r.late ? null : "untried here",
      r.late && lateText(r.late)];
    return `- ${r.id}: ${f.filter(Boolean).join(", ")}`;
  }).join("\n");
}

/**
 * Use the AI's choice if it is on the shortlist, otherwise the code's. With few models everybody is on it, and the planner
 * chose before the first job came back. So one that is clearly worse by now isn't taken, nor one that keeps running out of time while another is about as good.
 */
export function choose(rows, wanted, n = TOP) {
  const r = rows.slice(0, n).find((x) => x.id === wanted && !x.yields && x.score >= rows[0].score * 0.75) ?? rows[0];
  if (!r) return null;
  const options = [...(r.effortId && r.effort ? [{ id: r.effortId, value: r.effort }] : []), ...(r.faster ? [r.faster.option] : r.normal ? [r.normal] : [])];
  return { id: r.id, family: r.family, effort: r.effort, ...(r.faster && { speed: r.faster.speed }), honoured: r.id === wanted, model: { instanceId: r.instanceId, model: r.model, ...(options.length && { options }) } };
}
