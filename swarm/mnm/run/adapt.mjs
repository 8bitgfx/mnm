// Changes a plan while it is being built, and only on evidence: a job came to nothing, somebody says the contract is wrong, or the user said something new.
// The Lead says what changes; this code decides what of it holds. T3 replays the workflow, so every answer here comes out of the run's log, from inside a step.
import { jsonLines, readText } from "../basics/files.mjs";
import { sendNow } from "../contact/steer.mjs";
import { turnsNow } from "../memory/thread.mjs";
import { cause } from "./persist.mjs";
import { clip, count, fit, order, runName, slug } from "./plan.mjs";
import { note, runFile } from "./runs.mjs";
import { onlyUnfinished } from "./unfinished.mjs";

export const TURNS = 2, NEW = 4; // looks of the Lead in one run, and new jobs from each
const MOST = 4000; // characters of a contract change

const eventsOf = (run) => jsonLines(readText(runFile(run)));
const THING = "(?:contract|plan|interface|signature|specification|spec)", BAD = "(?:wrong|mistaken|incorrect|impossible|contradict\\w*|contradiction|outdated|doesn't (?:work|hold)|does not (?:work|hold)|can(?:'t|not) (?:work|hold|be kept|be met)|won't work)";
const WRONG = new RegExp(`\\b${THING}\\b[^.\\n]{0,60}\\b${BAD}|\\b${BAD}\\b[^.\\n]{0,30}\\b${THING}\\b`, "i"), FINE = /\b(?:nothing|not|isn't|no longer|never)\s+(?:\w+\s+)?(?:wrong|mistaken|incorrect|impossible|outdated)/i;

/** What a finished job shows against the plan, or "". Time and quota say nothing about a plan, and neither does a job that only came too early, unless it blames the plan itself. */
export function evidence({ ok, early, begun, problem = "", tell = "" }, label = "") {
  const blames = (s) => WRONG.test(s) && !FINE.test(s);
  if (!ok && (!early || blames(problem)) && !begun && problem && !cause({ reason: problem }) && !/was not done after/.test(problem) && !onlyUnfinished(problem)) return `"${label}" came to nothing: ${clip(problem, 1500)}`;
  return ok && blames(tell) ? `Whoever built "${label}" says: ${clip(tell, 1500)}` : "";
}

/** Whether the Lead has to look at the plan now that this job is over: { n, what }, or null. A message of the user alone takes at most one of the looks, so that a failure still gets one. */
export function due(run, { job, label, r }) {
  const all = eventsOf(run), mine = all.find((e) => e.type === "replan" && e.job === job);
  if (mine) return { n: mine.n, what: mine.what };
  const n = all.filter((e) => e.type === "replan").length, since = all.findLastIndex((e) => e.type === "plan" || e.type === "replan");
  const said = all.slice(since + 1).filter((e) => e.type === "steer" && ["all", "Lead"].includes(e.to)).map((e) => `${e.from} said: ${clip(e.text, 1500)}`), shown = evidence(r, label);
  if (n >= TURNS || !(shown || (said.length && !n))) return null;
  const what = [shown, ...said].filter(Boolean).join("\n");
  note(run, { type: "replan", n: n + 1, job, what, plain: `The Lead looks whether the plan still holds: ${shown ? `"${label}" ${r.ok ? "found something wrong with it" : "came to nothing"}` : "you said something new"}.` });
  return { n: n + 1, what };
}

const nameOf = (l, t) => `${l.id} ${t.key}`;
/** Every job of `lanes` ([{ id, title, tasks }], each task with its key) and how far it is: done, failed, running or waiting. */
export function jobsNow(run, lanes) {
  const all = eventsOf(run);
  return lanes.flatMap((l) => l.tasks.map((t) => {
    const job = nameOf(l, t), state = all.findLast((e) => e.type === "job" && e.job === job)?.state;
    return { job, ref: `${l.id}/${t.key}`, lane: l.id, t, state: ["done", "failed"].includes(state) ? state : state || all.some((e) => e.type === "begin" && e.job === job) ? "running" : "waiting" };
  }));
}

const changesIn = (events) => events.flatMap((e) => (e.type === "plan" && e.change ? [e.change] : []));
/** What changed in the contract since the plan was made, the oldest first. */
export const amendments = (run) => changesIn(eventsOf(run)).flatMap((c) => (c.contract ? [c.contract] : []));
/** What this job was told while it ran. */
export const toldTo = (run, job) => changesIn(eventsOf(run)).flatMap((c) => c.told.filter((x) => x.job === job).map((x) => x.text));
/** The contract with its changes. Under a heading of its own and without a file in it, so that every job gets it (contract.mjs). */
export const amend = (contract, changes) => (changes.length ? `${contract}\n\n## Changed by the Lead during the build (wins over what stands above)\n${changes.join("\n\n")}` : contract);

/** A job starts: its task as the plan has it now, the contract's changes, and `dropped`, why, when nobody needs it any more. From here on it counts as running. */
export function begin(run, job, task) {
  const all = eventsOf(run), at = all.findIndex((e) => e.type === "begin" && e.job === job);
  if (at < 0) note(run, { type: "begin", job, plain: `Next: ${task.title}.` });
  const cs = changesIn(at < 0 ? all : all.slice(0, at)), dropped = cs.flatMap((c) => c.dropped).find((d) => d.job === job);
  return { task: Object.assign({}, task, ...cs.flatMap((c) => c.changed).filter((c) => c.job === job).map((c) => c.to)), amended: cs.flatMap((c) => (c.contract ? [c.contract] : [])), ...(dropped && { dropped: dropped.why || "the Lead dropped it" }) };
}

/**
 * What holds of the Lead's answer, or null when the plan stays: { n, why, dropped, changed, redone, added, contract, told }. Finished work stays; a running job gets a message
 * (`told`); one that waits is dropped or changed; a failed or finished one of this part is done anew, as a new job. New jobs run in the part `lane`. `by`: the key of the job that led to this.
 * It only counts as over once its new jobs are, so what waits for it waits for them. A need that would close a circle through that is left out (`loose`).
 */
export function changeOf(value, { n, lane, by, jobs }) {
  const find = (id) => jobs.find((x) => x.ref === id || x.job === id) ?? jobs.find((x) => x.lane === lane && [x.t.key, x.t.id].includes(id)) ?? jobs.find((x) => [x.t.key, x.t.id].includes(id));
  const dropped = [], changed = [], redone = [], told = [], wanted = [], contract = clip(value.contract?.trim(), MOST), text = (s) => String(s ?? "").trim();
  for (const c of value.change ?? []) {
    const x = find(c.id), to = { instructions: text(c.instructions), ...(c.files?.length && { files: c.files }), ...(c.difficulty && { difficulty: c.difficulty, model: "" }) };
    if (!x || !to.instructions) continue;
    if (x.state === "waiting") changed.push({ job: x.job, to });
    else if (x.state === "running") told.push({ job: x.job, text: `Your job is now this instead: ${to.instructions}` });
    else if (x.lane === lane) { wanted.push({ ...x.t, ...to, id: x.t.key, needs: [], old: x }); }
  }
  redone.push(...wanted.slice(0, NEW).filter((t) => t.old.state === "failed").map((t) => t.old.job)); // one over the limit is not done anew, so it stays open
  for (const d of value.drop ?? []) {
    const x = find(d.id), why = fit(d.why, 300);
    if (!x || x.state === "done" || redone.includes(x.job)) continue;
    if (x.state === "running") told.push({ job: x.job, text: `Your job isn't needed any more (${why}). Start nothing new, and hand in what works.` });
    else dropped.push({ job: x.job, why });
  }
  for (const a of value.add ?? []) if (text(a.title) && text(a.instructions)) wanted.push({ ...a, needs: a.needs ?? [], model: "" });
  // New jobs get names of their own, compared as they will be used, so that none is taken for another.
  const mine = jobs.filter((x) => x.lane === lane), taken = new Set(mine.map((x) => x.t.key)), loose = [];
  const nameFor = (id) => { const base = slug(`c${n}-${slug(id).slice(0, 30)}`); let key = base; for (let i = 2; taken.has(key); i++) key = `${base}-${i}`; taken.add(key); return key; };
  const news = wanted.slice(0, NEW).map((t) => ({ ...t, was: t.id, id: nameFor(t.id) }));
  const asNew = (id) => news.find((x) => x.was === id || (x.old && find(id) === x.old))?.id;
  // Who is over only after whom: a job after what it needs, and after the new jobs it led to, in this change and in earlier ones.
  const after = new Map(mine.map((x) => [x.t.key, new Set(x.t.needs)])), then = (a, b) => after.set(a, (after.get(a) ?? new Set()).add(b));
  const reaches = (a, b, seen = new Set()) => a === b || (!seen.has(a) && !!seen.add(a) && [...after.get(a) ?? []].some((x) => reaches(x, b, seen)));
  for (const x of mine) if (x.t.by) then(x.t.by, x.t.key);
  const ordered = order(news.map((t) => ({ ...t, needs: t.needs.map((id) => asNew(id) ?? id) })));
  for (const t of ordered) { if (by) then(by, t.key); after.set(t.key, new Set(t.needs)); }
  const added = ordered.map(({ was: _was, old: _old, ...t }) => {
    for (const x of new Set(news.find((y) => y.id === t.id).needs.filter((id) => !asNew(id)).map(find))) {
      if (!x || x.lane !== lane || !["waiting", "running"].includes(x.state) || dropped.some((d) => d.job === x.job)) continue;
      if (reaches(x.t.key, t.key)) loose.push({ job: t.title, need: x.t.title }); else { then(t.key, x.t.key); t.needs.push(x.t.key); }
    }
    const missing = loose.filter((l) => l.job === t.title).map((l) => `"${l.need}"`);
    return { ...t, ...(by && { by }), ...(missing.length && { instructions: `${t.instructions}\n\nNot there yet, because it comes after this job: ${missing.join(", ")}. Build your part without it, as the contract says.` }) };
  });
  if (contract) for (const x of jobs) if (x.state === "running") told.push({ job: x.job, text: `The contract changed, and this wins over it: ${contract}` });
  if (!dropped.length && !changed.length && !added.length && !contract && !told.length) return null;
  return { n, why: fit(value.why, 300) || "what was found out while building", dropped, changed, redone, added, ...(loose.length && { loose }), ...(contract && { contract }), told };
}

/** Writes the change down as a new version of the plan (`plan`: the event as it was), so that everybody and `kit contract` reads that one. Once for each `n`. */
export function change(run, value, { n, lane, by, lanes, plan }) {
  const old = changesIn(eventsOf(run)).find((c) => c.n === n);
  if (old) return old;
  const jobs = jobsNow(run, lanes), c = changeOf(value, { n, lane, by, jobs });
  if (!c) return null;
  const title = (job) => jobs.find((x) => x.job === job)?.t.title ?? job, gone = new Set([...c.dropped.map((d) => d.job), ...c.redone]), list = (xs) => xs.map((x) => `"${x}"`).join(", ");
  const did = [c.added.length && `${count(c.added.length, "new job")} (${list(c.added.map((t) => t.title))})`, c.dropped.length && `dropped ${list(c.dropped.map((d) => title(d.job)))}`, c.changed.length && `changed ${list(c.changed.map((x) => title(x.job)))}`, c.contract && "the contract changed", c.loose && c.loose.map((x) => `"${x.job}" can't wait for "${x.need}", which waits for it`).join("; ")].filter(Boolean).join("; ");
  note(run, {
    ...plan, type: "plan", change: c, contract: amend(plan.contract, [...amendments(run), ...(c.contract ? [c.contract] : [])]), plain: `The Lead changed the plan: ${c.why.replace(/\.$/, "")}.${did ? ` ${did[0].toUpperCase()}${did.slice(1)}.` : ""}`,
    lanes: lanes.map((l) => ({ id: l.id, title: l.title, goal: l.goal, tasks: [...l.tasks.filter((t) => !gone.has(nameOf(l, t))), ...(l.id === lane ? c.added : [])].map((t) => ({ id: t.id, title: t.title, difficulty: c.changed.find((x) => x.job === nameOf(l, t))?.to.difficulty ?? t.difficulty, needs: t.needs })) })),
  });
  return c;
}

/** Tells jobs that are running, in the middle of their turn. Whoever can't be reached reads it in their next turn (`toldTo`). */
export async function tellRunning(run, told, { turns = turnsNow, send = sendNow } = {}) {
  const now = told.length ? (await turns()).filter((t) => runName(t.run) === run && t.takes && !t.waits) : [];
  await Promise.all([...Map.groupBy(told, (x) => x.job)].map(async ([job, xs]) => {
    const t = now.find((t) => t.step.startsWith(`${job} `) && /^\d/.test(t.step.slice(job.length + 1)));
    if (t) await send(t.thread, `From the Lead, through MnM. The plan changed while you work:\n${xs.map((x) => x.text).join("\n")}`, { turn: t.turn }).catch(() => {});
  }));
}
