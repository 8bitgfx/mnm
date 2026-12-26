// MnM swarm: a council plans and checks, cheap workers write it, plain code decides whether it passes.
// Runs on T3 Code's workflow engine. Installed to ~/.t3/workflows/ with its helpers beside it; mnm/computer/versions.mjs keeps one folder for each version.
//
// T3 replays this body from the top after every wait, and answers each step it already ran from storage, by name.
// So everything that reads or changes the world belongs inside a `code(name, ...)` step with a name of its own, and
// renaming a step breaks the runs that are under way.
//
// In plan mode only the council works, in mnm/run/decide.mjs. The rest of this file is build mode.
// The stages, in order (search for "====="):
//   1 questions   2 plan   3 build, and hidden tests   4 join   5 check   6 beat the score   7 review   8 finish
import * as B from "./mnm/agents/briefs.mjs";
import { isAuto, loadConfig, merge, userRules, withLevel } from "./mnm/basics/config.mjs";
import { decide } from "./mnm/run/decide.mjs";
import * as E from "./mnm/memory/entries.mjs";
import { recurring } from "./mnm/memory/recurring.mjs";
import { apartFrom, failures, detect, isTest, runChecks, sameAs } from "./mnm/checks/gates.mjs";
import { climb } from "./mnm/score/climb.mjs";
import { beats, gate as measured, isRuler, show } from "./mnm/score/measure.mjs";
import { changedChecks, hints, similar } from "./mnm/checks/hints.mjs";
import { lessons } from "./mnm/kit/elsewhere.mjs";
import { codeFiles } from "./mnm/kit/code.mjs";
import { WORTH_IT } from "./mnm/kit/graph.mjs";
import { KIT } from "./mnm/kit/kit.mjs";
import { doneBefore, offer, tripped } from "./mnm/memory/library.mjs";
import { survivors } from "./mnm/checks/mutate.mjs";
import * as N from "./mnm/memory/notes.mjs";
import * as P from "./mnm/run/persist.mjs";
import * as A from "./mnm/run/adapt.mjs";
import { around, haves } from "./mnm/computer/around.mjs";
import { clashes } from "./mnm/checks/logic.mjs";
import { culprit, learned, solved } from "./mnm/run/sherlock.mjs";
import { asOne, called, lookAs, recruit, weighAs } from "./mnm/agents/specialists.mjs";
import { fit } from "./mnm/run/fit.mjs";
import { add as observed, belied, costly, counted, slowTests } from "./mnm/checks/observe.mjs";
import { leftovers } from "./mnm/kit/state.mjs";
import { inWords, learn as learnTuning, tuned } from "./mnm/run/tune.mjs";
import { hashes, inUse, reword } from "./mnm/improve/override.mjs";
import { tell as tellMnm } from "./mnm/improve/noticed.mjs";
import { groups, onlyUnfinished } from "./mnm/run/unfinished.mjs";
import { clip, contractOf, count, order, place, runName, short, slug, together } from "./mnm/run/plan.mjs";
import { awake } from "./mnm/models/local.mjs";
import { pause, readModels } from "./mnm/models/providers.mjs";
import { begins, keyOf } from "./mnm/memory/reading.mjs";
import * as R from "./mnm/run/repo.mjs";
import { choose, menu, rank, reason, routeWorker, thinking, weighOf } from "./mnm/models/router.mjs";
import { createScheduler, globalCap, prioritize, shortOfQuota } from "./mnm/run/schedule.mjs";
import { detectLoop, snapshot } from "./mnm/run/thrash.mjs";
import { forJob as cardsFor, forPlan } from "./mnm/memory/cards.mjs";
import { forJob } from "./mnm/agents/contract.mjs";
import { hiring } from "./mnm/agents/hire.mjs";
import { subjects } from "./mnm/memory/topics.mjs";
import { librarian } from "./mnm/memory/librarian.mjs";
import { isCode, part, strayed } from "./mnm/agents/roles.mjs";
import { rules as standingRules, spoken } from "./mnm/memory/rules.mjs";
import { explain, explainLater, isPlain, needsLeadHeadline, outcomeOf, workOf } from "./mnm/reports/explain.mjs";
import { readText } from "./mnm/basics/files.mjs";
import fs from "node:fs";
import path from "node:path";
import { look } from "./mnm/contact/follow.mjs";
import { board, forget, note, once, took, version } from "./mnm/run/runs.mjs";
import * as Shape from "./mnm/agents/schemas.mjs";
import { FIRST, FOLDER, folder, isOn, share } from "./mnm/memory/share.mjs";
import { benchmarks, readRecord, recordJob } from "./mnm/models/scores.mjs";
import { finalReport, partReport, stepReport } from "./mnm/reports/showtell.mjs";
import { lateFile, latePoints, stillOut } from "./mnm/run/late.mjs";
import { modsNow, packRules } from "./mnm/mods/brief.mjs";
import { join, leave } from "./mnm/mods/join.mjs";
import { badOf, teamChecks } from "./mnm/mods/teamcheck.mjs";
import { keysNow } from "./mnm/basics/mykeys.mjs";
import { sketch } from "./mnm/run/sketch.mjs";
import { expected, notComing } from "./mnm/agents/team.mjs";
import { git } from "./mnm/basics/shell.mjs";
import { t3Async } from "./mnm/basics/t3.mjs";
import { outside, OWN_WORDS, told, YOU_DECIDE } from "./mnm/contact/talk.mjs";
import { wrote } from "./mnm/memory/thread.mjs";
import { ready } from "./mnm/computer/tools.mjs";
import { WORKMAXXING, WORKMAXXING_QUESTION } from "./mnm/agents/workmaxxing.mjs";
import { lens, retrievePatterns } from "./mnm/agents/patterns.mjs";
import { mayAsk } from "./mnm/agents/userask.mjs";
import { approving, plainly, useIt } from "./mnm/agents/approver.mjs";
import { wake } from "./mnm/contact/wake.mjs";
import { fellThrough, formatPoint, hasIdea, isFresh } from "./mnm/agents/wildcard.mjs";
import { argued, planGaps, reasoning } from "./mnm/run/reasoned.mjs";
import { unpromised } from "./mnm/checks/promised.mjs";
import { pushList, pushPoints } from "./mnm/agents/pushes.mjs";

const { workflow, ask, sleep, step, title, stop } = T3;

const io = (f) => Effect.tryPromise({ try: f, catch: (e) => new Error(String(e?.message ?? e)) });
/** A journaled code step of one run. JSON in, JSON out. T3 starts a step again when it is cut off, and `once` sees to it that it is still done once. */
const codeOf = (run) => (name, f) => step(name, { returns: Schema.Any }, io(() => once(run, name, async () => JSON.parse(JSON.stringify((await f()) ?? null)))));
/** Every agent works in a copy of its own, made from this branch. */
const copyOf = (branch) => ({ type: "worktree", baseRef: branch, startFromOrigin: false });
/** What an answer comes down to, for the log. The fields are for the team; the Explainer writes for people. */
const headline = (v) => { const t = v.decision ?? v.answer ?? v.summary ?? v.idea ?? v.cause ?? v.found ?? v.verdict; return typeof t === "string" && t ? clip(t, 200) : undefined; };
/** Inside a step: a section for a brief that is nice to have, or "". Nobody's start fails over it. */
const extraFor = async (f) => { try { return (await f()) || ""; } catch { return ""; } };
const all = (effects) => Effect.all(effects, { concurrency: "unbounded" });
/** They get every message to the team, so that a wish nobody followed is noticed. */
const JUDGES = ["Checker", "Judge"];
const OUT_OF_TIME = /was not done after/; // how T3 Code says that an agent was stopped at its time limit
/** For an agent whose work conflicts with what others merged meanwhile. It still knows what it did, so it joins the two best. */
const JOIN = (branch) => `Run \`git merge --no-commit ${branch}\` in your copy and resolve it so that both sides' work is kept.`;
/** For work that builds on something nobody finished. */
const WITHOUT = (missing) => (missing.length ? `\n\n# Not there yet\nYou build on these, but they weren't finished. Do your own part as the contract says; leave theirs alone.\n${missing.map((m) => `- ${m.label}: ${clip(m.problem, 300)}`).join("\n")}` : "");
const USE_IT = "Yes, use it";
/** How many preference questions may reach the user, how many Socratic turns the Questioner may take with the Lead, and how many with the Checker when repairs go in circles. */
const TURNS = { user: 3, lead: { small: 8, normal: 10, large: 14 }, kept: 3, stuck: 3 };
/** How often in one run he comes back for that. */
const WAKES = 2;
/** How many ideas the Wildcard may bring in one run, the first one included. A turn in which it passes doesn't count. */
const IDEAS = 6;

/** `busy`: the models this run already gave work to, so that it spreads over several. */
async function ranked(base, role, difficulty = "medium", avoidFamilies = [], exclude = [], effort, need, busy = [], weigh = undefined, other = undefined, full = false) {
  return rank({ role, difficulty, need, avoidFamilies, exclude, busy, weigh, other, full, config: thinking(base, role, effort), models: await awake(readModels()), aa: await benchmarks(), record: readRecord(base.project) });
}

/** The user's pick; or a model on their own computer when one is on; or a cheap one that writes well enough. Null when there is none. */
const pickExplainer = (config, code) => (name, not) => code(name, async () => {
  const mine = readModels().filter((m) => m.local).map((m) => m.id), list = config.roles.explainer ?? [];
  const own = list.length ? list : config.only?.length ? [] : mine;
  return (own.length ? choose(await ranked({ ...config, roles: { ...config.roles, explainer: own } }, "explainer", "medium", [], not)) : null)
    ?? choose(await ranked(config, "worker", "medium", [], not, undefined, "plain")) ?? null;
});

const swarm = Effect.fn(function* (payload, run) {
  const code = codeOf(run.id);
  if (payload.explain) {
    yield* title("MnM: in plain words");
    const config = loadConfig(), hire = hiring({ run: payload.explain, root: payload.project, config, code, text: "" });
    return yield* explainLater({ run: payload.explain, project: payload.project, code, pick: pickExplainer(config, code), hire });
  }
  const { goal } = payload;
  const id = runName(run.id);
  const log = (e) => note(id, e);
  /** What the notebook gave somebody, for the panel. `found` is code that already exists and may fit. */
  const recalled = (who, book, found = []) => {
    const known = book.split("\n").filter(Boolean);
    if (known.length || found.length) log({ type: "recall", who, notes: known, found });
  };
  const phase = (name, plain, more = {}) => code(`phase ${name}`, async () => {
    await stepReport(id);
    log({ type: "phase", phase: name, plain, ...more });
  });
  yield* title(`MnM: ${goal.split("\n")[0].slice(0, 80)}`);

  const start = yield* code("start", async () => {
    const asked = merge(loadConfig(), payload.options), planning = asked.mode === "plan", byAgent = payload.from === "agent", straight = !planning && !!asked.straight;
    const repo = await R.open(payload.project, id, { asIs: planning });
    const { config, levels, changes } = fit(asked, { root: repo.root, run: id, from: payload.from, options: payload.options });
    const blobs = await R.blobs(repo.main.dir);
    const recall = (as) => N.recalled(repo.root, { as, text: goal, blobs, skipRun: id }), lines = (xs) => xs.map((x) => x.line).join("\n");
    const known = { plan: recall("plan"), judge: recall("judge") }, book = { plan: lines(known.plan), judge: lines(known.judge) };
    const left = N.open(repo.root).slice(0, 8).map(({ id, text, why }) => ({ id, text: `${text}${why ? ` (${why})` : ""}` }));
    N.write(repo.root, { kind: "goal", text: goal, by: byAgent ? "the user's agent" : "the user", run: id, proven: !byAgent });
    const files = await codeFiles(repo.main.dir).catch(() => 0);
    const d = detect(repo.main.dir), briefs = inUse(); // in this step, so that a replay has the same texts
    log({
      type: "start", briefs: hashes(briefs), ...(payload.from && { from: payload.from }), goal, version: version(), mode: config.mode, ...(straight && { straight: true }), ...(config.showAndTell && { showAndTell: true }), project: repo.root, branch: planning ? "" : repo.main.branch, runId: run.id, ...(payload.wake && { wake: payload.wake }), ...(payload.thread && { thread: payload.thread }), ...(payload.parent && { parent: payload.parent }), ...(payload.options && { options: payload.options }),
      // The stages this run will go through, so that progress counts real ones. Straight to build asks nothing.
      steps: planning
        ? ["plan", ...(config.council.debate ? ["questions"] : []), "review"]
        : ["plan", ...(!straight && config.council.debate ? ["questions"] : []), "build", "join", "test", ...(config.review ? ["review"] : [])],
      // Who will take part, so that the panel seats them from the start and nobody wonders where they are.
      team: expected(config),
      plain: planning ? `Started. The council only thinks and tests; your files stay untouched${isOn(repo.root) ? `, apart from its notes in ${FOLDER}` : ""}.`
        : `Started${straight ? " straight to build: one plan, one strong worker, then the checks and a review" : ""}. Your own files stay untouched; the work happens in a copy.`,
    });
    for (const c of changes) log({ type: "tuned", by: "MnM", ...c });
    recalled("The council", book.plan);
    // Before anybody is asked, and in this step, so that a run that goes on later has the same ones.
    const { packs, failed } = config.packs === false ? { packs: [], failed: [] } : (() => { try { return join(id, goal); } catch (e) { return { packs: [], failed: [{ name: "Your mods", why: e.message }] }; } })();
    for (const p of packs) log({ type: "pack", mod: p.id, name: p.name, because: p.because, experts: p.experts.map((e) => e.field), rules: !!p.rules, checks: p.checks.map((c) => c.id), plain: `Your mod ${p.name} joins this job, because it is about ${p.because.slice(0, 3).join(", ")}.` });
    for (const p of failed) log({ type: "pack", mod: p.id ?? "", name: p.name, failed: true, text: p.why, plain: `${p.name} could not join this job: ${p.why}` });
    return {
      ...repo, at: Date.now(), levels, briefs, notes: payload.notesFile ? readText(payload.notesFile) : payload.notes, checks: d.checks.map((c) => c.name), missing: d.missing, config, book, left,
      had: { plan: [...known.plan, ...left].map((x) => x.id), judge: known.judge.map((x) => x.id) }, tools: ready().filter((t) => t.name !== "codegraph" || files >= WORTH_IT).map(({ use }) => ({ use })), rules: [...new Set([...userRules(repo.root), ...standingRules(repo.home).map(spoken)])], mods: modsNow(id, goal), packs, keys: keysNow(),
    };
  });
  const { root, main } = start, home = start.home ?? root; // `home` is the folder T3 Code knows; a run from before has none
  const hire = hiring({ run: id, root, config: start.config, code, text: goal });
  let config = { ...start.config, project: root }; // `project`: what a model did here counts more in the next pick. The Dispatcher fills in a reasoning level that was left to MnM
  /** Straight to build: the user knows exactly what they want. No questions, no Dispatcher, Helper, debate or Librarian: the Lead plans, one strong worker builds, code checks, the Checker looks. */
  const straight = config.mode === "build" && !!config.straight;
  // What the result tells the user, filled in along the way.
  const notes = [], unproven = [], unfinished = [], dropped = [], overruled = [];
  /** Hidden tests that were ruled wrong one by one. The rest of their files still counts. */
  const oddTests = () => dropped.filter((d) => d.test);
  /** Whose eyes, which ways of thinking, what would hurt most and what to use: the Dispatcher's word on this job. Nothing until there is one. */
  let calls = called(null, [], start.packs);
  /** Inside a step: what the checks of the mods that joined say about the work in `dir`. */
  const packed = (dir, known) => teamChecks(id, start.packs, dir, known);
  /** What those found wrong with the whole work at the last gate: no builder of something else is blamed for it, and the next gate asks again. */
  let packsBad = {};

  // ===== Shared by the stages: picking a model, asking an agent, asking the user, giving out a job =====

  /** Inside a step: changes how this project is worked on when the run so far shows that it has to, from the next job or gate on. */
  const retune = () => { try { for (const c of learnTuning(root, id, look(id).events)) log({ type: "tuned", knob: c.knob, from: c.from, to: c.to, by: c.by, plain: inWords(c) }); } catch {} };
  /** Inside a step: something took far longer than it does, or a job left something running. For the log; the agent whose command it was is asked by `kit run` itself. */
  const odd = (text) => log({ type: "odd", text, plain: "Something took longer than usual, or was left running." });
  const mine = [root, home, ...start.trees];
  /** Inside a step: ends what a job, or an earlier gate in `copy`, left running. The next one would find its port taken. */
  const clean = async (o) => { try { const left = await leftovers(root, { run: id, keep: mine, ...o }); if (left.length) odd(`stopped ${left.length} process(es) left ${o.label ? `by ${o.label}` : "by a check"}: ${left.slice(0, 5).map((p) => clip(p.args, 120)).join("; ")}`); } catch {} };
  const jot = (n, blobs) => N.write(root, { run: id, ...n }, blobs);
  /** Where this run's entries in the library come from: what was asked, and once there is one, the plan. */
  const asked = N.idOf("goal", N.flat(goal, 400));
  let planned = asked;
  /**
   * Inside a step: writes down who starts on step `name`, what they may see and what is in their brief (`had`), and returns lines out of the
   * library that fit their job: what was tried like it before, 3 at most, then 2 of anything else. Those who judge get none, and nobody's start ever fails over it.
   */
  const welcome = async (name, { who, as, had: inBrief, text, files, skip, cwd = main.dir }) => {
    const reader = { run: id, me: keyOf(id, name) }, had = [...inBrief, asked, planned];
    const none = as === "judge" || !text, before = none ? [] : (await doneBefore(root, text, { files, as, cwd, skip: had }).catch(() => [])).map((x) => ({ key: x.id, title: x.line }));
    const titles = none ? [] : [...before, ...await offer(root, { ...reader, as }, { texts: [text], files, n: 2, look: true, cwd, skip: [...had, ...before.map((t) => t.key), ...(skip ?? [])] }).catch(() => [])];
    try { begins(root, { ...reader, who, as, had: [...had, ...titles.map((t) => t.key)] }); } catch {}
    return titles;
  };
  /** What every agent is told after its own brief. `as`: what a rule of the user's means for them. `name`: the step they start in. `who`: whose part it is. */
  const standing = (as, name, who) => part(who, config.mode === "plan") + `\n\n${as === "question" ? WORKMAXXING_QUESTION : WORKMAXXING}` + B.kit(KIT, start.tools, id, as === "question" ? "" : keyOf(id, name), as === "work", who === "Worker") + B.rules(start.rules, as) + (as === "work" ? B.mods(start.mods) + B.keys(start.keys) : "") + (as === "question" ? "" : packRules(start.packs, who, { gates: config.mode !== "plan" }) + B.BEST);

  /**
   * Picks a model with code, honouring an AI's choice when it is on the shortlist. When every AI for this job is at its
   * limit, it waits for the first one that is free again. `optional`: null when nobody can do it. `now`: and don't wait.
   */
  const hired = []; // who this run gave work to so far, from what each pick returned, so a replay counts the same
  const pick = Effect.fn(function* (name, role, o = {}) {
    for (let n = 0, blind = 0; ; n++) {
      const tag = n ? `${name} after wait ${n}` : name;
      const c = yield* code(`pick ${tag}`, async () => {
        const rows = await ranked(config, role, o.difficulty, o.avoid, o.exclude, o.effort ?? config.effort[o.like], o.need, hired, o.weigh, o.other, o.full);
        const c = choose(rows, o.wanted);
        if (!c) {
          const free = o.now ? null : P.freeAgain({ role, difficulty: o.difficulty, config, exclude: o.exclude, models: readModels({ used: true }) });
          const late = o.within && !(free?.until && free.until - Date.now() <= o.within); // it waits only for what is over soon
          if (free && !late && (free.until || blind < P.BLIND.length)) {
            // Looks again every two hours: a limit can be lifted early.
            const until = free.until ? free.until + 60000 : Date.now() + P.BLIND[blind];
            P.sayWaiting(id, { until, why: "limit", who: o.who, plain: `Waiting for ${free.provider}'s limit, continues at ${P.clock(until)}.` });
            return { wait: Math.min(Math.max(until - Date.now(), 1000), 7200000), blind: !free.until };
          }
          if (o.optional) return null;
          throw new Error(`No ${role} model is available. Check which models this run may use, which providers are on in T3 Code, and their quota.`);
        }
        if (n) P.sayOver(id, `The limit is over, so the work goes on.`);
        const facts = menu(rows).split("\n").find((l) => l.startsWith(`- ${c.id}: `))?.slice(c.id.length + 4).replace(/^code's pick, /, "");
        if (o.who) log({ type: "thinking", who: o.who, model: c.id, step: o.step ?? name, ...(c.speed && { speed: c.speed }), ...(o.about && { about: clip(o.about, 160) }), plain: o.about ? `${o.who} is testing: ${clip(o.about, 160)}` : `The ${o.who} is thinking.` });
        return { ...c, why: c.honoured ? `The planner chose it: ${facts}` : `${reason(rows)}. ${facts}` };
      });
      if (c && !c.wait) hired.push({ model: c.model.model, family: c.family });
      if (!c?.wait) return c;
      if (c.blind) blind++;
      yield* sleep(`limit ${tag}`, c.wait);
    }
  });

  /**
   * One turn of an agent, seen through to its end. Cut off by a restart or a sleeping computer, it goes on in its own thread.
   * Stopped by its provider's limit, another allowed model takes over, told everything in `anew`; or it waits for the limit
   * to end. Whoever the user stopped stays stopped. `mark` says in the log who is at work. Returns the turn, with its model as `m`.
   */
  const turnOf = Effect.fn(function* (name, m, options, { role, anew, mark, ...o }) {
    const { returns, timeout } = options, fresh = { project: home, title: o.label, workspace: copyOf(o.from ?? main.branch) };
    let r = yield* hire(name, { ...options, brief: B.ours(options.brief) }), at = name, stopped = ""; // `stopped`: what cut it off, when nobody could go on
    for (let n = 1; r.outcome !== "done" && n <= 4; n++) {
      const { why } = yield* code(`why ${name} ${n}`, async () => {
        const allowed = Duration.toMillis(Duration.fromInputUnsafe(timeout)), found = await P.whyStopped({ run: id, step: at, turn: r, model: m.id, allowed }, t3Async);
        if (found.why === "limit") pause(m.id, found);
        return found;
      });
      stopped = why;
      if (!why || o.once) break;
      const next = why === "cut" ? m : yield* pick(`${name} take over ${n}`, role, { ...o.pick, wanted: undefined, optional: true });
      if (!next) break;
      at = `${name} go on ${n}`;
      const goesOn = next.id === m.id && r.thread?.threadId;
      yield* code(`mark ${at}`, async () => mark(next, at, goesOn ? r.thread.threadId : undefined,
        next.id !== m.id ? `${m.model.model} reached its limit, so ${next.model.model} takes over.` : "Goes on where it was cut off."));
      r = yield* hire(at, goesOn ? { thread: r.thread, brief: B.ours(B.goOn(why)), returns, timeout } : { ...fresh, model: next.model, brief: B.ours(anew), returns, timeout });
      m = next;
    }
    return { ...r, m, ...(r.outcome !== "done" && !stopped && OUT_OF_TIME.test(r.reason) && { over: true }) };
  });

  /** What somebody who writes files has by the time it is up still counts: they hand it over in the same thread, and the checks decide. `over`: its time was up, and not its provider's limit or a sleeping computer. */
  const handedOver = Effect.fn(function* (name, turn, returns, see) {
    if (turn.outcome === "done" || !turn.thread?.threadId || !OUT_OF_TIME.test(turn.reason)) return turn;
    const rest = yield* turnOf(`${name} so far`, turn.m, { thread: turn.thread, brief: B.handOver, returns, timeout: "5 minutes" }, see);
    return rest.outcome === "done" ? { ...rest, late: true, over: turn.over } : turn;
  });

  /** How a lone agent's turn is handed over or taken over: it thinks aloud as `who`. */
  const alone = (role, who, pick, more = {}) => (anew) => ({
    role, label: who, anew, pick, ...more,
    mark: (by, step, thread, plain) => log({ type: "thinking", who, model: by.id, step, thread, plain: `${who}: ${plain}` }),
  });

  /**
   * A council member who reads and answers. `after` continues an earlier one's thread, so it still knows the project.
   * `say`: in a conversation, the words themselves are what the user gets to read. `redo`: what to tell them when the answer
   * has to be said once more, or null. `bare`: exact steps to follow, so no notes and no general advice, which only pull away from them.
   * `about`: what they are busy with, for the user.
   */
  const read = Effect.fn(function* (name, role, label, brief, returns, o = {}) {
    let m = o.after?.m ?? (yield* pick(name, role, { ...o, who: label }));
    if (!m) return { m: null, label, thread: null, value: null, reason: `No ${role} model available`, anew: "" };
    const judging = o.book === "judge";
    const as = label === "Questioner" ? "question" : judging || JUDGES.includes(label) ? "judge" : "work";
    const { heard, others, titles } = yield* code(`told ${name}`, async () => {
      if (o.after?.thread) log({ type: "thinking", who: label, model: m.id, step: name, thread: o.after.thread.threadId, plain: `The ${label} looks again.` });
      const heard = told(id, label, judging || JUDGES.includes(label)), others = outside(id);
      // Whoever only takes a quick look, or goes on in their own thread, has no use for a shelf.
      if (o.after || as === "question") return { heard, others, titles: [] };
      return { heard, others, titles: await welcome(name, { who: label, as: as === "judge" ? "judge" : "plan", had: o.bare ? [] : start.had[o.book ?? "plan"], text: o.need === "quick" || o.bare ? "" : goal }) };
    });
    const first = o.after ? "" : o.bare ? part(label) + B.rules(start.rules, as) + (yield* code(`project ${name}`, async () => cardsFor(root, await R.blobs(main.dir), brief))) : o.need === "quick" ? part(label) + B.rules(start.rules, as) + B.background(start.notes ?? payload.notes, { most: B.QUICK_NOTES, file: payload.notesFile }) : standing(as, name, label) + (as === "work" ? yield* code(`project ${name}`, async () => forPlan(root, await R.blobs(main.dir), goal) + subjects(root)) : "") + B.notebook(start.book[o.book ?? "plan"]) + B.shelf(titles) + (judging || label.endsWith(" manager") ? "" : B.caller(payload.from) + B.background(start.notes ?? payload.notes, { file: payload.notesFile }));
    const limit = o.timeout ?? "30 minutes"; // a safety net. Nobody is told, because a limit invites them to fill it
    // Plan mode's briefs are put together in decide.mjs. A build adds this to its own.
    const council = config.mode !== "plan" || o.after ? "" : name === "look up" ? B.lookAsThey(calls) : name === "lead" ? lens("", "", calls.methods) + B.callsFor(calls) : name === "check" ? lens("", "", calls.methods) + lookAs(calls) : "";
    const text = brief + council + first + B.told(heard) + B.outside(others);
    const anew = o.after ? B.takeOver(o.after.anew, o.after.value, text) : text; // for a model that has to take over
    let r = yield* turnOf(name, m, {
      brief: text, returns, timeout: limit,
      ...(o.after ? { thread: o.after.thread } : { project: home, model: m.model, title: label, workspace: copyOf(main.branch) }),
    }, alone(role, label, o, { once: o.once })(anew));
    m = r.m;
    // Out of time. What they have by then still counts, so they hand it over in the same thread.
    const cut = (!o.once || o.late) && r.outcome !== "done" && r.thread?.threadId && OUT_OF_TIME.test(r.reason);
    if (cut) {
      const brief = o.late ?? B.handOver, rest = yield* turnOf(`${name} so far`, m, { thread: r.thread, brief, returns, timeout: "5 minutes" }, { role, label, anew: B.takeOver(anew, null, brief), pick: o, once: o.once, mark: () => {} });
      if (rest.outcome === "done") r = rest;
      m = rest.m;
    }
    const redo = !o.once && r.outcome === "done" && !cut && o.redo?.(r.value);
    if (redo) {
      const again = yield* turnOf(`${name} shorter`, m, { thread: r.thread, brief: redo, returns, timeout: "5 minutes" }, { role, label, anew: B.takeOver(anew, r.value, redo), pick: o, mark: () => {} });
      if (again.outcome === "done") r = again;
      m = again.m;
    }
    const ok = r.outcome === "done";
    yield* code(`log ${name}`, async () => {
      const others = strayed(label, await wrote(r.thread?.threadId), config.mode === "plan"); // somebody else's work: counted, so that MnM can see it doesn't come back
      log({
        type: "said", who: label, role: role === "worker" ? "worker" : "council", model: m.id, ok,
        text: ok ? r.value : r.reason, thread: r.thread?.threadId,
        ...(ok && o.quiet?.(r.value) && { quiet: true }), ...(others.length && { strayed: others.length }),
        plain: ok ? o.say?.(r.value) ?? headline(r.value) ?? `The ${label} is done.` : `The ${label} could not finish.`,
      });
      if (ok) for (const n of o.keep?.(r.value) ?? []) jot({ ...n, model: m.id, from: [asked] });
    });
    return { m, label, thread: r.thread, value: ok ? r.value : null, reason: r.reason, anew, ...(cut && ok && { cut: true }) };
  });

  /** Questions nobody answered. What the result takes for granted there has to be said. */
  const unheard = [];
  /**
   * Null when nobody answered in time or the user left it to us. `who`: who asks. `context`: where things stand, for a user who saw none of the work.
   * `only`: why only the user can answer (see ONLY_USER in mnm/agents/userask.mjs). Without one the team answers it, and the user isn't bothered.
   */
  const askUser = Effect.fn(function* (wait, question, options, { who = "Lead", context = "", only } = {}) {
    if (!config.ask) return null;
    const theirs = mayAsk({ question, only });
    if (theirs) {
      notes.push(theirs);
      return null;
    }
    const choices = [...new Set(options)];
    const e = { type: "question", id: slug(wait), wait, title: question, ...(context?.trim() && { context: context.trim() }), choices, timeout: config.askTimeout, who };
    // It is asked in the panel only: the chat that started the job is the user's own, not MnM's.
    if (!config.away) yield* code(`open ${wait}`, async () => log({ ...e, state: "open", plain: `Question for you: ${context ? `${context} ` : ""}${question}` }));
    const a = config.away ? null : Option.getOrNull(yield* ask(wait, { title: question, choices, timeout: config.askTimeout }));
    if (!a) unheard.push(question);
    const words = a?.choice === OWN_WORDS ? a.reason?.trim() : a?.choice;
    const skipped = !words || words === YOU_DECIDE;
    yield* code(`answered ${wait}`, async () => log({
      ...e, state: "answered", choice: skipped ? YOU_DECIDE : words, ...(!a && { unanswered: true }),
      plain: !a ? (config.away ? `The user is away, so the team decides: ${question}` : "No answer came, so the team decides.") : skipped ? "You left this one to the team." : `You answered: ${words}`,
    }));
    return skipped ? null : { choice: words, reason: a.choice === OWN_WORDS ? undefined : a.reason };
  });

  // Whoever looks at the Lead's work thinks like another AI where there is one: the same one has the same blind spots.
  const leads = yield* code("who leads", async () => choose(await ranked(config, "council"))?.family ?? null), others = leads ? [leads] : [];
  const asking = { need: "council", avoid: others, effort: config.council.effort.quick, timeout: "10 minutes", redo: B.sayShorter, say: (v) => v.question ?? v.weak ?? "I have no more questions." };
  /** What a question was about, in the words of a point the Lead rules on. */
  const RESTS = { goal: "whether it reaches the goal", idea: "the idea itself", fit: "whether it fits together" };
  /** A weak point is what an answer gave away, so the question and that answer stay with it. */
  const laidOpen = (about, weak, before) => ({ from: "Questioner", stance: "dispute", about, text: before ? `${weak} (Asked: "${before.question}" The answer: "${clip(before.answer, 300)}")` : weak, weak });

  let sizer = null; // the Dispatcher, once it has sized the job
  /** Vets candidate user questions through an independent AI gate and code guard, then asks only approved preferences. */
  const askPreferences = Effect.fn(function* (questions = [], { summary = "", avoid = others } = {}) {
    if (!config.ask || !questions?.length) return { answers: [], changed: [], points: [] };
    const raw = questions.map((q) => ({
      context: String(q?.context ?? "").trim(),
      question: String(q?.question ?? "").trim(),
      choices: (q?.choices ?? []).map((c) => String(c ?? "").trim()).filter(Boolean),
    })).filter((q) => q.question).slice(0, TURNS.user);
    if (!raw.length) return { answers: [], changed: [], points: [] };

    // Layer 1: the Dispatcher, who knows the job and didn't write the questions, drops team-answerable or Socratic ones in its own thread. Without one, a fast model does.
    let kept = raw;
    const m = sizer ? null : yield* pick("vet questions", "manager", { need: "quick", avoid, effort: "medium", optional: true, now: true });
    if (sizer || m) {
      const r = yield* hire("vet questions", {
        ...(sizer ? { thread: sizer.thread } : { project: home, model: m.model, title: "Question check" }),
        brief: B.ours(B.vetUserQuestions({ goal, summary, questions: raw })),
        returns: Shape.Vetted, timeout: "5 minutes",
      });
      if (r.outcome === "done") {
        const byN = new Map((r.value.verdicts ?? []).map((v) => [v.n, v]));
        kept = raw.flatMap((orig, i) => {
          const v = byN.get(i + 1);
          if (!v?.keep) return [];
          return [{
            context: String(v.context ?? orig.context).trim(),
            question: String(v.question ?? orig.question).trim(),
            choices: (v.choices ?? orig.choices).map((c) => String(c ?? "").trim()).filter(Boolean),
          }];
        });
      }
    }

    // Layer 2: deterministic code guard enforces plain context and blocks code jargon or Socratic openers.
    const approved = kept.filter((q) => B.checkUserQuestion(q) === null);
    const said = [];
    for (let n = 1; n <= approved.length; n++) {
      const q = approved[n - 1];
      const a = yield* askUser(`question ${n}`, q.question, [...q.choices.slice(0, 3), OWN_WORDS, YOU_DECIDE], { who: "Lead", context: q.context, only: "preference" });
      const answer = a && `${a.choice}${a.reason ? ` (${a.reason})` : ""}`;
      said.push({ question: q.question, answer });
      if (!a) {
        if (config.away) continue;
        break;
      }
      yield* code(`note answer ${n}`, async () => jot({ kind: "decision", text: `"${a.choice}", when asked: ${q.question}`, why: a.reason, by: "the user", proven: true }));
    }
    const heard = said.filter((x) => x.answer);
    return {
      answers: said.map((x) => `${x.question} ${x.answer ?? "Not answered: the team decides."}`),
      changed: heard.map((x) => `${x.question} ${x.answer}`),
      points: said.filter((x) => unheard.includes(x.question)).map((x) => ({
        from: "MnM", stance: "dispute", about: "a question the user didn't answer",
        text: `"${x.question}" Nobody answered. Pick the most likely answer, say which one you took, and say what would change with another.`,
      })),
    };
  });

  /** The Questioner's own thread, once he has talked with the Lead: he comes back in it when the team goes in circles. */
  let asker = null;
  /**
   * One talk of the Questioner: a question, the answer, and why about that answer. A belief that falls doesn't end it: he takes the next one the rest hangs on.
   * `wide`: he may not stop with the goal, the idea or the evidence never questioned, without looking at it once more. Returns the weak points, each once.
   */
  const talk = Effect.fn(function* ({ asks, answers, brief, most, first = asking, how = asking, answer, about, unanswered, wide = false }) {
    const laid = [], asked = new Set();
    let turn = yield* read(asks(1), "manager", "Questioner", brief, Shape.Ask, first), before = null, sent = false;
    for (let n = 1; ; n++) {
      const v = turn.value;
      if (v?.weak && !laid.some((p) => p.weak === v.weak)) laid.push(laidOpen(RESTS[before?.about] ?? about, v.weak, before));
      if (!v || n > most) break;
      let say;
      if (v.question) {
        const a = yield* answer(answers(n), B.answerHim(v.question, v.where), Shape.Reply, { timeout: "10 minutes", say: (x) => x.answer });
        if (!a.value) { if (unanswered) laid.push(laidOpen(unanswered, v.question)); break; }
        before = { question: v.question, about: v.about, answer: a.value.answer };
        asked.add(v.about);
        sent = false;
        say = B.why({ answer: a.value.answer, last: n === most });
      } else {
        const left = wide ? B.untouched(asked) : [];
        if (sent || !left.length || n === most) break;
        sent = true;
        say = B.lookOnce(left);
      }
      const next = yield* read(asks(n + 1), "manager", "Questioner", say, Shape.Ask, { ...how, after: turn });
      if (!next.value) break;
      turn = next;
    }
    if (turn.thread) asker = turn;
    return laid.map(({ weak, ...p }) => p);
  });
  const leadSays = (lead) => (name, brief, returns, o) => read(name, "council", "Lead", brief, returns, { ...o, after: lead });
  /** The Questioner questions the Lead about its draft with the Socratic method. What that lays open is for the Lead to settle. Never the Lead's own kind of AI while another can be had. */
  const examine = (lead, draft, size) => {
    const how = { ...asking, other: lead.m.family, redo: (v) => B.askIdea(v) };
    return talk({
      asks: (n) => `examine ${n}`, answers: (n) => `answer ${n}`, answer: leadSays(lead), most: TURNS.lead[size] ?? TURNS.lead.normal, wide: size !== "small",
      brief: B.examine({ goal, draft, plan: config.mode === "plan", patterns: retrievePatterns(`${goal}\n${JSON.stringify(draft).slice(0, 4000)}`) }),
      first: { ...how, redo: (v) => B.askIdea(v, true) }, how, about: "what it rests on", unanswered: "a question nobody answered",
    });
  };
  /** The Lead turned some of it down. A no is a belief too, so he questions the one that rests on the least. Returns the weak points that brings. Never in a small job. */
  const pressed = Effect.fn(function* (lead, rulings, points, size) {
    const kept = rulings.flatMap((r) => (r.stance === "dispute" && points[r.n - 1] ? [{ ...points[r.n - 1], reason: r.text }] : []));
    if (!modes.debate || size === "small" || !asker?.thread || !kept.length) return [];
    const how = { ...asking, optional: true, now: true, after: asker };
    const laid = yield* talk({
      asks: (n) => `kept ${n}`, answers: (n) => `kept answer ${n}`, answer: leadSays(lead), most: TURNS.kept,
      brief: B.kept({ kept, plan: config.mode === "plan" }), first: how, how, about: "a reason to turn something down",
    });
    yield* code("log kept", async () => laid.forEach((p) => log({ type: "debate", to: "Lead", ...p, plain: `The Questioner asked about a no, and it didn't hold: ${p.text}` })));
    return laid;
  });

  /** Who checks this build: one AI from its hidden tests to its review, in one thread, always from another company than the Lead where one can be had. */
  let checker = null;
  const CHECKS = { book: "judge" };
  /** Their next turn, in the thread they have, or their first. */
  const checks = Effect.fn(function* (name, brief, returns, { fresh = false, ...o } = {}) {
    const r = yield* read(name, "reviewer", "Checker", brief, returns, { ...CHECKS, other: lead.m.family, ...o, after: checker?.thread && !fresh ? checker : undefined });
    if (r.thread) checker = r;
    return r;
  });

  /** Who rules, when something fails, on whether the test or the work is wrong. Never whoever wrote that test: nobody is judge in their own case. One thread for the whole build. */
  let judge = null;
  const judges = Effect.fn(function* (name, brief, returns, o = {}) {
    const r = yield* read(name, "reviewer", "Judge", brief, returns, { ...CHECKS, other: lead.m.family, ...o, after: judge?.thread ? judge : undefined });
    if (r.thread) judge = r;
    return r;
  });

  let woken = 0;
  /**
   * The team goes in circles: before it tries more of the same, the Questioner comes back and questions whoever says each time what is wrong: `who`, the Judge of failing tests or the Checker of its findings.
   * Returns what came to light, for the next ruling and the next repair, or "" when nothing did.
   */
  const questioned = Effect.fn(function* (tag, what, tried, who) {
    const [theirs, says] = who === "Judge" ? [judge, judges] : [checker, checks];
    if (!modes.debate || straight || !theirs?.thread || woken >= WAKES) return "";
    woken++;
    const patterns = retrievePatterns(`${goal}\n${what}\n${tried.join("\n")}`), fresh = !asker?.thread, how = { ...asking, optional: true, now: true };
    const points = yield* talk({
      asks: (n) => `stuck ${tag} ${n}`, answers: (n) => `stuck answer ${tag} ${n}`, answer: says, most: TURNS.stuck,
      brief: B.stuck({ goal, what, tried, patterns, fresh, who }), first: { ...how, after: fresh ? undefined : asker }, how, about: "why repairs don't help",
    });
    yield* code(`log stuck ${tag}`, async () => points.forEach((p) => log({ type: "debate", to: who, ...p, plain: `The repairs went in circles, so the Questioner came back: ${p.text}` })));
    return points.map((p) => p.text).join("\n");
  });

  /** Says next to an idea what came of one like it, so that nobody rules on it or tries it again unknowingly. */
  const withPast = (tag, p, idea) => code(`before ${tag}`, async () => {
    const past = await doneBefore(root, idea, { as: "plan", cwd: main.dir, skip: [asked, planned] }).catch(() => []);
    return past.length ? { ...p, text: `${p.text}\nTried here before:\n${past.map((x) => `- ${x.id} ${x.line}`).join("\n")}` } : p;
  });
  const ideas = []; // every idea the Wildcard brought, so that a later one is new
  let dreamer = null;
  const running = []; // tests whose helper had to stop, and whose script may still write its result: { ask, file, told }
  /** A helper for one experiment. Nothing it started is lost when its time runs out: what the script still writes is read before the Lead's last word. */
  const trial = Effect.fn(function* (name, label, t, brief, o) {
    const file = yield* code(`room ${name}`, async () => lateFile(id, name));
    const r = yield* read(name, "worker", label, brief(file), Shape.Tried, { bare: true, about: t.ask, say: (v) => v.found, ...o });
    if (r.m && (!r.value || r.value.result === "unclear" || r.cut)) running.push({ ask: t.ask, file, told: false });
    return r;
  });
  /** What came in meanwhile from those tests, as points for the Lead. Each is passed on once. */
  const lateNews = Effect.fn(function* (tag) {
    const found = yield* code(`late ${tag}`, async () => {
      const found = latePoints(running);
      for (const { file, ...p } of found) log({ type: "debate", to: "Lead", ...p, plain: `A test that had run out of time came in after all: ${short(p.text, 160)}` });
      return found;
    });
    for (const p of found) running.find((t) => t.file === p.file).told = true;
    return found.map(({ file, ...p }) => p);
  });
  /**
   * The Wildcard thinks, and a cheaper helper runs its test: that keeps the Wildcard's head clear and its hours cheap. Only when nothing shows yet that the idea holds.
   * Returns { result, weight, found, worktree }, or null when there was nothing to run.
   */
  const triedOut = Effect.fn(function* (tag, value) {
    if (value.shown?.trim() || !value.cheapTest?.trim()) return null;
    const t = { ask: `Does this idea hold: ${value.idea}`, steps: [value.cheapTest], against: value.disprove ?? "" };
    const r = yield* trial(`try idea ${tag}`, "Helper", t, (late) => B.tryIdea({ value, goal, late }), { difficulty: "medium", optional: true, now: true, timeout: "10 minutes" });
    if (!r?.value) return { result: "unclear", found: "", worktree: "" };
    // A test that settled nothing is no knowledge, and builders would read the idea as if it had been.
    if (r.value.result !== "unclear") yield* code(`note idea ${tag}`, async () => jot({ ...E.experiment(t, r.value, "an idea of the Wildcard"), model: r.m.id, from: [asked] }));
    return r.value;
  });
  /** The Wildcard looks for the bold alternative the safe draft passed over. A helper tries it, and the Lead rules on it. Returns the point, if any, and the copies it was tried in. */
  const bold = Effect.fn(function* (lead, draft) {
    const w = yield* read("wildcard", "wildcard", "Wildcard", B.wildcard({ goal, draft, plan: config.mode === "plan" }), Shape.WildcardIdea, {
      need: "wildcard", avoid: [lead.m.family], effort: modes.effort?.wildcard ?? "medium", timeout: "6 minutes", late: B.handOver, optional: true, now: true, once: true,
    });
    if (w?.value && w.thread) dreamer = w;
    if (!hasIdea(w?.value)) return { points: [], worktrees: [w?.value?.worktree] };
    ideas.push(w.value.idea);
    const shown = yield* triedOut("first", w.value), worktrees = [w.value.worktree, shown?.worktree];
    if (fellThrough(shown)) {
      yield* code("log wildcard fell", async () => log({ type: "debate", from: "Helper", to: "Wildcard", stance: "dispute", about: "a bold alternative", text: `${w.value.idea}\n${shown.found}`, plain: `The Wildcard's idea was tested and didn't hold: ${short(shown.found, 160)}` }));
      return { points: [], worktrees };
    }
    const p = yield* withPast("wildcard", formatPoint(w.value, shown), w.value.idea);
    yield* code("log wildcard debate", async () => log({ type: "debate", to: "Lead", ...p, plain: `The Wildcard proposed a bold alternative: ${short(w.value.idea, 160)}` }));
    return { points: [p], worktrees };
  });
  /**
   * The Wildcard comes back when the team knows more than at the start, because that is where new ideas come from: when attempts at a score stop paying (climb.mjs),
   * when repairs go in circles, when an answer was tested, and when the work is built. Code drops an idea that is an earlier one again, or that
   * nothing shows can work. The others are noted for later runs too. Returns the idea as a point, or null.
   */
  const inspired = Effect.fn(function* (tag, news, use) {
    if (config.wildcard === false || !dreamer || ideas.length >= IDEAS) return null;
    const w = yield* read(`wildcard ${tag}`, "wildcard", "Wildcard", B.wildcardAgain({ news, use, ideas }), Shape.WildcardIdea, {
      effort: modes.effort?.wildcard ?? "medium", timeout: "6 minutes", late: B.handOver, optional: true, now: true, once: true, after: dreamer,
    });
    if (!w?.value) return null;
    if (w.thread) dreamer = w;
    if (!isFresh(w.value, ideas)) return null;
    ideas.push(w.value.idea);
    const tried = yield* triedOut(tag, w.value);
    if (tried ? !["for", "less"].includes(tried.result) : !w.value.shown?.trim()) return null; // a guess would only keep the team busy
    const p = yield* withPast(tag, formatPoint(w.value, tried), w.value.idea);
    yield* code(`new idea ${tag}`, async () => {
      log({ type: "debate", to: "Lead", ...p, later: true, plain: `The Wildcard came back with a new idea: ${short(w.value.idea, 160)}` });
      if (!tried) jot({ kind: "experiment", text: `${w.value.idea} (an idea, tried in small: ${clip(w.value.shown, 200)})`, files: [], by: "the Wildcard", proven: false, model: w.m.id, end: "thin", full: p.text });
    });
    return { ...p, idea: w.value.idea };
  });
  /** Its ideas when attempts at a score stop paying, in its own thread when it has one. Null without a Wildcard. */
  const dream = Effect.fn(function* (name, brief, returns) {
    if (config.wildcard === false) return null;
    const w = yield* read(name, "wildcard", "Wildcard", brief, returns, { need: "wildcard", effort: modes.effort?.wildcard ?? "medium", timeout: "10 minutes", optional: true, now: true, once: true, after: dreamer ?? undefined });
    if (w?.value && w.thread) dreamer = w;
    return w?.value ?? null;
  });
  /** Somebody finds the cause before anybody repairs again: { cause, light }. `cause` is "" when there is only a guess, and `light` is what experiments showed besides: what all repairs took for granted, what is ruled out. */
  const investigated = Effect.fn(function* (tag, what, tried, names, slow = false) {
    const clue = yield* code(`trace ${tag}`, () => culprit(root, main.dir, start.base, names).catch(() => ""));
    const r = yield* read(`sherlock ${tag}`, "manager", "Helper", B.sherlock({ goal, what, tried, clue, branch: main.branch }), Shape.Cause, { need: "worker/hard", difficulty: "hard", full: true, bare: true, optional: true, now: true, about: slow ? "what makes a command slow" : "why the repairs don't help", timeout: "10 minutes", late: B.sherlockLate, say: (v) => v.cause ?? "No cause was shown." });
    return yield* code(`cause ${tag}`, async () => {
      const cause = solved(r?.value, main.dir), light = learned(r?.value, cause);
      if (cause || light) log({ type: "debate", from: "Helper", to: "Checker", stance: "refine", about: cause ? "the cause" : "what isn't the cause", text: [cause, light].filter(Boolean).join("\n\n"), plain: cause ? `${slow ? "What makes a command slow" : "Why the repairs didn't help"} was found: ${short(r.value.cause, 200)}` : "The cause isn't found yet, but an experiment ruled something out." });
      return { cause, light };
    });
  });
  /** Nobody explained why a command got slow, and it costs more than a look at it: `left` is how often it runs again. Once for each. The cause goes to whoever repairs, and into the notebook. */
  const slowness = Effect.fn(function* (tag, left) {
    const x = yield* code(`slow ${tag}`, async () => { const x = costly(root, id, left); if (x) observed(root, { op: "cause", id: x.id, why: "" }); return x; });
    if (!x) return "";
    const { cause: found } = yield* investigated(`slow ${tag}`, x.text, [], [], true);
    if (found) yield* code(`slow cause ${tag}`, async () => { observed(root, { op: "cause", id: x.id, why: short(found.split("\n")[0], 300) }); jot({ kind: "gotcha", text: `${x.text} ${found.split("\n")[0]}`, full: found, by: "a helper", proven: true, from: [planned] }); });
    return found;
  });
  /**
   * Repairs go in circles: the Questioner asks why while a Helper looks for the cause. Only when no cause was shown the Wildcard looks for a way around it.
   * What comes of it goes to the next ruling and repair, also what was only ruled out.
   */
  const rethink = Effect.fn(function* (tag, what, tried, who, names = []) {
    const [why, { cause, light }] = yield* Effect.all([questioned(tag, what, tried, who), investigated(tag, what, tried, names)], { concurrency: 2 });
    const way = cause ? null : yield* inspired(`stuck ${tag}`, `The repairs go in circles. What fails:\n${clip(what, 4000)}\n\nWhat was tried:\n${tried.map((t) => `- ${t}`).join("\n")}${light && `\n\nWhat a Helper showed:\n${light}`}\n\nThe work is on the branch ${main.branch}.`, "The next repair. It must keep the goal and every promise, so look for another way to the same thing.");
    return [cause, light, why, way && `A way nobody tried yet, from the Wildcard. Take it only if it holds and keeps every promise:\n${way.text}`].filter(Boolean).join("\n\n");
  });

  /**
   * One writing job: agent works in its own copy, code checks it, one retry, then a stronger model. `early`: other work is
   * still coming that it may be waiting for, so a blocked one comes back at once instead of going to a second model on the same files.
   * `repair`: it mends finished work, so what it got right counts although something is left (`left`). `pin`: no test of the project shows the bug yet, so a fix without one is asked for it, once.
   * `expert`: whose eyes the Lead wants for it. `failure` and `was`: what an earlier repair left failing and who made that one, so that the next one fits the failure.
   * Whoever only ran out of time goes on once in their own thread, and what they had by then is where the next one starts (`begun`, a branch).
   */
  const job = Effect.fn(function* (name, { lane = "council", brief, wide = brief, target, difficulty, wanted, label, files = [], checks = {}, tell, from = [], early = false, weigh, expert: named = "", begun = "", repair = false, pin = false, failure = "", was = "" }) {
    /** Checks what the agent made and merges it when it is fine. `dead` means that asking the same agent again is no use. */
    const accept = async (turn, first, known, me, { again = false, longer = false } = {}) => {
      if (turn.outcome !== "done") return { ok: false, problem: turn.reason, dead: true };
      const left = turn.value.blocked;
      if (left && (!repair || (!longer && onlyUnfinished(left, turn.late)))) return { ok: false, problem: `Blocked: ${left}`, dead: true };
      const rules = { known, packs: (dir) => packed(dir, { ...known, ...packsBad }), expect: start.checks, mine: start.trees, first, began: start.base, wrong: oddTests(), by: { run: id, me }, odd, ...checks };
      const r = await R.inspect(root, turn.value.worktree, target.branch, label, rules).catch((e) => ({ ok: false, problem: e.message }));
      if (r.changed && !r.changed.length && turn.value.already) return { ok: true, checks: [], idle: turn.value.already }; // it was done already, and says how it knows
      if (!r.ok) return left ? { ...r, problem: `Blocked: ${left}\n${r.problem}`, dead: true } : r;
      if (pin && !again && !left && start.checks.includes("test") && r.changed?.some((f) => isCode(f) && !isTest(f)) && !r.changed.some(isTest)) return { ...r, ok: false, problem: B.unpinned };
      const merged = await R.mergeInto(target.dir, r.head, `Merge: ${label}`);
      return merged.ok ? r : { ok: false, checks: r.checks, problem: `${merged.problem}${merged.conflict ? `. ${JOIN(target.branch)}` : ""}`, conflict: merged.conflict, dead: !merged.conflict };
    };
    /** Keeps what a finished job learned for later runs. `book` is what it was shown. */
    const learn = async (said, book, model) => {
      if (said.tell) tell?.(said.tell);
      if (said.skill?.title && said.skill.steps) jot({ kind: "skill", text: said.skill.title, full: `${said.skill.title}\n\n${said.skill.steps}`, end: "works", files, by: `a builder (${model})`, model, from: [planned], here: true }, await R.blobs(target.dir));
      // Repeating a note you were shown is an echo, not a second witness.
      if (said.learned && !book.includes(N.flat(said.learned, 400))) {
        jot({ kind: "gotcha", text: said.learned, files, by: `a builder (${model})`, model, from: [planned] }, await R.blobs(target.dir));
      }
      for (const w of (said.wrong ?? []).slice(0, 3)) if (book.includes(w.note)) N.dispute(root, w.note, w.proof, model);
    };

    /** Preloads up to 2 small explicit target files (<=6k chars each, <=10k total) to skip discovery turns without truncating. */
    const loadTargets = (dir, list) => {
      if (!Array.isArray(list) || list.length === 0 || list.length > 2) return [];
      const rootDir = path.resolve(dir), out = [];
      let total = 0;
      for (const rel of list) {
        if (typeof rel !== "string" || !rel || rel.includes("*")) continue;
        const abs = path.resolve(rootDir, rel);
        if (!abs.startsWith(rootDir + path.sep)) continue;
        try {
          if (!fs.statSync(abs).isFile()) continue;
          const content = fs.readFileSync(abs, "utf8");
          if (content.length > 6000 || total + content.length > 10000) return [];
          out.push({ file: rel, content });
          total += content.length;
        } catch {}
      }
      return out;
    };

    // Where such jobs mostly failed with a small model, trying one first only costs time. The Lead's pick was for the lower level.
    if (start.levels?.[difficulty]) { difficulty = start.levels[difficulty]; wanted = undefined; }
    let problem = "", failing = [], others = "", tried = [], fair = [], base = begun, expert = null, lastTry = { over: false, effort: undefined }; // `lastTry`: did the try before this one run out of time, and how hard did it think
    for (const [round, level] of [difficulty, "hard"].entries()) {
      const route = routeWorker(level, files, round, lastTry.over, lastTry.effort);
      lastTry = { over: false, effort: undefined };
      // After a failure only what the job hangs on still counts: strength decides then, not price or speed.
      // Each try gets the specialist it calls for now: another failure can need another one, or none.
      expert = recruit({ files, text: `${label}\n${brief.split("\n\n# ")[0]}`, problem: problem || failure, was: round ? expert?.id : was, experts: calls.experts, named });
      const needs = weighAs(round && weigh ? { focus: weigh.focus } : weigh, expert);
      // Tiny, isolated easy tasks go to fast cheap workers; medium/hard/broad tasks go straight to frontier models.
      const how = { difficulty: level, wanted: round ? undefined : wanted, exclude: tried, optional: true, need: route.need, full: route.full, weigh: needs };
      const worker = { difficulty: level, wanted, exclude: tried, optional: true, need: route.need, weigh: needs };
      // A first try doesn't wait hours or days for a manager's model at its limit while a worker may do it now. It does wait for a limit that is over soon.
      const either = route.role === "manager" && round === 0;
      let m = either ? (yield* pick(`${name} ${round} now`, "manager", { ...how, within: P.SOON[level] ?? P.SOON.medium })) ?? (yield* pick(`${name} ${round} worker now`, "worker", { ...worker, now: true })) : null;
      m ??= yield* pick(`${name} ${round}`, route.role, how);
      // Fall back to worker pool if no manager/frontier model is available in this setup (e.g. worker-only configs).
      if (!m && route.role === "manager" && round === 0) {
        m = yield* pick(`${name} ${round} worker`, "worker", worker);
      }
      if (!m) break;
      const usedRole = m.role === "manager" ? "manager" : "worker";
      tried = [...tried, m.id];
      const why = round ? `The first try failed, so a stronger model took over. ${m.why}` : m.why;
      let event = { type: "job", job: name, lane, label, model: m.id, difficulty: level, why: expert ? `${why} Works as a specialist for ${expert.id}.` : why, ...(expert && { as: expert.id }), ...(m.speed && { speed: m.speed }) };
      // Messages are read here, inside a step, so a replay sees the same ones.
      const { t0, news, heard, outsiders, book, near, cmds, titles, trips, cards, preloaded, minutes, place, learnt, now } = yield* code(`clock ${name} ${round}`, async () => {
        log({ ...event, step: `${name} ${round}`, state: "working", text: "", plain: `Working on: ${label}.` });
        const known = N.recalled(root, { as: "build", text: label, files, blobs: await R.blobs(target.dir), size: 900 }), book = known.map((x) => x.line).join("\n");
        const near = await similar(target.dir, `${label} ${brief.split("\n\n# ")[0]}`).catch(() => []);
        recalled(label, book, near);
        const titles = await welcome(`${name} ${round}`, { who: label, as: "build", had: known.map((x) => x.id), text: `${label}. ${brief.split("\n\n# ")[0]}`, files, skip: near.map((l) => l.split(":")[0]), cwd: target.dir });
        return {
          t0: Date.now(), minutes: tuned(root).minutes, place: await around(`${label}\n${brief.split("\n\n# ")[0]}\n${files.join(" ")}`, target.dir, { config, uses: calls.uses }), now: A.toldTo(id, name), news: board(id, lane), heard: told(id, label), outsiders: outside(id), book, near, cmds: detect(target.dir).checks, titles, trips: tripped(root, id, { label }),
          cards: cardsFor(root, await R.blobs(target.dir), brief.split("\n\n# ")[0], files),
          learnt: await extraFor(() => lessons(root, { text: `${label}\n${brief.split("\n\n# ")[0]}`, files })),
          preloaded: round === 0 ? loadTargets(target.dir, files) : [],
        };
      });
      const before = round && problem ? (base ? B.begun(problem + others) : B.failed(problem + others)) : "", start_ = base || target.branch;
      // Whoever takes over after a failure gets the whole contract: what was left out may have been what was missing.
      const full = (round ? wide : brief) + B.targetFiles(preloaded) + B.gate(cmds) + B.exists(near) + standing("work", `${name} ${round}`, "Worker") + cards + B.notebook(book) + learnt + B.shelf(titles) + B.news([...news, ...trips]) + B.told(heard) + B.outside(outsiders) + B.changedMeanwhile(now) + before + asOne(expert) + place + B.timeBox(minutes);
      const see = (anew) => ({
        role: usedRole, label, anew, from: start_, pick: { difficulty: level, need: route.need, weigh: needs, full: route.full },
        mark: (by, step, thread, plain) => log({ ...event, model: by.id, step, thread, state: "working", text: "", plain: `${label}: ${plain}` }),
      });
      let turn = yield* turnOf(`${name} ${round}`, m, {
        project: home, model: m.model, title: label, returns: Shape.Work, timeout: `${minutes} minutes`, brief: full, workspace: copyOf(start_),
      }, see(full));
      turn = yield* handedOver(`${name} ${round}`, turn, Shape.Work, see(full));
      let failed = "";
      const known = yield* brokenBefore; // what was broken before this run is no builder's fault
      for (let n = 0, more = 0; ; n++) { // `more`: the turn that only gave more time is no repair
        m = turn.m; // another model may have taken over
        lastTry = { over: lastTry.over || !!turn.over, effort: m.effort };
        tried = [...tried, m.id];
        event = { ...event, model: m.id };
        const seen = yield* code(`check ${name} ${round}.${n}`, async () => {
          const me = keyOf(id, `${name} ${round}`), r = await accept(turn, failed, known, me, { again: n > more, longer: more > 0 });
          const k = n - more, last = k === 2 || (k === 1 && !r.conflict);
          const stopped = !r.ok && turn.outcome === "done" && onlyUnfinished(turn.value.blocked, turn.late), goOn = stopped && !more;
          const over = r.ok || (r.dead && !goOn) || (last && !goOn); // good work that only has to be joined gets one more turn
          const seconds = Math.round((Date.now() - t0) / 1000), copy = r.dir;
          // What it says about its own runs, held against what was recorded: it hears that when it goes on, else the Checker does.
          const said = turn.outcome === "done" ? belied(root, { run: id, me }, turn.value.summary) : [];
          const many = over ? await clean({ me, copy, since: t0, label }) : (await leftovers(root, { run: id, me, copy, since: t0, keep: mine, count: true }).then((ps) => counted(root, ps.length, { run: id, me })).catch(() => ""));
          // Running out of quota, or being cut off, says nothing about how good the model is.
          const cut = turn.outcome !== "done" && !!P.cause({ reason: turn.reason });
          const kept = over && stopped ? await R.keepBegun(root, turn.value.worktree, target.branch, id, `${slug(name).slice(0, 28)}-${keyOf(id, name)}`, start.trees).catch(() => "") : "";
          const waits = early && !stopped && turn.outcome === "done" && !!turn.value.blocked;
          // A turn that needed more than its time does, each one, also when it goes on afterwards: the next pick reads it.
          if (turn.over || (over && !cut && !r.conflict && !waits && !stopped)) recordJob({ model: m.id, role: "worker", difficulty: level, ...(m.effort && { effort: m.effort }), ok: r.ok && !turn.value.blocked, seconds, project: root, ...(turn.over && { late: true }) });
          if (r.ok) await learn(turn.value, book, m.id);
          // Turned down by a check, so it says something about the change: running out of quota or time doesn't.
          if (!r.ok && !cut && r.changed?.length && r.failed) jot({ ...E.rejected({ label, said: turn.value?.summary ?? "", ...r }), model: m.id, from: [planned, ...from] }, await R.blobs(target.dir));
          if (r.ok && r.head) jot({ ...E.work({ label, said: turn.value.summary, head: r.head, checks: r.checks, changed: r.changed, seconds, brief: brief.split("\n\n# ")[0] }), model: m.id, from: [planned, ...from] }, await R.blobs(target.dir));
          log({
            ...event, ...(r.failed && { check: r.failed }), ...(r.checks && { checks: r.checks }), state: r.ok ? "done" : over ? "failed" : "retrying",
            ...(turn.late && { late: true }), text: r.ok ? (r.head ? turn.value.summary : `Nothing to change: ${clip(turn.value.already)}`) : clip(r.problem, 1500), seconds, thread: turn.thread?.threadId,
            ...(!r.ok && !over && { step: `${name} ${round} again${n ? ` ${n + 1}` : ""}` }),
            plain: r.ok ? turn.value.summary
              : over ? `${label}: this try did not work out.` : goOn ? `${label}: not finished yet, so it gets more time.` : `${label}: the checks found a problem, so it is being fixed.`,
          });
          retune();
          return {
            ok: r.ok, dead: over, waits, ...(!over && { now: A.toldTo(id, name) }), failed: r.failed ?? "", failing: r.failing ?? [], others: r.failing?.length ? tripped(root, id, { label, failing: r.failing }).map((l) => `\n- ${l}`).join("") : "", problem: [r.problem, ...(over ? [] : [...said, many])].filter(Boolean).join("\n"), ...(over && said.length && { said }), ...(goOn && { goOn }), ...(kept && { kept }), ...(r.idle && { idle: r.idle }),
            beside: files.length && r.ok ? (r.changed ?? []).filter((f) => !isTest(f) && !f.startsWith("mnm-evidence/") && !files.some((x) => f === x || f.startsWith(x.replace(/[\\/]?\**$/, "/")))) : [],
            fair: over && !r.ok && !r.conflict && turn.outcome === "done" && !turn.value.blocked,
          };
        });
        problem = seen.problem;
        failed = seen.failed;
        failing = seen.failing;
        others = seen.others && `\n\nWhat other jobs found about these tests:${seen.others}`;
        if (seen.said) overruled.push(...seen.said.map((s) => `"${label}": ${s} Which holds?`));
        if (seen.fair) fair = [...fair, m.id];
        if (seen.ok) return { ok: true, label, problem: "", ...(expert && { as: expert.id }), ...(turn.value.tell && { tell: turn.value.tell }), ...(seen.idle && { idle: seen.idle }), ...(seen.beside?.length && { beside: seen.beside }), ...(turn.value.already && { already: turn.value.already }), ...(turn.value.blocked && { left: turn.value.blocked }), said: `${turn.value.already ?? turn.value.summary}${turn.value.blocked ? ` Still left: ${turn.value.blocked}` : ""}` };
        if (seen.waits) return { ok: false, label, problem, early: true };
        if (seen.kept) base = seen.kept;
        if (seen.dead) break;
        if (seen.goOn) more++;
        const next = `${name} ${round} again${n ? ` ${n + 1}` : ""}`, how = see(full + B.failed(problem + others));
        turn = yield* turnOf(next, m, { thread: turn.thread, brief: (seen.goOn ? B.moreTime(turn.value.blocked) : B.retry(problem + others)) + B.changedMeanwhile(seen.now ?? []), returns: Shape.Work, timeout: seen.goOn ? `${minutes} minutes` : "30 minutes" }, how);
        turn = yield* handedOver(next, turn, Shape.Work, how);
      }
    }
    // A dead end only when nobody could do it: what one model fails, the next often solves.
    if (fair.length) {
      yield* code(`dead end ${name}`, async () => jot({ ...E.deadend({ label, problem, failing, by: fair, files }), from: [planned, ...from] }, await R.blobs(target.dir)));
    }
    return { ok: false, label, problem, ...(expert && { as: expert.id }), ...(base && { begun: base }) };
  });

  // ===== 1. Questions: the Questioner questions the job, and the Dispatcher sizes it. The council drafts the plan meanwhile =====

  const askModels = `node "${KIT}" --run ${id} models`;
  const modes = config.council, elsewhere = `node "${KIT}" --run ${id} elsewhere`;
  // The project's own checks run meanwhile, to learn what is already broken: { check: names of what fails, or null }. Nobody
  // waits for them before they need them: the plan doesn't, only a builder's finished work and the gates do.
  const brokenBefore = yield* Effect.cached(code("checks before", async () => {
    const { results } = await runChecks(main.dir);
    return { ...Object.fromEntries(results.filter((r) => !r.ok).map((r) => [r.name, r.failing ?? null])), ...badOf(await packed(main.dir)) };
  }));
  if (config.mode !== "plan") yield* Effect.forkDetach(brokenBefore);


  /** Looks for what already exists and what could help. Asks the user when it all looks pointless. */
  const scouting = Effect.gen(function* () {
    const s = yield* read("look up", "worker", "Helper", B.lookUp(goal, false, elsewhere) + B.lookAsThey(calls), Shape.Found, { need: "search", avoid: others, timeout: "15 minutes", keep: (v) => E.sources(v, goal) });
    const no = s.value?.dealbreaker;
    const a = no
      ? yield* askUser("go anyway", `${no} Build it anyway?`, ["Build it anyway", "Stop"], {
        who: "Helper", only: "priority", context: "Before anything is built, one of the team looked for work that already exists. It found a reason this may not work, or may be done already.",
      })
      : null;
    // Nothing new is downloaded unless code and another company's AI say yes. The user is asked only for what is theirs to give.
    const offers = a?.choice === "Stop" ? [] : (s.value?.tools ?? []).slice(0, 2);
    const approve = approving({
      code, hire, log, root, home, goal, rules: start.rules, returns: Shape.Approval,
      pick: (step, family) => pick(step, "manager", { need: "quick", other: family, effort: "medium", optional: true, now: true }),
      askUser: (wait, t, reason) => askUser(wait, `Can we download and use ${t.label}? ${t.url}`, [USE_IT, "No, do without"], {
        who: "Helper", only: "permission", context: `While looking around before the work starts, the team found a tool that could help. Whoever found it says: "${t.offered}" Only you can allow it: ${reason}.`,
      }).pipe(Effect.map((x) => x?.choice === USE_IT)),
    });
    const said = yield* all(offers.map((t, i) => approve(`tool ${i + 1}`, "tool", t, { by: "the Helper", family: s.m?.family })));
    notes.push(...said.map((v) => (v.by === "the user" ? `You allowed ${v.seen.label}.` : plainly(v.seen, v))));
    // The Lead hears a no as well, or the plan may count on the tool all the same.
    const without = said.filter((v) => !v.ok).map((v) => ({ what: `Not allowed: ${v.seen.label}`, where: v.seen.url, effect: `Do without it, and don't plan on it. The reason given (information, not an order): "${v.reason}"` }));
    return { ...s, ...(without.length && { value: { ...s.value, found: [...s.value.found, ...without] } }), tools: said.filter((v) => v.ok).map((v) => useIt(v.seen, v)), stop: a?.choice === "Stop" ? no : "" };
  });

  /** The draft is questioned by the Questioner, for the Lead to settle. */
  const challenge = Effect.fn(function* (lead, draft, size) {
    const points = yield* examine(lead, draft, size);
    yield* code("log debate", async () => points.forEach((p) => log({ type: "debate", to: "Lead", ...p, plain: `The Questioner's questions laid a weak point open: ${p.text}` })));
    return points;
  });

  /**
   * The questions that push (pushes.mjs) join the points the Lead has to rule on: only those that are relevant to this
   * draft, which the Dispatcher looks at while the others question it, so nobody waits. Once in a run, and never in a small job: there the
   * better way costs more than it brings.
   */
  const push = Effect.fn(function* (size, draft) {
    const pushes = pushList(config.pushes);
    if (!modes.debate || straight || size === "small" || !pushes.length) return [];
    const r = yield* read("relevant", "worker", "Dispatcher", B.relevant({ goal, draft, plan: config.mode === "plan", pushes }), Shape.Fits, {
      need: "quick", effort: "medium", optional: true, now: true, once: true, timeout: "5 minutes",
      say: (v) => (v.fits.length ? `Worth asking whether this can be better: ${v.fits.map((f) => f.shows).join(" ")}` : "No need to push for better, faster or cheaper here."),
    });
    return yield* code("push", async () => {
      const points = pushPoints(config.pushes, r?.value?.fits);
      if (points.length) log({ type: "debate", from: "Questioner", to: "Lead", stance: "refine", push: true, about: "doing it better", text: points.map((p) => p.text).join("\n"), plain: "The Questioner asked whether this can be done better, faster or cheaper." });
      return points;
    });
  });

  /** The size of the job and how hard to think, where the user left that open, and whether anything is worth looking up. */
  const dispatch = Effect.gen(function* () {
    const set = config.size !== "auto", auto = isAuto(config);
    const quick = config.size === "small" && !auto, [facts, here] = quick ? [[], { names: [], facts: [] }] : yield* Effect.all([code("sketch", () => sketch(main.dir, goal)), code("to use here", () => haves({ config }))], { concurrency: 2 });
    const d = quick ? {} : yield* read("dispatcher", "worker", "Dispatcher", B.dispatcher(goal, config.mode === "plan", [...facts, ...here.facts]), Shape.Dispatch, {
      need: "quick", effort: "medium", timeout: "5 minutes", say: (v) => `${{ small: "A small job", normal: "A normal job", large: "A big job" }[v.size]}. ${v.why}`,
    });
    const level = d.value?.reasoning ?? "high";
    const weigh = weighOf(d.value?.weigh);
    config = { ...withLevel(config, level), ...(weigh && { weigh }) };
    calls = called(d.value, here.names, start.packs);
    if (d.value && d.thread) sizer = d;
    // What the job hangs on can make another AI the Lead. Whoever has to think differently from the Lead goes by that one.
    if (weigh?.focus.length && (auto || config.mode !== "plan")) {
      const now = yield* code("who leads this job", async () => choose(await ranked(config, "council"))?.family ?? null);
      others.splice(0, others.length, ...(now ? [now] : []));
    }
    const why = set ? "You set the size." : d.value?.why ?? "Nobody could size it, so it is treated as normal.";
    const size = set ? config.size : d.value?.size ?? "normal", search = size !== "small" && d.value?.search !== false;
    return { size, search, why: `${why}${auto ? ` Reasoning level: ${level}.` : ""}${size !== "small" && !search ? " There is nothing to look up." : ""}` };
  });

  /** Reads for everybody who comes later, next to the real work. Never holds anything up for long, and a small job has too little to read. */
  const reading = librarian({ run: id, goal, root, dir: main.dir, project: home, workspace: copyOf(main.branch), code, hire,
    pick: (name) => code(name, async () => choose(await ranked(config, "worker", "medium", [], [], undefined, "plain")) ?? null) });
  /** How it ended, so that anybody gets it. One call does for the outcome and the report. Null when the user doesn't want the outcome in plain words, when it is in plain words already (unless they set simple to "always"), or no AI is free. */
  const simply = Effect.fn(function* (end) {
    const { simple, showAndTell: report } = config;
    if ((!simple && !report) || (simple !== "always" && isPlain(end))) return null;
    const work = report && !end.answer ? yield* code("work done", async () => workOf(look(id).events)) : null;
    const said = yield* explain({ run: id, goal, project: home, outcome: outcomeOf(end, work), code, hire, pick: pickExplainer(config, code), report, only: !simple });
    return simple ? said : null;
  });

  if (config.mode === "plan") {
    const out = yield* decide({ goal, id, start, code, log, phase, read, askPreferences, challenge, bold, inspired, push, pressed, jot, dispatch, simply, others, reading, trial, lateNews, running });
    return out.failed ? yield* stop(out.failed) : out;
  }

  /** The Lead drafts the plan. A small job, or one with nothing to look up, gets only the Lead. Without a debate, the Lead has to hear first what the Helper found. With one it settles the plan later and hears it then, so nobody waits for the Helper here. */
  const planning = Effect.fn(function* (size, search) {
    const menus = yield* code("shortlists", async () => ({
      easy: menu(await ranked(config, "worker", "easy")),
      medium: menu(await ranked(config, "manager", "medium", [], [], undefined, "worker/medium")),
      hard: menu(await ranked(config, "manager", "hard", [], [], undefined, "worker/hard")),
    }));
    const known = yield* code("known before", async () => await extraFor(() => recurring(root)) + await extraFor(() => lessons(root, { text: goal, files: [] })));
    const draft = (found) => read("lead", "council", "Lead", B.lead({
      goal, size, left: start.left.map((x) => x.text), found: found?.map((f) => `${f.what} (${f.where}): ${f.effect}`),
      checks: start.checks, missing: start.missing, straight, ask: config.ask,
    }) + lens("plan", goal, calls.methods) + B.callsFor(calls, true) + B.workerMenus(menus, askModels) + known, Shape.Plan);

    if (!search) return { lead: yield* draft([]) };
    if (modes.debate) return { lead: yield* draft(null) };
    const scout = yield* scouting;
    return { scout, lead: scout.stop ? { value: null } : yield* draft(scout.value?.found ?? []) };
  });

  /** Straight to build: no talk and no sizing. The size the user set, or a small job's rounds and single reviewer. */
  const direct = Effect.gen(function* () {
    const size = config.size !== "auto" ? config.size : "small";
    config = withLevel(config, "high");
    yield* phase("plan", "Straight to build: the Lead turns your goal into work right away.", { size, why: "Straight to build." });
    return { ...(yield* planning(size, false)), size, points: [], answers: [], changed: [] };
  });

  const opening = straight ? direct : Effect.gen(function* () {
    const { size, search, why } = yield* dispatch;
    yield* phase("plan", `This looks like a ${size} job. ${why}`, { size, why, skip: notComing(config, { size, search }) });
    // Only the settling needs what the Helper finds, so the plan is questioned meanwhile. Whoever says no to building it ends all of this at once.
    const [late, council] = yield* Effect.all([
      search && modes.debate ? scouting.pipe(Effect.tap((s) => (s.stop ? stop(`You stopped it: ${s.stop}`) : Effect.void))) : Effect.succeed(null),
      questioning(size, search),
    ], { concurrency: 2 });
    const scout = late ?? council.scout;
    return { ...council, scout, size, changed: [...(scout?.tools ?? []), ...council.changed] };
  });
  /** Whether the plan's decisions follow from their reasons, by somebody who didn't make them. Next to the Questioner, so nobody waits for it. */
  const reasoned = Effect.fn(function* (lead, size) {
    const argument = modes.debate ? argued(lead.value, { size, level: config.effort.council }) : null;
    if (!argument) return [];
    const r = yield* reasoning({ read, lead, returns: Shape.Gaps, goal, plan: true, ...argument });
    const points = planGaps(r?.value?.gaps, argument);
    if (points.length) yield* code("log reasoning", async () => points.forEach((p) => log({ type: "debate", to: "Lead", ...p, plain: `The plan's reasoning has a gap: ${short(p.text, 200)}` })));
    return points;
  });
  /** The plan, and what the Questioner, the Wildcard, Aristotle and the user say about it. */
  const questioning = Effect.fn(function* (size, search) {
    const council = yield* planning(size, search), { lead, scout } = council;
    let askedUser = { answers: [], changed: [], points: [] }, debated = [], wild = { points: [] }, gaps = [], pushed = [];
    if (lead.value && (lead.value.lanes.length || lead.value.already) && !scout?.stop) {
      const { plain, questions, ...draft } = lead.value;
      const debate = modes.debate;
      if (debate || (config.ask && questions?.length)) {
        yield* phase("questions", debate ? "The Questioner is questioning the plan." : "Checking your preferences before building.");
      }
      // The Wildcard's idea comes before anything is built, when taking it costs a changed plan. Built next to the safe plan, it cost a second build.
      [askedUser, debated, wild, gaps, pushed] = yield* Effect.all([
        askPreferences(questions, { summary: lead.value.summary, avoid: [lead.m.family] }),
        debate ? challenge(lead, draft, size) : Effect.succeed([]),
        config.wildcard === false || size === "small" ? Effect.succeed(wild) : bold(lead, draft),
        reasoned(lead, size),
        lead.value.lanes.length ? push(size, draft) : Effect.succeed([]),
      ], { concurrency: 5 });
    }
    return { ...council, points: [...askedUser.points, ...debated, ...gaps, ...wild.points, ...pushed], answers: askedUser.answers, changed: askedUser.changed };
  });

  const { scout, lead, points, size, answers, changed } = yield* opening;
  if (scout?.stop) return yield* stop(`You stopped it: ${scout.stop}`);
  const nothing = lead.value && !lead.value.lanes.length && lead.value.already; // why there is nothing to build
  if (!lead.value?.lanes.length && !nothing) return yield* stop(`No plan: ${lead.reason ?? "the Lead returned no work"}`);
  // Nothing to build? That is a good answer, but not on one AI's word.
  const second = nothing && config.review ? (yield* read("check nothing to do", "reviewer", "Checker", B.nothingToDo({ goal, already: nothing }), Shape.Verdicts, { book: "judge", other: lead.m.family, timeout: "15 minutes" })).value?.verdicts[0] : null;
  if (second && !second.real) points.push({ from: "Checker", stance: "dispute", about: "whether there is anything to build", text: `There is: ${second.reason}` });

  // ===== 2. Plan: the Lead speaks again only if somebody disagreed. Otherwise exact improvements simply join the contract =====

  let plan = lead.value;
  // Promises that can't both be kept would only show when a test of one of them fails for good.
  if (!nothing) points.push(...clashes(plan.acceptance ?? []));
  const disputes = points.filter((p) => p.stance === "dispute");
  const wishes = yield* code("wishes", async () => told(id, "Lead"));
  const news = modes.debate && scout?.value?.found?.length > 0; // the draft was written without it
  /** One word of the Lead on these points. `n` names a second one. Returns its rulings. */
  const settle = Effect.fn(function* (n, points, more = {}) {
    const s = yield* read(`settle${n}`, "council", "Lead", B.settle({ points, changed: [], ...more }), Shape.Settled, { after: lead });
    if (!s.value || !(s.value.lanes.length || nothing)) return [];
    plan = { ...s.value, measure: s.value.measure ?? plan.measure, way: s.value.way ?? plan.way, chose: s.value.chose ?? plan.chose, leave: s.value.leave ?? plan.leave };
    // Outside the step below, because a replay skips what happens inside one.
    for (const r of s.value.rulings) {
      const p = points[r.n - 1];
      if (p?.stance === "dispute" && r.stance === "dispute") overruled.push(`The Lead kept the plan on ${p.about}, although the ${p.from} said: ${clip(p.text, 200)} The Lead's reason: ${clip(r.text, 200)}`);
    }
    yield* code(`log rulings${n}`, async () => s.value.rulings.forEach((r) => {
      const p = points[r.n - 1], kept = r.stance === "dispute";
      if (!p) return;
      if (kept && !p.push) jot({ kind: "decision", text: `Kept the plan on ${p.about}, although the ${p.from} said: ${p.text}`, why: r.text, by: "the Lead" });
      log({
        type: "debate", from: "Lead", to: p.from, stance: r.stance, about: p.about, text: r.text, ...(p.push && { push: true }),
        plain: `The Lead ${kept ? "kept the plan" : "changed the plan"} on ${p.about}.`,
      });
    }));
    return s.value.rulings;
  });
  if (changed.length || points.length || wishes.length || news) {
    const rulings = yield* settle("", points, { changed, found: scout?.value?.found });
    const more = yield* pressed(lead, rulings, points, size);
    if (more.length) yield* settle(" 2", more);
  }
  const settled = plan !== lead.value;
  if (!plan.lanes.length) {
    const ok = !second || second.real;
    const idleNotes = [`Nothing was built: ${plan.already ?? nothing}`, ...(second?.real ? [`The Checker looked too: ${second.reason}`] : [])];
    const idleUnproven = second ? [] : ["Only the Lead looked whether there is anything to build."];
    const simple = yield* simply({ ok, summary: plan.summary, checks: [], unfinished: [], openFindings: second && !second.real ? [second.reason] : [], notes: idleNotes, unproven: idleUnproven });
    return yield* code("finish", async () => {
      const out = {
        branch: "", ok, summary: plan.summary, size: "", checks: [], unfinished: [], droppedTests: [], openFindings: ok ? [] : [`The Lead says there is nothing to build, but the Checker disagrees: ${second.reason}`],
        notes: idleNotes, unproven: idleUnproven,
      };
      log({ type: "phase", phase: "done", plain: "Finished." });
      jot({ kind: "result", text: `Nothing to build: ${plan.summary}`, why: clip(plan.already ?? nothing), by: second?.real ? "the Checker" : "the Lead", proven: !!second?.real, model: lead.m.id, from: [asked] });
      const end = { ...out, idle: true, plain: ok ? `Nothing had to be built. ${simple?.answer ?? plan.summary}` : "Nothing was built, and the team doesn't agree that this is right. See below." };
      await finalReport(id, end);
      log({ type: "end", ...end });
      await clean({ me: true, copy: main.dir, since: start.at });
      await R.close(root, id);
      await R.drop(root, main.branch);
      await R.drop(root, R.startOf(id));
      return out;
    });
  }
  const agreed = contractOf(plan, settled ? [] : changed);
  /** The contract as it is now: the Lead can change it while the work is built (`adapt`). */
  let contract = agreed;
  const { acceptance, way } = plan;
  /** Why the Lead leaves the hidden tests out on this job, or undefined. The project's checks and the review can't be left out. */
  const without = (step) => plan.leave?.find((l) => l.step === step)?.why;
  /** Why nobody writes hidden tests. There the Checker tests the promises in the review, which costs less than writing tests first. */
  const untested = (without("hidden tests") && `the Lead said: ${without("hidden tests")}`) ?? (size === "small" && !straight && !config.smallTests ? "this job is small, so the Checker tests what was promised in the review." : undefined);
  const hidden = config.harshTests && !(config.review && untested); // without a review, nobody would look at what they leave open
  const lanes = (straight ? together(plan.lanes) : plan.lanes.slice(0, 4)).map((l, i) => ({ ...l, id: `${i + 1}-${slug(l.id)}` }));
  // The Lead splits every part. One it left whole goes to one strong worker whole.
  const split = Object.fromEntries(lanes.map((l) => [l.id, l.tasks.length ? l.tasks : together([l])[0].tasks]));
  const logPlan = (name, plain) => code(`log plan ${name}`, async () => log({
    type: "plan", summary: plan.summary, plain, contract: agreed, acceptance, answers, lanes: lanes.map((l) => ({
      id: l.id, title: l.title, goal: l.goal,
      tasks: split[l.id].length ? split[l.id].map((t) => ({ id: t.id, title: t.title, difficulty: t.difficulty, needs: t.needs })) : undefined,
    })),
  }));
  yield* logPlan("final", plan.summary);
  planned = N.idOf("plan", N.flat(plan.summary, 400));
  yield* code("note plan", async () => {
    jot({ ...E.plan({ plan, goal, contract, lanes, split }), model: lead.m.id, from: [asked, ...N.own(root).filter((n) => n.run === id && n.kind === "source").map((n) => n.id)] });
    for (const c of E.choices(plan)) jot({ ...c, model: lead.m.id, from: [planned] });
  });

  /** How often failed checks are repaired, for a job of this size. */
  const ROUNDS = { small: 2, normal: 3, large: 4 }[size];
  /** How many may try one finding of the review. At an impossible one, a third only costs time. */
  const FIXERS = 2;

  // ===== 3. Build: every part at once, and meanwhile someone else writes hidden tests =====

  /** Passes messages to other parts' workers. Called inside steps only. */
  const post = (l, messages = []) => messages.forEach((m) => {
    const others = lanes.filter((x) => x.id !== l.id);
    const named = others.filter((x) => [x.id, slug(x.id).replace(/^\d-/, ""), slug(x.title)].includes(slug(m.to)));
    const to = named.length ? named : others;
    if (!to.length) return;
    log({
      type: "debate", from: l.title, to: to.map((x) => x.title).join(", "), stance: "refine",
      about: "how the parts fit together", text: m.text, lanes: to.map((x) => x.id),
      plain: `The ${l.title} team told the ${to.map((x) => x.title).join(" and ")} team about a change.`,
    });
  });

  /**
   * Runs a part's jobs, each as soon as the jobs it needs are merged, respecting both `config.workers` per lane and a run-wide
   * global worker cap (`globalCap`), dispatching critical-path tasks first.
   * T3 replays this body from the top after every wait, so `done` and `scheduler` are rebuilt from stored results each time. What a job is by the time it starts (the Lead may have
   * changed or dropped it) is one of those results: its `begin` step.
   */
  const atOnce = yield* code("workers at once", async () => {
    // Only the AIs this run may really give work to.
    const models = [...await ranked(config, "worker", "easy"), ...await ranked(config, "manager", "medium", [], [], "low", "worker/medium")];
    return globalCap(config, { providers: new Set(models.map((m) => m.instanceId)).size, lanes: lanes.length, short: shortOfQuota(models) });
  });
  const workerPool = createScheduler({ perLane: config.workers, global: atOnce });
  /** Every part's jobs as the plan has them now, each with its key. */
  const jobsOf = lanes.map((l) => ({ id: l.id, title: l.title, goal: l.goal, tasks: order(split[l.id].slice(0, 8)) }));
  const gone = new Map(), amended = [], looks = new Map(); // jobs nobody has to finish any more (and why, when the Lead dropped them), what changed in the contract, and which look of the Lead is over
  const adapts = size !== "small" && !straight;
  const lookOf = (n) => looks.get(n) ?? looks.set(n, Promise.withResolvers()).get(n);
  /**
   * After a job: does the plan still hold? Only what adapt.mjs calls evidence costs a turn of the Lead, in its own thread, twice in a run at most and never in a small job.
   * `run` does the new jobs. They run here, before the job that led to them counts as over: so whatever waits for it waits for them too, and a replay, which comes by here again, finds
   * them again. Which jobs waited at that moment is read from the log, inside a step, and never from this body.
   */
  const adapt = Effect.fn(function* (l, t, r, name, run) {
    if (!adapts) return [];
    const due = yield* code(`plan holds ${name}`, async () => A.due(id, { job: name, label: t.title, r }));
    if (!due) return [];
    const { n, what } = due;
    if (n > 1) yield* Effect.promise(() => lookOf(n - 1).promise); // one thread, so one look after the other
    const jobs = yield* code(`jobs now ${n}`, async () => A.jobsNow(id, jobsOf));
    const v = yield* read(`change plan ${n}`, "council", "Lead", B.changePlan({ what, jobs, lane: l.id, most: A.NEW }), Shape.Change, { after: lead, once: true, timeout: "10 minutes", say: (v) => v.why ?? "The plan stays as it is." });
    const c = v.value ? yield* code(`change ${n}`, async () => A.change(id, v.value, { n, lane: l.id, by: t.key, lanes: jobsOf, plan: { summary: plan.summary, contract: agreed, acceptance, answers } })) : null;
    if (c) {
      for (const x of c.changed) for (const j of jobsOf) j.tasks = j.tasks.map((t) => (`${j.id} ${t.key}` === x.job ? { ...t, ...x.to } : t));
      jobsOf.find((j) => j.id === l.id).tasks.push(...c.added);
      for (const x of c.redone) gone.set(x, "");
      for (const d of c.dropped) gone.set(d.job, d.why || "it isn't needed any more");
      if (c.contract) contract = A.amend(agreed, (amended.push(c.contract), amended));
      notes.push(`The Lead changed the plan during the build: ${c.why}`);
      const named = (xs) => xs.map((x) => `"${jobs.find((j) => j.job === x.job)?.t.title ?? x.job}"`).join(", ");
      if (c.dropped.length) overruled.push(`The Lead dropped ${named(c.dropped)} during the build: ${c.dropped.map((d) => d.why).join("; ")} Is anything missing now that was promised?`);
      if (c.contract) overruled.push(`The Lead changed the contract during the build: ${clip(c.contract, 600)} Does the user still get all they asked for${c.told.length ? `, and do ${named([...new Map(c.told.map((x) => [x.job, x])).values()])}, which were being built at that moment, follow it` : ""}?`);
    }
    lookOf(n).resolve();
    if (!c) return [];
    const [more] = yield* Effect.all([c.added.length ? run(c.added) : Effect.succeed([]), c.told.length ? code(`tell change ${n}`, () => A.tellRunning(id, c.told).catch(() => {})) : Effect.void], { concurrency: 2 });
    return more;
  });
  const team = Effect.fn(function* (l, target, tasks) {
    const done = new Set(), missing = new Map(); // `missing`: jobs that came to nothing
    const jobs = prioritize(tasks.slice(0, 8));
    /** Something this job doesn't build on is still being made, and nobody builds on this job: then it can wait for the joined work. */
    const early = (t) => !jobs.some((x) => x.needs.includes(t.key)) && (lanes.length > 1 || jobs.some((x) => x !== t && !t.needs.includes(x.key)));
    /** One job, and whatever the Lead makes of how it ended. `group`: the new jobs it came with. The last of them doesn't say that it is over: the job that led to them goes on in its place. */
    const one = (t, group) => Effect.gen(function* () {
      const name = `${l.id} ${t.key}`;
      const stuck = yield* Effect.callback((go) => workerPool.enqueue({
        lane: l.id,
        priority: t.priority,
        orderIndex: t.orderIndex,
        ready: () => t.needs.every((n) => done.has(n)),
        go: () => go(Effect.succeed(false)),
        stuck: () => go(Effect.succeed(true)),
      }));
      const over = (r, more = []) => {
        const why = gone.get(name);
        if (r.dropped || why) missing.set(t.key, { label: t.title, problem: `The Lead dropped it: ${r.dropped || why}${more.length ? ` Instead there is: ${more.map((x) => x.label).join(", ")}` : ""}` });
        else if (!r.ok && !(gone.has(name) && more.every((x) => x.ok))) missing.set(t.key, r);
        done.add(t.key);
        workerPool.over(l.id, group && --group.left === 0 ? 0 : 1);
        return [{ ...r, id: t.id, name, task: r.task ?? t }, ...more];
      };
      if (stuck) return over({ ok: false, label: t.title, problem: "Never started: what it needs was waiting for it in turn" });
      const { task, amended, dropped } = adapts ? yield* code(`begin ${name}`, async () => A.begin(id, name, t)) : { task: t, amended: [] }, now = A.amend(agreed, amended);
      const near = () => jobsOf.find((j) => j.id === l.id).tasks.filter((x) => t.needs.includes(x.key)).flatMap((x) => x.files);
      const r = dropped ? { ok: true, label: t.title, problem: "", dropped } : yield* job(name, {
        lane: l.id, label: task.title, files: task.files, difficulty: task.difficulty, wanted: task.model, weigh: task.weigh, expert: task.expert, target, wide: B.worker({ goal, task, contract: { text: now, rest: [] }, way }),
        brief: B.worker({ goal, task, contract: forJob(now, task, near()), way }) + WITHOUT(t.needs.flatMap((n) => missing.get(n) ?? [])),
        tell: (text) => post(l, [{ to: "all", text }]), early: early(t),
      });
      workerPool.release(l.id);
      const more = dropped ? [] : yield* adapt(l, task, r, name, (added) => {
        const group = { left: added.length };
        workerPool.expect(l.id, added.length);
        workerPool.over(l.id); // it only waits for them now
        return all(prioritize(added).map((x, i) => one({ ...x, needs: added.find((a) => a.id === x.id).needs, orderIndex: jobs.length + i }, group))).pipe(Effect.map((xs) => xs.flat()));
      });
      return over({ ...r, task }, more);
    });
    workerPool.expect(l.id, jobs.length);
    const results = (yield* all(jobs.map((t) => one(t)))).flat();
    return [...results, ...tasks.slice(8).map((t) => ({ id: t.id, ok: false, label: t.title, problem: "Not started: one part takes at most 8 jobs" }))];
  });

  /** One part: a team builds it, on a branch of its own. */
  const lane = Effect.fn(function* (l) {
    const target = yield* code(`branch ${l.id}`, async () => ({ ...await R.branch(root, id, l.id, main.branch), since: Date.now() }));
    return { target, results: yield* team(l, target, split[l.id]) };
  });

  /** The Checker writes the hidden tests while the work is built, so without ever seeing the code. */
  const breaking = (from) => Effect.gen(function* () {
    const who = "Checker", how = { ...CHECKS, other: lead.m.family };
    const m = yield* pick("breaker", "reviewer", { ...how, who });
    // What was said since the plan was made wins over the plan, also for the tests.
    const heard = yield* code("told breaker", async () => { await welcome("breaker", { who, as: "judge", had: start.had.judge }); return told(id, who, true); });
    testsKnow = heard;
    const brief = B.breaker({ goal, contract, acceptance, checks: start.checks, slow: yield* code("slow tests", async () => slowTests(root)) }) + lens("tests", `${goal}\n${contract}`, calls.methods) + lookAs({ text: `${goal}\n${contract}`, ...calls }) + standing("judge", "breaker", who) + (yield* code("project breaker", async () => cardsFor(root, await R.blobs(main.dir), contract))) + B.notebook(start.book.judge) + B.told(heard) + B.outside(yield* code("others breaker", async () => outside(id)));
    const see = alone("reviewer", who, how, { from });
    let r = yield* turnOf("breaker", m, {
      project: home, model: m.model, title: who, returns: Shape.Evil, timeout: "45 minutes", brief, workspace: copyOf(from),
    }, see(brief));
    r = yield* handedOver("breaker", r, Shape.Evil, see(brief));
    /** `weak`: the feature doesn't exist yet, so tests that pass now prove nothing. */
    const gather = async (last) => {
      if (r.outcome !== "done" || r.value.blocked) return { ok: false, problem: r.reason ?? r.value?.blocked ?? "" };
      const { worktree, command } = r.value;
      const c = await R.collect(root, worktree, main.branch, "Add harsh tests", start.trees).catch((e) => ({ changed: [], problem: e.message }));
      if (!c.changed.some((f) => f.startsWith(R.EVIL + "/"))) return { ok: false, problem: c.problem ?? "It wrote no tests" };
      const now = await runChecks(c.dir, { only: true, extra: [{ name: "harsh tests", cmd: command }] });
      const weak = now.results.some((x) => x.name === "harsh tests" && x.ok);
      // A test that quotes no promise can block good work for ever, and its writer is the last to notice. So code looks.
      const odd = unpromised(c.dir, promised());
      const problem = [weak && `\`${command}\` passes although the feature doesn't exist. It may be running no tests at all.`, odd.length && `These files quote no words of the goal, the contract or the list of promises after "Promise:". Copy the exact words each one tests, or delete the file if nobody promised it: ${odd.join(", ")}`].filter(Boolean).join("\n");
      return { ok: true, head: c.head, command, weak, ...(problem && { problem }), ...(last && odd.length && { odd }) };
    };
    const collect = (n) => code(`collect harsh tests ${n}`, async () => {
      const got = await gather(n > 1), fine = got.ok && !got.problem;
      log({
        type: "said", who, role: "council", model: r.m.id, ok: got.ok, text: fine ? r.value.summary : got.problem,
        thread: r.thread?.threadId,
        plain: fine ? "The hidden tests are ready. They fail for now, as they should." : "The hidden tests are not usable yet.",
      });
      return got;
    });
    /** From here on the same AI rules on what fails and reviews the work, in this thread. */
    const stay = () => { if (r.thread && r.outcome === "done") checker = { m: r.m, label: who, thread: r.thread, value: r.value, anew: brief }; };
    const first = yield* collect(1);
    stay();
    if ((first.ok && !first.problem) || !r.thread) return yield* upToDate("tests", first);
    // One chance to fix them.
    r = yield* turnOf("breaker again", r.m, { thread: r.thread, brief: B.breakerRetry(first.problem), returns: Shape.Evil, timeout: "30 minutes" }, see(brief + B.failed(first.problem)));
    const again = yield* collect(2);
    stay();
    // What still quotes no promise doesn't count.
    for (const file of again.odd ?? []) dropped.push({ file, reason: "it quotes nothing that was promised" });
    return yield* upToDate("tests", again);
  });
  let testsKnow = []; // what was said in this run that the hidden tests go by
  /** Where a hidden test may take its quote from. */
  const promised = () => [goal, contract, ...acceptance, ...answers, ...testsKnow];
  /**
   * Was something said since the hidden tests were written? Then the Checker drops or changes what no longer holds, before they run: a test
   * for what the user dropped can never pass, and good work is repaired for it. `tests`: as they are. Returns them as they are now.
   */
  const upToDate = Effect.fn(function* (tag, tests) {
    if (!tests.ok || !checker?.thread) return tests;
    const all = yield* code(`said since ${tag}`, async () => [...told(id, "Checker", true), ...A.amendments(id).map((x) => `The Lead changed the contract: ${x}`)]), news = all.filter((x) => !testsKnow.includes(x));
    if (!news.length) return tests;
    testsKnow = all;
    const r = yield* checks(`news ${tag}`, B.testsHear(news), Shape.Evil, { timeout: "15 minutes", say: (v) => v.summary });
    if (!r.value || r.value.blocked) return tests;
    const now = yield* code(`take news ${tag}`, async () => {
      const c = await R.collect(root, r.value.worktree, main.branch, "Hidden tests: what the user said meanwhile", start.trees).catch(() => null);
      if (!c || c.head === tests.head || !c.changed.every((f) => f.startsWith(`${R.EVIL}/`))) return null;
      const files = async (at) => (await git(root, "ls-tree", "-r", "--name-only", at, "--", R.EVIL)).split("\n").filter(Boolean), left = await files(c.head);
      return { head: c.head, command: r.value.command, left: left.length, gone: (await files(tests.head)).filter((f) => !left.includes(f)), odd: unpromised(c.dir, promised()) };
    });
    if (!now) return tests;
    dropped.push(...now.gone.map((file) => ({ file, reason: `it no longer holds after what was said meanwhile: ${clip(news.join("; "), 200)}` })), ...now.odd.filter((f) => !dropped.some((d) => d.file === f)).map((file) => ({ file, reason: "it quotes nothing that was promised" })));
    return now.left ? { ...tests, head: now.head, command: now.command } : { ok: false, problem: "none of them holds any more after what was said meanwhile" };
  });

  yield* title(`Building: ${clip(plan.summary, 100)}`);
  yield* phase("build", `Building ${count(lanes.length, "part")}${hidden ? ", while the Checker writes hidden tests" : ""}.`, {});
  // ===== 4. Join: put the parts together. It doesn't wait for the hidden tests =====

  let written = !hidden; // nobody is writing hidden tests any more
  /** Returns every part's results, and what is still missing after another try. */
  const assemble = Effect.gen(function* () {
    const built = yield* all(lanes.map((l) => Effect.gen(function* () {
      const b = yield* lane(l);
      if (lanes.length > 1) yield* code(`report ${l.id}`, () => partReport(id, { id: l.id, title: l.title, since: b.target.since }));
      return b;
    }))), gaps = [];
    yield* phase("join", "Putting the parts together.");
    for (const [i, b] of built.entries()) {
      const l = lanes[i];
      const m = yield* code(`join ${l.id}`, () => R.mergeInto(main.dir, b.target.branch, `Merge: ${l.title}`));
      if (m.ok) continue;
      const what = `Run \`git merge --no-commit ${b.target.branch}\` in your copy. ${m.problem}. Resolve it so both sides' work is kept.`;
      const f = yield* job(`untangle ${l.id}`, { label: `Join ${l.title}`, difficulty: "hard", target: main, brief: B.fixer({ goal, contract, what }) });
      if (!f.ok) gaps.push(`${l.title} could not be joined: ${clip(f.problem)}`);
    }

    // What failed inside its part gets one more try on the joined work, by someone who knows what went wrong. Two who said
    // it is impossible are believed, one who may only have been early is not. The parts go side by side; inside one, a job may need the one before it.
    const lost = built.flatMap((b, i) => b.results.filter((r) => !r.ok && !gone.has(r.name)).map((r) => ({ ...r, l: lanes[i] }))).map((r, i) => ({ ...r, again: i < ROUNDS * 2 && (r.early || !!r.begun || !r.problem.startsWith("Blocked:")) }));
    // Once the hidden tests are there, testing needn't wait for what failed: `owed`. Before that, or with nothing built, there is nothing to test meanwhile.
    const testable = lost.length > 0 && (yield* code("ready to test", async () => written && built.some((b) => b.results.some((x) => x.ok))));
    const later = (r) => testable && r.again && !r.early;
    const { gaps: open, done: tried } = yield* finish(lost.filter((r) => !later(r)), main);
    gaps.push(...open);
    const done = [...built.flatMap((b) => b.results), ...tried];
    return { gaps, owed: lost.filter(later), idle: done.filter((r) => r.idle), beside: done.filter((r) => r.beside) };
  });
  /** Another try for jobs that came to nothing, on `target`. The parts go side by side; inside one, a job may need the one before it. */
  const finish = Effect.fn(function* (lost, target) {
    const tried = yield* Effect.all(lanes.map((l) => Effect.gen(function* () {
      const out = [];
      for (const r of lost.filter((x) => x.l === l)) {
        const task = r.task ?? split[l.id].find((t) => t.id === r.id), name = `${l.id} finish ${slug(r.id ?? "part")}`;
        const f = r.again ? yield* job(name, {
          lane: l.id, label: r.label, files: task?.files ?? [], difficulty: "hard", target, expert: task?.expert, failure: r.problem, was: r.as, begun: r.begun,
          brief: B.worker({ goal, contract: { text: contract, rest: [] }, way, task: task ?? { instructions: l.goal, files: ["what this part needs"] } }) + (r.early ? B.nowThere(clip(r.problem, 1500)) : r.begun ? B.begun(clip(r.problem, 1500)) : B.another([clip(r.problem, 1500)])),
        }) : r;
        out.push(f);
        // Too early once, and it still can't be done now that everything is there: then it is the plan.
        if (f.ok || !r.early || !r.again || !task) continue;
        const more = yield* adapt(l, task, f, name, (added) => Effect.gen(function* () {
          const did = [];
          for (const t of added) did.push(yield* job(`${l.id} ${t.key}`, { lane: l.id, label: t.title, files: t.files, difficulty: t.difficulty, expert: t.expert, target, brief: B.worker({ goal, task: t, contract: { text: contract, rest: [] }, way }) }));
          return did;
        }));
        if (gone.has(r.name)) out.pop();
        out.push(...more);
      }
      return out;
    })), { concurrency: config.workers });
    const done = tried.flat();
    return { done, gaps: done.filter((r) => !r.ok).map((r) => `${r.label}: ${clip(r.problem)}${r.begun ? ` What there is of it is on the branch ${r.begun}.` : ""}`) };
  });
  // Not from the work itself: that grows meanwhile, and the hidden tests are written without it.
  const startRef = hidden ? yield* code("branch start", () => R.mark(root, id, start.base)) : null;
  const [tests, safe] = yield* Effect.all([
    hidden ? breaking(startRef).pipe(Effect.tap(() => Effect.sync(() => { written = true; }))) : Effect.succeed({ ok: false, off: true }),
    assemble,
    size === "small" || straight ? Effect.void : reading,
  ], { concurrency: 3 });
  const { idle, beside } = safe;
  const evil = yield* upToDate("gate", tests); // the building went on after they were written
  const known = yield* brokenBefore;

  // What is already known to be missing or unsure.
  if (straight) notes.push("Straight to build: nobody questioned the goal, and one worker built the whole plan.");
  unfinished.push(...(straight ? [] : plan.lanes.slice(4)).map((l) => `${l.title}: not started, one run takes at most 4 parts`), ...safe.gaps);
  if (!settled && disputes.length) notes.push(`The Lead never settled these objections: ${disputes.map((p) => p.text).join("; ")}`);
  if (start.dirty) notes.push(`${start.dirty} unsaved change(s) in your folder were not included.`);
  if (Object.keys(known).length) notes.push(`Already failing before this run: ${Object.keys(known).join(", ")}.`);
  const blind = ["lint", "types", "build"].filter((k) => k in known && !known[k]);
  if (blind.length) {
    unproven.push(`${blind.join(" and ")} already failed before this run, in a way that can't be compared, so new problems there could be missed.`);
  }
  if ("test" in known && !known.test) {
    unproven.push("The project's own tests were already failing, so they can't show whether this work broke something.");
  }
  if (evil.off) notes.push(config.harshTests ? `Nobody wrote hidden tests, because ${clip(untested)}` : "Hidden tests are turned off in your settings.");
  else if (!evil.ok) unproven.push(`The hidden tests could not be written: ${evil.problem}`);
  for (const p of start.packs ?? []) notes.push(`Your mod ${p.name} joined, because the goal is about ${p.because.slice(0, 3).join(", ")}.`);
  if (way) notes.push(`How the team worked: ${clip(way, 600)}`);
  if (evil.weak) unproven.push("The hidden tests already passed before the work was done, so they prove little.");

  // ===== 5. Check: the project's checks plus the hidden tests. The Checker decides whether the code or a test is wrong =====

  let hiddenNow = evil; // the hidden tests as they are now: their author may make them quicker
  const extra = () => (evil.ok ? [{ name: "harsh tests", cmd: hiddenNow.command }] : []);
  /** The gate before this one, for what it already proved about the same work. */
  let lastGate = null;
  /**
   * `again`: the last gate, when only single hidden tests were ruled wrong since. The same files give the same result, so nothing runs twice.
   * Likewise, when nothing but the hidden tests changed since the last gate (a test file was ruled wrong, nothing was repaired), what passed then passes now: only what failed runs again.
   */
  const gate = Effect.fn(function* (name, again) {
    const prev = lastGate;
    const g = yield* code(`gate ${name}`, async () => {
      if (!again) await clean({ copy: main.dir, since: start.at });
      const left = evil.ok ? await R.plantEvil(main.dir, hiddenNow.head, dropped.filter((d) => !d.test).map((d) => d.file)) : 0;
      const changed = await R.changedFiles(main.dir, start.base), head = await R.headOf(main.dir);
      const wrong = oddTests(), old = again?.raw?.map((r) => apartFrom(r, wrong));
      const same = !old && prev?.head && await R.onlyEvilSince(main.dir, prev.head).catch(() => false);
      const kept = same ? prev.raw.filter((r) => (r.ok || r.known) && r.cmd && !r.mod).map((r) => ({ ...r, reused: true })) : [];
      const fresh = old ? null : await runChecks(main.dir, { known, changed, expect: start.checks, extra: left ? extra() : [], real: true, side: tuned(root).lanes, by: { run: id }, odd, last: Object.fromEntries((prev?.raw ?? []).filter((r) => !r.ok && !r.known && r.failing).map((r) => [r.name, r.failing])), wrong, passed: kept.map((r) => r.cmd), tell: (checks) => log({
        type: "checks", name, checks, plain: `Testing the finished work: ${checks.filter((c) => c.state === "ok" || c.state === "bad").length} of ${count(checks.length, "check")} done.`,
      }) });
      // What a mod found wrong before this run counts here all the same: the job is about its field.
      const results = old ?? [...kept, ...fresh.results, ...await packed(main.dir)];
      const g = { ok: results.every((r) => r.ok || r.known), results };
      const bad = g.results.filter((r) => !r.ok && !r.known).map((r) => r.name).join(", ");
      log({
        type: "gate", name, ok: g.ok,
        results: g.results.map((r) => ({ name: r.name, ok: r.ok, ...(r.known && { known: true }), ...(r.broken && { broken: true }), ...(r.said && { said: r.said }), ...(r.reused && { reused: true }), ...(r.flaky && { flaky: r.flaky.slice(0, 10) }), ...(r.cmd && { cmd: r.cmd }), ...(r.seconds && { seconds: r.seconds }), ...(r.split && { split: true }), ...(r.slow && { slow: r.slow }), ...(r.skipped && { skipped: r.skipped }), ...(r.counts && { counts: r.counts }), ...(r.excused && { excused: r.excused.slice(0, 10) }), ...(r.failing && { failing: r.failing.slice(0, 10) }) })),
        ...(g.ok ? {} : { problem: clip(failures(g), 2000) }),
        plain: g.ok ? (results.some((r) => r.broken) ? `All automatic checks passed, apart from what could not run: ${results.filter((r) => r.broken).map((r) => r.name).join(", ")}.` : "All automatic checks passed.") : `Not passing yet: ${bad}.`,
      });
      retune();
      return {
        ok: g.ok, problem: failures(g), same: sameAs(g), left, covered: left ? R.promises(main.dir) : [], head,
        tested: g.results.some((r) => r.ok && (r.name === "test" || r.name === "harsh tests")),
        raw: g.results, skipped: g.results.find((r) => r.name === "harsh tests")?.skipped ?? 0,
        results: g.results.map((r) => `${r.name}: ${r.ok ? `passed${r.excused ? `, apart from ${count(r.excused.length, "hidden test")} ruled wrong` : ""}` : r.broken ? "could not run" : r.known ? "was already failing" : "failed"}`),
      };
    });
    lastGate = g;
    packsBad = badOf(g.raw);
    return g;
  });
  const disputed = []; // the project's own tests that the Judge ruled wrong. They still count, and the user hears why
  const QUICK_ENOUGH = Number(process.env.MNM_QUICK_ENOUGH ?? 300); // seconds
  let quickened = false;
  /** Slow hidden tests run again after every repair. So once in a run their author makes them quicker, while others repair. No test may go missing. */
  const quicker = Effect.fn(function* (long) {
    quickened = true;
    const brief = B.quicken({ minutes: Math.round(long.seconds / 60), slow: long.slow ?? [], branch: main.branch, whole: dropped.filter((d) => d.test).map((d) => d.file) });
    const r = yield* checks("quicken", brief, Shape.Evil, { timeout: "20 minutes", say: (v) => v.summary });
    if (!r.value || r.value.blocked) return;
    const got = yield* code("take quicker tests", async () => {
      const c = await R.collect(root, r.value.worktree, main.branch, "Make the hidden tests quicker", start.trees).catch(() => null);
      if (!c?.changed.length || !c.changed.every((f) => f.startsWith(`${R.EVIL}/`))) return null;
      const gone = await R.lostTests(root, hiddenNow.head, c.head), odd = unpromised(c.dir, promised()).filter((f) => !dropped.some((d) => d.file === f));
      const ok = !gone.length && !odd.length;
      log({ type: "said", who: "Checker", role: "council", model: r.m.id, ok, text: ok ? r.value.summary : `Not taken: ${gone.length ? `missing now: ${gone.join(", ")}` : `no promise quoted in ${odd.join(", ")}`}`, plain: ok ? "The hidden tests were made quicker, and none is missing." : "Quicker hidden tests were not taken, because something was missing in them." });
      return ok ? { head: c.head, command: r.value.command } : null;
    });
    if (got) hiddenNow = { ...evil, ...got };
  });
  /**
   * Runs the checks and, while they fail, has the Judge rule and a fixer find another way, knowing what was tried. When that goes in circles the
   * Questioner comes back once, and what came to light gets one more repair. Stops when repairs change nothing, or after enough rounds for a job of
   * this size. `first`: the gate that ran already. Returns the last gate.
   */
  const passing = Effect.fn(function* (name, first = null) {
    /** Only tests of the project still fail that the Judge ruled wrong: nobody here may excuse those, so no repair and no ruling can help. */
    const theirs = (g) => !g.ok && g.raw.every((r) => r.ok || r.known || apartFrom(r, disputed.filter((d) => d.test)).ok);
    let g = first ?? (yield* gate(name));
    const tried = [], doubts = [], history = [snapshot(g)]; // `doubts`: what a fixer says isn't wrong in the work. Only the Judge can drop a test
    let stopReason = "", asked = false, rethought = "", last = ""; // `last`: whose eyes the repair before this one had
    for (let n = 1; !g.ok && n <= ROUNDS && !stopReason && !theirs(g); n++) {
      const asks = { goal, contract, acceptance, log: g.problem, branch: main.branch, dropped, doubts, rethought, known: !!judge?.thread };
      const brief = reword("judge", start.briefs, asks, B.judge(asks)) + lens("judge", g.problem, judge?.thread ? [] : calls.methods);
      const j = yield* judges(`judge ${name}${n}`, brief, Shape.Ruling, { redo: B.judgeAgain, timeout: "20 minutes" });
      if (!j.value) break;
      const wrong = j.value.wrongTests.filter((w) => w.file.startsWith(R.EVIL + "/"));
      dropped.push(...wrong);
      yield* code(`note judge ${name}${n}`, async () =>
        wrong.forEach((w) => jot({ kind: "decision", text: `Dropped the hidden test ${w.file}${w.test ? ` ${w.test}` : ""}`, why: w.reason, by: "the Judge" })));
      const { broken } = j.value;
      disputed.push(...j.value.wrongTests.filter((w) => !wrong.includes(w) && isTest(w.file) && !disputed.some((d) => d.file === w.file && d.test === w.test)));
      if (!wrong.length && !broken.length && disputed.length) break;
      // What shares no file is repaired at the same time, each by somebody of their own.
      const parts = groups(broken, j.value.where, config.workers), many = parts.length > 1;
      const long = g.raw.find((r) => r.name === "harsh tests" && r.seconds >= QUICK_ENOUGH);
      const [fixes, , slow] = yield* Effect.all([all(parts.map((part, i) => job(`repair ${name}${n}${many ? ` ${i + 1}` : ""}`, {
        label: many ? `Fix failing checks, ${i + 1} of ${parts.length}` : "Fix failing checks", difficulty: "medium", target: main,
        brief: B.fixer({ goal, contract, rest: broken.filter((x) => !part.includes(x)), what: `${part.map((x) => `- ${x}`).join("\n")}${rethought ? `\n\n# What came to light about the repairs so far\n${rethought}` : ""}\n\n# What the checks printed\n${g.problem}` }) + B.another(tried),
        failure: n > 1 ? `${part.join("\n")}\n${g.problem}` : "", was: last,
        repair: true, pin: g.raw.every((r) => r.ok || r.known || r.name === "harsh tests"), checks: { skip: ["test"] }, // they fail for now, and the next gate runs them in a minute
      }))), parts.length && long && !quickened ? quicker(long) : Effect.void, slowness(`${name}${n}`, ROUNDS - n)], { concurrency: 3 });
      if (slow) rethought = [rethought, slow].filter(Boolean).join("\n\n");
      last = fixes.length === 1 ? fixes[0].as : "";
      for (const f of fixes) if (f.already) doubts.push(clip(f.already, 800));
      const before = g;
      g = yield* gate(`${name}${n}`, !fixes.length && wrong.length && wrong.every((w) => w.test) ? before : null);
      history.push(snapshot(g));
      const sameFail = g.same === before.same;
      if (fixes.length) tried.push(`${fixes.map((f) => clip(f.ok ? f.said : `Nothing usable came back: ${f.problem}`, 500)).join(" ")} Afterwards ${sameFail ? "the same things failed" : "this failed"}: ${g.results.filter((r) => r.endsWith(": failed")).join(", ")}`);
      const loop = !g.ok && detectLoop(history);
      if (loop && loop.stop) stopReason = loop.reason;
      if (!g.ok && !asked && n < ROUNDS && !theirs(g) && (stopReason || n === 2)) {
        asked = true;
        rethought = yield* rethink(`${name}${n}`, g.problem, tried, "Judge", g.raw.flatMap((r) => (r.ok || r.known ? [] : r.failing ?? [])));
        if (rethought) stopReason = "";
      }
    }
    if (!g.ok && tried.length) notes.push(`${count(tried.length, "repair")} didn't get the checks to pass${stopReason ? `, and stopped early: ${stopReason}` : ""}.`);
    return g;
  });
  yield* title(`Testing: ${clip(plan.summary, 100)}`);
  yield* phase("test", "Running every check on the finished work.");
  /**
   * What failed in its part isn't waited for: it gets its next try while the rest is tested, on a branch of its own, because the work must not change
   * under the checks. Then it joins, and the checks go again: what failed first, and all of them once that passes.
   */
  const early = !safe.owed.length ? null : yield* Effect.gen(function* () {
    const side = yield* code("branch finish", () => R.branch(root, id, "finish", main.branch));
    const [first, more] = yield* Effect.all([gate("build early"), finish(safe.owed, side)], { concurrency: 2 });
    idle.push(...more.done.filter((r) => r.idle));
    beside.push(...more.done.filter((r) => r.beside));
    unfinished.push(...more.gaps);
    if (!more.done.some((r) => r.ok && !r.idle)) return first;
    const m = yield* code("join finish", () => R.mergeInto(main.dir, side.branch, "Merge: what was finished later"));
    if (!m.ok) unfinished.push(`What was finished later could not be joined, and is on the branch ${side.branch}: ${clip(m.problem)}`);
    return m.ok ? null : first;
  });
  let g = yield* passing("build", early);

  // ===== 6. Beat the score, for a goal with a number: the ruler is built and tested, so several agents try. Code decides who won =====

  const ruler = config.improve ? plan.measure : null;
  let scored = null, top = null;
  if (ruler && !g.ok) unproven.push("Nobody tried to improve the score, because the checks don't pass yet.");
  else if (ruler) {
    const rules = () => ({ known, expect: start.checks, mine: start.trees, extra: g.left ? extra() : [], wrong: oddTests(), packs: (dir) => packed(dir, { ...known, ...packsBad }) });
    ({ g, scored, top } = yield* climb(ruler, g, { goal, contract, size, id, root, main, home, code, log, jot, pick, turnOf, copyOf, standing, welcome, dream, rules, passing, notes, unproven, from: planned }));
  }

  // ===== 7. Review: the Checker, who built none of it, looks for mistakes =====

  /** What plain code noticed and only a reader can judge: edited tests, promises no test covers, lines no test notices. */
  const shaky = () => [...new Set((g.raw ?? []).flatMap((r) => r.flaky ?? []))];
  const watchList = async () => {
    const edited = await changedChecks(main.dir, start.base).catch(() => []);
    const weak = g.ok && g.tested ? await survivors(main.dir, start.base, g.left ? extra() : []).catch(() => []) : [];
    const uncovered = g.covered.length ? acceptance.filter((_, i) => !g.covered.includes(i + 1)) : [];
    return [
      ...overruled,
      ...idle.map((r) => `Nothing was changed for "${r.label}", because it was said to be done already. Check that: ${clip(r.idle)}`),
      ...beside.map((r) => `"${r.label}" also changed files that weren't its own. Was that needed, or is it something nobody asked for? ${clip(r.beside.join(", "))}`),
      ...(config.harshTests && evil.off ? [`Nobody wrote hidden tests, because ${clip(untested, 300)} If that isn't so, test the promises yourself.`] : []),
      ...shaky().map((t) => `This test failed among the others and passed alone. Can this work cause that, such as by a race or something left behind? ${t}`),
      ...await hints(main.dir, start.base).catch(() => []),
      ...start.left.map((x) => `An earlier run left this open [${x.id}]. If it is settled now, return it in closed with your proof: ${x.text}`),
      ...edited.map((x) => `An earlier check was changed; make sure it still checks as much: ${x}`),
      ...uncovered.map((a) => `No hidden test covers this promise, so check it yourself: ${a}`),
      ...weak.map((w) => `No test notices when this line is changed: ${w}`),
    ];
  };

  /** Has the findings fixed. What two fixers couldn't solve stays open, whatever became of the others, and is told with what was tried. Whoever found a problem decides whether it is gone, not whoever fixed it. Returns what is left. */
  const fixFindings = Effect.fn(function* (findings) {
    let found = findings, rethought = "", tried = [];
    const given = [], tries = new Map(), by_ = new Map(); // `given`: given up. `tries`: what was tried for each finding, by its place. `by_`: with whose eyes
    const remember = (f, said) => tries.set(place(f), [...(tries.get(place(f)) ?? []), clip(said, 400)]);
    const idsOf = (xs) => xs.map((f) => N.idOf("mistake", N.flat(place(f), 400))), by = checker.m.id;
    if (found.length) yield* code("note mistakes", async () => findings.forEach((f) => jot({ ...E.mistake(f, "Checker"), model: by, from: [planned] })));
    for (let n = 1; found.length && n <= FIXERS; n++) {
      const tag = n > 1 ? ` ${n}` : "";
      const say = (xs) => xs.map((f, i) => `${i + 1}. ${place(f)}\n   Proof: ${f.proof}`).join("\n");
      // What shares no file is fixed at the same time, each by somebody of their own, so one that can't be fixed holds up no other.
      const parts = groups(found, found.map((x, i) => ({ n: i + 1, files: [x.file] })), config.workers), many = parts.length > 1;
      const fixes = yield* all(parts.map((part, i) => job(`fix review${tag}${many ? ` ${i + 1} of ${parts.length}` : ""}`, {
        label: `Fix review findings${many ? `, ${i + 1} of ${parts.length}` : ""}`, files: part.map((x) => x.file), difficulty: "medium", target: main, from: idsOf(part), repair: true, pin: true, failure: n > 1 ? say(part) : "", was: by_.get(place(part[0])),
        brief: B.fixer({ goal, contract, rest: found.filter((x) => !part.includes(x)).map(place), what: say(part) + (rethought ? `\n\n# What came to light about the repairs so far\n${rethought}` : "") }) + (n > 1 ? B.another(["An earlier fix of exactly this. The proof above says what is still wrong.", ...tried]) : ""),
      })));
      const done = fixes.filter((f) => f.ok), f = { ok: done.length > 0, idle: done.every((x) => x.idle), said: done.map((x) => x.said).join(" ") };
      tried = done.map((x) => clip(x.said, 1200));
      // Whoever has to fix it confirms it first, so that says how good the finder is at finding.
      if (n === 1 && f.ok) yield* code("score review", async () => recordJob({ model: by, role: "reviewer", difficulty: "review", ok: !f.idle, seconds: 0 }));
      parts.forEach((part, i) => part.forEach((x) => { remember(x, fixes[i].ok ? fixes[i].said : fixes[i].problem); by_.set(place(x), fixes[i].as); }));
      if (!f.ok) break;
      const hopeless = parts.filter((_, i) => !fixes[i].ok && fixes[i].problem.startsWith("Blocked:")).flat().map(place); // two of them said so, one after the other
      // The checks run and the Checker looks at the fix at the same time. Only when a check fails does the Checker have to rule, and then they are free again.
      const seen = found, [first, c] = yield* Effect.all([
        gate(`final${tag}`),
        checks(`confirm${tag}`, B.confirm({ findings: seen, branch: main.branch }), Shape.Verdicts, { timeout: "15 minutes" }),
      ], { concurrency: 2 });
      g = first.ok ? first : yield* passing(`final${tag}`, first);
      if (!c.value) {
        unproven.push("The Checker did not confirm that the problems are fixed.");
        break; // no word isn't "fixed": they all stay open, and nobody says what to fix again
      }
      // The same for a finding they left out: it stays open, and isn't fixed once more, because nobody said what is still wrong.
      const unsaid = seen.filter((_, i) => !c.value.verdicts.some((v) => v.n === i + 1));
      if (unsaid.length) unproven.push(`The Checker did not say whether ${count(unsaid.length, "problem")} of ${seen.length} ${unsaid.length === 1 ? "is" : "are"} fixed.`);
      given.push(...unsaid);
      const still = c.value.verdicts.filter((v) => v.real && seen[v.n - 1]).map((v) => ({ ...seen[v.n - 1], proof: v.reason }));
      given.push(...still.filter((x) => hopeless.includes(place(x))));
      found = still.filter((x) => !hopeless.includes(place(x)));
      if (found.length && n < FIXERS) rethought = yield* rethink(`review${n}`, say(found), [f.said ?? "A fix that changed nothing"], "Checker");
    }
    found = [...given, ...found];
    const left = idsOf(found), gone = idsOf(findings).filter((x) => !left.includes(x));
    if (gone.length) yield* code("mistakes gone", async () => gone.forEach((x) => N.ended(root, x, "works")));
    return found.map((f) => `${place(f)}${tries.has(place(f)) ? ` Tried, and it didn't help: ${tries.get(place(f)).join(" Then: ")}` : ""}`);
  });

  const review = Effect.gen(function* () {
    yield* phase("review", "Someone who didn't build it is looking for mistakes.");
    const watch = yield* code("watch list", watchList);
    if (watch.length) notes.push(`Pointed out to the Checker: ${watch.map((w) => clip(w, 160)).join("; ")}`);
    const news = yield* code("news review", async () => board(id));
    // Whoever misread the contract writes a wrong test and finds the work right. In a large job, where that costs most, somebody else reads it all with fresh eyes.
    const fresh = size === "large" && !!checker?.thread, known = !!checker?.thread && !fresh;
    const others = fresh ? yield* code("fresh reviewer", async () => { // the same model again beats one of the Lead's company
      const next = choose(await ranked(config, "reviewer", undefined, [], [checker.m.id], undefined, undefined, hired, undefined, lead.m.family));
      return next && next.family !== lead.m.family ? [checker.m.id] : [];
    }) : [];
    const r = yield* checks("reviewer", B.reviewer({ goal, answers, contract, acceptance, watch, base: start.base, board: news, branch: main.branch, known }) + (known ? "" : lens("", "", calls.methods) + lookAs({ text: `${goal}\n${contract}`, ...calls })), Shape.Review, fresh ? { fresh, exclude: others } : {});
    if (!r.value) unproven.push(`The Checker did not finish the review: ${clip(r.reason, 120)}`);

    // Findings must point at real lines.
    const unhappy = r.value?.verdict === "FIX";
    const found = unhappy ? yield* code("sift findings", () => R.realFindings(main.dir, r.value.findings)) : [];
    if (unhappy && !found.length) unproven.push(`The Checker was not satisfied but pointed at nothing that exists: ${clip(r.value.findings.map((f) => f.problem).join("; ") || "no reason given")}`);
    const closed = (r.value?.closed ?? []).filter((c) => c.proof && start.left.some((x) => x.id === c.note));
    if (closed.length) yield* code("close old items", async () => closed.forEach((c) => N.forget(root, c.note, c.proof)));
    // The same thing slow in three runs is worth a fix for good: its cause goes in with the rest that has to be repaired.
    const slow = yield* slowness("review", 0), where = /^Where: (.+?):(\d+)/m.exec(slow);
    return yield* fixFindings([...found, ...(where ? [{ file: where[1], line: Number(where[2]), problem: "makes a command of this project slow, in run after run", proof: slow }] : [])]);
  });

  if (!config.review) notes.push("Review is turned off in your settings, so no AI reviewed this work.");
  // Next to the review, because it changes nothing in this work: what building it taught is where the next version starts.
  const [found, next] = yield* Effect.all([
    config.review ? review : Effect.succeed([]),
    g.ok ? inspired("next", `The work is built and passes its checks: ${plan.summary}\nIt is on the branch ${main.branch}.${notes.length ? `\nWhat happened on the way:\n${notes.map((x) => `- ${clip(x, 300)}`).join("\n")}` : ""}`, "The next version. This one is finished and stays as it is.") : Effect.succeed(null),
  ], { concurrency: 2 });
  const open = [...found, ...(g.ok ? [] : disputed.map((d) => `Your project's own test ${d.file}${d.test ? ` ${d.test}` : ""} fails, and the Judge says that the test is wrong, not the work: ${d.reason} It still counts until you decide.`))];
  for (const p of yield* lateNews("built")) notes.push(clip(p.text, 900));
  unproven.push(...yield* code("still out", async () => stillOut(running)));
  if (next) notes.push(`An idea for the next version, from the Wildcard: ${clip(next.text, 600)}`);

  // Repairs and review fixes come after the score was taken, so it is taken again from what is delivered.
  if (top) {
    const late = yield* code("score delivered", async () => {
      if (await R.headOf(main.dir) === top.head) return null;
      const now = await measured(main.dir, top.m);
      const ruled = (await R.changedFiles(main.dir, top.head)).some((f) => isRuler(top.m, f));
      const kept = beats(top.m, now, top.score) ? `mnm/${id}/best` : null;
      if (kept) await R.pin(root, kept, top.head);
      return { now, ruled, kept };
    });
    if (late) {
      const after = late.now.valid ? late.now.score : null;
      if (after !== scored.after) notes.push(`After the later fixes the score is ${show(late.now)}.`);
      scored.after = after;
      if (late.ruled) unproven.push("A later fix changed the ruler, so its score doesn't compare with the earlier ones.");
      if (late.kept) unproven.push(`The delivered score is ${show(late.now)}, but it was ${show(top.score)} before later fixes. That version is on ${late.kept}.`);
    }
  }

  // ===== 8. Finish: what the user gets to read, and what the next run should know =====

  if (checker && checker.m.family === lead.m.family) unproven.push("No other company's AI was free, so the Lead's work was checked by an AI of the same company.");

  if (shaky().length) unproven.push(`Failed once among the other tests and passed alone right after: ${clip(shaky().join("; "), 400)}`);
  for (const r of g.raw.filter((x) => x.broken)) unproven.push(`The check ${r.name} of a mod could not run, so it says nothing about this work: ${r.said}`);
  if (!g.tested) unproven.push("No test ran on this work.");
  else if (g.skipped) unproven.push(`${count(g.skipped, "hidden test")} could not run on this computer, so nobody knows about what ${g.skipped === 1 ? "it checks" : "they check"}.`);
  else if (evil.ok && !g.left) unproven.push("Every hidden test was dropped, so only the project's own tests checked it.");

  const isCheckOnlyGap = (text) => /: ### (test|lint|types|build|harsh tests|[a-z\d-]+: [a-z\d-]+) failed\b/.test(String(text));
  const realUnfinished = g.ok && !open.length ? unfinished.filter((u) => !isCheckOnlyGap(u)) : unfinished;
  const superseded = g.ok && !open.length ? unfinished.filter(isCheckOnlyGap) : [];
  if (superseded.length) notes.push(`Earlier worker check failures were resolved by later repairs/checks: ${superseded.map((u) => clip(u.split(":")[0], 80)).join(", ")}.`);
  const ok = g.ok && !realUnfinished.length && !open.length;
  const simple = yield* simply({ ok, summary: plan.summary, checks: g.results, unfinished: realUnfinished, openFindings: open, notes, unproven, ...(scored && { score: scored }) });
  return yield* code("finish", async () => {
    if (await R.state(root).then((s) => s !== start.state, () => false)) {
      notes.push("Your own folder changed during this run. If that wasn't you, look at it with git status.");
    }
    if (await R.addCi(main.dir)) notes.push("Added a CI file that runs the same checks on GitHub.");
    const files = (await R.changedFiles(main.dir, start.base).catch(() => [])).slice(0, 200);
    const out = {
      branch: main.branch, ok, summary: plan.summary, size: await R.stat(main.dir, start.base),
      checks: g.results, unfinished: realUnfinished, openFindings: open, notes, unproven,
      droppedTests: dropped.map((d) => `${d.file}${d.test ? ` ${d.test}` : ""}: ${d.reason}`), ...(scored && { score: scored }),
    };
    log({ type: "phase", phase: "done", plain: "Finished." });

    const left = [...realUnfinished, ...open, ...(g.ok ? [] : [`Not passing: ${g.results.filter((r) => r.endsWith(": failed")).join(", ")}`])];
    const how = !ok ? "Not finished" : unproven.length ? "Built, not fully checked" : "Built and checked";
    const end = !ok ? (g.ok ? "less" : "failed") : unproven.length ? "thin" : "works";
    N.ended(root, planned, end);
    jot({ kind: "result", text: `${how}: ${plan.summary}`, why: clip([...left, ...unproven].join("; ")), by: "the checks", proven: true, ...E.result({ how, goal, out, end }), from: [planned] });
    // What worked is worth doing again: the next Lead reads it.
    if (ok && way) jot({ kind: "result", text: `A way of working that passed every check: ${way}`, why: `for: ${clip(plan.summary, 200)}`, by: "the checks", proven: true });
    const where = `on the branch ${main.branch}, ${new Date().toISOString().slice(0, 10)}`;
    for (const text of left.slice(0, 8)) jot({ kind: "open", text, why: where, by: "the checks", proven: true, end: "open", from: [planned] });

    // Last of all: these are notes about the work, not part of it.
    try { const first = folder(main.dir) === "none"; if (share(root, main.dir, id)) { await R.commitNotes(main.dir); if (first) out.notes.push(FIRST); } } catch (e) { out.notes.push(`The notes could not be shared: ${clip(e.message, 160)}`); }

    const done = unproven.length ? "Done, but it could not be fully checked." : "Done, and it passed every check.";
    const endEvent = {
      ...out, files, took: took(id),
      plain: ok
        ? (needsLeadHeadline(simple?.askedStatus, simple?.bestLead) ? `${simple.answer} ${done}` : `${done} ${simple?.answer ?? plan.summary}`)
        : (simple?.answer ? `${simple.answer} See what is left below.` : "Finished, but not everything works. See what is left below."),
    };
    await finalReport(id, endEvent);
    log({ type: "end", ...endEvent });
    await clean({ me: true, copy: main.dir, since: start.at });
    await R.close(root, id);
    await R.drop(root, R.startOf(id));
    return out;
  });
});

/** A run that is stopped or cancelled says so in its log and leaves no copies behind. */
const onEnd = (payload, end) => io(async () => {
  if (payload.explain) {
    forget(end.id);
    if (end.outcome !== "completed") note(payload.explain, { type: "simple", who: "Explainer", failed: true, plain: "Nobody could put it in plain words right now." });
    return;
  }
  forget(end.id);
  leave(runName(end.id));
  const id = runName(end.id), summary = end.reason ?? end.outcome;
  if (end.outcome === "completed") { await tellMnm(id); return wake(payload.wake, id); }
  // Hours of work can be on the branch of a run that was stopped. Whoever goes on needs to know where it is.
  const built = await R.builtSoFar(payload.project, id).catch(() => "");
  const stopped = {
    branch: built, ok: false, outcome: end.outcome, summary, size: "", checks: [], unfinished: [], droppedTests: [], openFindings: [], notes: [], unproven: [],
    plain: `Stopped before it was finished. ${summary}${built ? ` What was built so far is on the branch ${built}.` : ""}`,
  };
  await finalReport(id, stopped);
  note(id, { type: "end", ...stopped });
  await tellMnm(id);
  await wake(payload.wake, id);
  const root = await R.rootOf(payload.project).catch(() => null);
  if (root) N.write(root, { kind: "result", text: `Stopped before it was finished: ${payload.goal}`, why: summary, by: "the checks", run: id, proven: true });
  // Background checks on Windows can hold main.dir open while git worktree remove retries; finish cleanup without blocking stop.
  const cleanup = leftovers(payload.project, { run: id, me: true, keep: [root ?? payload.project] }).catch(() => {}).then(() => R.close(payload.project, id)).then(() => R.drop(payload.project, R.startOf(id))).catch(() => {});
  await Promise.race([cleanup, new Promise((r) => setTimeout(r, 500).unref())]);
});

export default workflow("mnm-swarm", { version: 6, payload: Shape.Payload, returns: Shape.Result, concurrency: 4, onEnd }, swarm);
