// Beating a score: attempts compete, code measures them, picks the winner and decides whether another one is worth its tokens. Part of the workflow, like decide.mjs:
// it runs inside mnm-swarm.ts, which passes in its helpers, and uses the globals that T3 sets.
import * as B from "../agents/briefs.mjs";
import { attempt } from "../memory/entries.mjs";
import { paretoFronts, selectCandidate } from "./frontier.mjs";
import { alike } from "../improve/improve.mjs";
import { company, KNOBS, knobsIn, lanesNow, seeded, tuneKnobs } from "./knobs.mjs";
import { doneBefore } from "../memory/library.mjs";
import { archiveCandidates, beats, gate, heldOut, holds, isRuler, nearMiss, reached, show } from "./measure.mjs";
import { ParadigmTracker, Yield } from "./paradigm.mjs";
import { clip, count } from "../run/plan.mjs";
import * as R from "../run/repo.mjs";
import * as Shape from "../agents/schemas.mjs";
import { needsAlone, staticCheck } from "./static.mjs";

/** The most attempts and the most side by side, for a job of this size. */
const MOST = { small: [4, 2], normal: [9, 3], large: [15, 3] };
/** An attempt that is expected to bring less isn't made: a part of the score, or of the way to the target. And `solved`: how near to perfect the ruler's own gaps may be. */
const WORTH = 0.01, SOLVED = 0.001;

/** The next round, by what an attempt is expected to bring: how many, how strong, and how long. Null: no more. `gaps`: how much better each case could still get, where the ruler says so. */
export function effort({ expected, gaps, left, wide }) {
  const room = gaps && Object.keys(gaps).length ? Math.max(...Object.values(gaps)) : 1;
  if (left < 1 || expected < WORTH || room <= SOLVED) return null;
  const gain = Math.min(expected, room), [n, difficulty, minutes] = gain >= 0.1 ? [3, "hard", 45] : gain >= 0.02 ? [2, "hard", 30] : [1, "medium", 20];
  return { n: Math.min(n, wide, left), difficulty, minutes };
}

/** What `now` brought, as a part of the way to the target or of the score before it. */
export function gainOf(m, first, best, now) {
  if (!now.valid) return 0;
  if (!best.valid) return 1;
  const by = Number.isFinite(m.target) && first.valid && m.target !== first.score ? Math.abs(m.target - first.score) : Math.abs(best.score) + 1e-8;
  return Math.max(0, ((now.score - best.score) * (m.better === "lower" ? -1 : 1)) / by);
}

/** How much better each case could get: what the ruler says, or else what another version already reaches there. */
export function gapsOf(m, best, versions) {
  if (best.gaps) return best.gaps;
  const sign = m.better === "lower" ? -1 : 1;
  return Object.fromEntries(Object.entries(best.cases ?? {}).map(([c, s]) => {
    const top = Math.max(s * sign, ...versions.map((v) => (v.cases && c in v.cases ? v.cases[c] * sign : -Infinity)));
    return [c, Math.min(1, (top - s * sign) / (Math.abs(s) + 1e-8))];
  }));
}
/** The case with the most to gain. Every attempt that was aimed at one and didn't help halves it, so nobody is stuck on a wall. Null when all are alike. */
export function aim(gaps, misses) {
  const list = Object.entries(gaps).map(([c, g]) => [c, g * 0.5 ** (misses[c] ?? 0)]).sort((a, b) => b[1] - a[1]);
  return list.length > 1 && list[0][1] > SOLVED ? list[0][0] : null;
}

/** Inside a step: the stages, then its numbers tuned by code, then the cases nobody saw. `best`: what it has to beat. `sure`: it passed the cheap stages. */
export async function weighed(dir, m, best = null, { ms, sure } = {}) {
  let s = await gate(dir, m, best, { sure }), tuned = "";
  if ((s.valid || s.lost) && knobsIn(dir)) {
    const steady = best?.valid ? best : s, seconds = steady.seconds ?? 1;
    const t = await tuneKnobs(dir, m, { ms: ms ?? Math.min(600000, Math.max(20000, seconds * 60000)), lanes: await lanesNow(!steady.spread), spread: steady.spread });
    if (t) {
      const after = await gate(dir, m, best);
      if (after.valid && (!s.valid || beats(m, s, after))) {
        tuned = `Code tuned ${Object.keys(t.to).filter((k) => t.to[k] !== t.from[k]).map((k) => `${k} ${t.from[k]} -> ${t.to[k]}`).join(", ")} in ${t.runs} runs`;
        s = after;
        await R.keep(dir, KNOBS, "Tune the numbers");
      } else t.undo();
    }
  }
  if (m.held?.length && s.valid && (!best || beats(m, best, s))) {
    const held = await heldOut(dir, m, best?.held);
    if (held) s = { ...s, held };
  }
  return { s, tuned };
}

/** The score to beat for whoever is measured in company, which cost it `drag`. */
const eased = (m, best, drag) => { const by = m.better === "lower" ? drag : -drag; return drag ? { ...best, score: best.score + by, samples: best.samples.map((x) => x + by) } : best; };

/** `first`: the gate that ran before. Returns the score for the result, and the last gate. */
export const climb = Effect.fn(function* (plan, first, { goal, contract, size, id, root, main, home, code, log, jot, pick, turnOf, copyOf, standing, welcome, dream, rules, passing, notes, unproven, from }) {
  const base = yield* code("score base", async () => {
    // Held-out cases are never shown ones too, and no worker hears of them.
    const cases = [...new Set(plan.cases ?? [])], held = [...new Set(plan.held ?? [])].filter((c) => !cases.includes(c)), m = { ...plan, cases, held };
    const before = await gate(main.dir, m);
    // A ruler that doesn't know its own cases is measured as a whole, as one that names none.
    if (before.valid && !cases.every((c) => c in (before.cases ?? {}))) m.cases = [];
    const { s: best, tuned } = await weighed(main.dir, m);
    if (best.valid && held.length && !best.held) m.held = [];
    const beside = await company(main.dir, m, tuned ? [best] : [before, best], { wide: MOST[size][1] }).catch((e) => ({ n: 1, drag: 0, why: e.message }));
    log({ type: "phase", phase: "test", plain: `The score to beat: ${show(best)}.${tuned ? ` ${tuned}.` : ""}${beside.n > 1 ? ` Measuring ${beside.n} at once doesn't change it, so attempts are measured side by side.` : beside.why ? ` Attempts are measured one at a time: ${clip(beside.why, 200)}.` : ""}` });
    return { m, before, best, tuned, beside, head: await R.headOf(main.dir) };
  });
  const { m, before } = base, sign = m.better === "lower" ? -1 : 1, [most, wide] = MOST[size];
  if (plan.held?.length && !m.held.length) unproven.push("The ruler can't measure its held-out cases, so nothing shows that the score holds on cases nobody saw.");

  let best = base.best, table = [], archive = [], changed = !!base.tuned, left = most, round = 0, paid = false, why = "", beside = base.beside.n;
  const versions = [{ name: "the first", head: base.head, score: best.score, cases: best.cases }], misses = {}, taken = {};
  const ideas = new ParadigmTracker({ windowSize: wide }), pays = new Yield(), random = seeded(1);
  const names = () => versions.map((v) => ({ ...v, cases: v.cases ?? {} }));

  /** Another version to start from, where it is best on some case and the current one isn't. */
  const parent = () => {
    const now = versions.findLast((v) => v.best) ?? versions[0], fronts = paretoFronts(names().map((v) => Object.fromEntries(Object.entries(v.cases).map(([c, s]) => [c, s * sign]))));
    const i = selectCandidate(fronts, versions.map((v) => (Number.isFinite(v.score) ? v.score * sign : -Infinity)), random), v = versions[i];
    if (!v || v === now) return null;
    return { ...v, at: `mnm/${id}/from-${i}`, on: Object.keys(fronts).filter((c) => fronts[c].includes(i) && !fronts[c].includes(versions.indexOf(now))) };
  };
  /** One call for three ideas. Whatever says the same as an earlier attempt goes before anybody writes code for it. */
  const think = Effect.fn(function* (n) {
    const got = yield* dream(`ideas ${n}`, B.newIdeas({ goal, ruler: m, best: show(best), table, tried: ideas.previouslyTried(), gaps: gapsOf(m, best, versions), branch: main.branch }), Shape.Ideas);
    const said = (got?.ideas ?? []).map((x) => x.trim()).filter(Boolean), fresh = [];
    for (const x of said) if (![...table.map((t) => t.idea), ...ideas.triedParadigms.map((p) => p.idea), ...fresh].some((t) => alike(t, x))) fresh.push(x);
    ideas.set(fresh.slice(0, 3).map((idea) => ({ idea })), best.valid ? best.score * sign : 0);
    return said.length > 0 && !fresh.length; // only old ones: nobody here knows anything new
  });

  for (;;) {
    if (reached(m, best)) break;
    const next = effort({ expected: pays.average(), gaps: best.gaps, left, wide });
    if (!next) { if (left > 0) why = " It stopped there, because another attempt was expected to bring too little."; break; }
    const n = ++round;
    if (ideas.isStagnating() && (yield* think(n))) { why = " It stopped there, because every new idea was an earlier one again."; break; }
    const jobs = [], crew = [], aimed = { ...misses }, need = { difficulty: next.difficulty, need: `worker/${next.difficulty}` };
    for (let i = 0; i < next.n; i++) {
      // A different model for each where there is one: the same model mostly has the same ideas.
      const other = yield* pick(`try ${n}.${i + 1}`, "manager", { ...need, exclude: crew.map((x) => x.id), optional: true, now: true });
      crew.push(other ?? crew[i % Math.max(1, crew.length)] ?? (yield* pick(`try ${n}.${i + 1} any`, "manager", need)));
      const idea = !(paid && i === 0) && ideas.getCurrent()?.idea;
      if (idea) ideas.use();
      const on = aim(gapsOf(m, best, versions), aimed), start = n > 1 && (i > 0 || next.n === 1) ? parent() : null;
      if (on) aimed[on] = (aimed[on] ?? 0) + 1;
      jobs.push({ name: `try ${n}.${i + 1}`, who: crew[i], idea, on, start, angle: idea ? `Make this idea work, and measure early whether it can: ${idea}${taken[idea] ? `\nTried once already: ${taken[idea]}` : ""}` : B.ANGLES[i % B.ANGLES.length] });
    }
    const turns = yield* Effect.all(jobs.map(({ name, who, angle, idea, on, start }) => Effect.gen(function* () {
      const label = `Attempt ${name.slice(4)}`;
      const earlier = yield* code(`start ${name}`, async () => {
        if (start) await R.pin(root, start.at, start.head);
        log({ type: "job", job: name, lane: "council", label, model: who.id, difficulty: next.difficulty, state: "working", text: angle, why: who.why, plain: `Trying to beat ${show(best)}.` });
        const past = await doneBefore(root, idea || goal, { as: "build", cwd: main.dir, skip: [from] }).catch(() => []);
        await welcome(name, { who: label, as: "build", had: past.map((x) => x.id) });
        return past.map((x) => x.line);
      });
      const brief = B.attempt({ goal, contract, ruler: m, best: show(best), table, earlier, angle, on, start, minutes: next.minutes, now: main.branch }) + standing("work", name, "Worker");
      return yield* turnOf(name, who, {
        project: home, model: who.model, title: label, returns: Shape.Work, timeout: `${next.minutes} minutes`, brief, workspace: copyOf(start ? start.at : main.branch),
      }, {
        role: "manager", label, anew: brief, pick: need,
        mark: (by, step, thread, plain) => log({ type: "job", job: name, lane: "council", label, model: by.id, difficulty: next.difficulty, step, thread, state: "working", text: angle, plain }),
      });
    })), { concurrency: "unbounded" });

    const rowOf = (i, problem, more) => ({ name: jobs[i].name, id: turns[i].m.id, angle: jobs[i].angle, said: turns[i].value?.summary ?? "", thread: turns[i].thread?.threadId, text: `Not counted: ${clip(problem, 200)}`, problem, ...more });
    /** Inside a step: { dir } when there is something to measure, or else its { row }. `alone`: nothing may run beside it, or it is tuned, which takes the cores itself. */
    const ready = async (i) => {
      const turn = turns[i], v = turn.value, { name } = jobs[i], row = (...a) => ({ row: rowOf(i, ...a) });
      if (turn.outcome !== "done" || v.blocked) return row(turn.reason ?? v?.blocked, { untried: true });
      const opts = rules();
      try {
        const c = await R.collect(root, v.worktree, main.branch, name, opts.mine);
        const touched = c.changed.filter((f) => isRuler(m, f) || f.startsWith(R.EVIL + "/"));
        if (touched.length) return row(`It changed the ruler itself: ${touched.join(", ")}`, { untried: true });
        const broken = await staticCheck(c.dir, c.changed);
        if (broken) return row(`It doesn't even parse: ${broken}`);
        const r = await R.inspect(root, v.worktree, main.branch, name, opts);
        return r.ok ? { dir: r.dir, alone: !!knobsIn(r.dir) || !!needsAlone(r.dir, r.changed, "", { wide: true }) } : row(r.problem);
      } catch (e) { return row(e.message); }
    };
    /** Inside a step: measured with nothing beside it. Only this makes a winner. */
    const weigh = async (i, dir, sure) => {
      try {
        const { s, tuned } = await weighed(dir, m, best, { sure }), won = beats(m, best, s) && holds(m, best, s);
        const text = s.lost ? s.note : !s.valid ? `Not valid: ${s.note}` : `Scored ${show(s)}${!won && beats(m, best, s) ? ", but only on the cases it could see: on others it is no better, so it doesn't count" : ""}`;
        return rowOf(i, "", { text: tuned ? `${text}. ${tuned}` : text, score: s, won, head: await R.headOf(dir) });
      } catch (e) { return rowOf(i, e.message); }
    };
    /** Inside a step: measured beside others, which only says who is worth measuring alone. */
    const bar = eased(m, best, base.beside.drag);
    const glance = async (i, dir) => {
      try {
        const s = await gate(dir, m, bar, { times: best.spread ? 3 : 1 });
        return rowOf(i, "", { text: s.lost ? s.note : !s.valid ? `Not valid: ${s.note}` : `Scored ${show(s)}`, score: s, won: false, up: beats(m, bar, s), head: await R.headOf(dir) });
      } catch (e) { return rowOf(i, e.message); }
    };

    const rows = [], lanes = beside > 1 && jobs.length > 1 ? yield* code(`room ${n}`, async () => (Number(process.env.MNM_SCORE_LANES) >= 1 ? beside : Math.min(beside, await lanesNow(true)))) : 1;
    if (lanes < 2) {
      for (const [i, job] of jobs.entries()) rows.push(yield* code(`measure ${job.name}`, async () => { const r = await ready(i); return r.row ?? weigh(i, r.dir); })); // one at a time, so that timings stay fair
    } else {
      // Every check is over before the first reading starts, because a test suite is no fair company.
      const at = yield* Effect.all(jobs.map((job, i) => code(`check ${job.name}`, () => ready(i))), { concurrency: "unbounded" });
      const crowd = at.flatMap((x, i) => (x.dir && !x.alone ? [i] : [])), done = new Set();
      const again = Effect.fn(function* (i) { done.add(i); rows[i] = yield* code(`again ${jobs[i].name}`, () => weigh(i, at[i].dir, !!rows[i]?.score?.valid)); });
      at.forEach((x, i) => { if (x.row) { rows[i] = x.row; done.add(i); } });
      if (crowd.length > 1) {
        const got = yield* Effect.all(crowd.map((i) => code(`measure ${jobs[i].name}`, () => glance(i, at[i].dir))), { concurrency: lanes });
        crowd.forEach((i, k) => { rows[i] = got[k]; });
        // Alone again: what company may have broken, and then the best until one wins. With held-out cases all that look better, because only that tells who is fitted.
        const broke = crowd.filter((i) => !rows[i].score?.valid && !rows[i].score?.lost), up = crowd.filter((i) => rows[i].up).sort((a, b) => (rows[b].score.score - rows[a].score.score) * sign);
        for (const i of [...broke, ...up]) {
          const was = rows[i].score;
          yield* again(i);
          const s = rows[i].score, moved = was?.valid ? !s?.valid || Math.abs(s.score - was.score) > Math.max(s.spread, was.spread, best.spread, base.beside.drag) : !!(s?.valid || s?.lost);
          if (moved) { beside = 1; break; } // company does change scores here, so nothing it said counts, now or later
          if (rows[i].won && !m.held.length) break;
        }
        if (beside > 1) for (const i of crowd) done.add(i);
      }
      for (const i of jobs.keys()) if (!done.has(i)) yield* again(i);
    }

    const now = yield* code(`score ${n}`, async () => {
      const win = rows.filter((x) => x.won).reduce((a, b) => (!a || beats(m, a.score, b.score) ? b : a), null);
      // Not where the branch is now: after a restart in the middle of this, that is the winner already.
      const unmerged = (versions.findLast((v) => v.best) ?? versions[0]).head;
      const problem = win && await R.become(main.dir, win.head, `Better score: ${show(win.score)}`).then(() => "", (e) => e.message);
      let merged = win && !problem;
      // Measured again on the joined work: a lucky reading can't stand, nor one that leaned on a file git ignores in its own copy. A score that never moves needs one reading.
      let fresh = !merged ? best : { ...await gate(main.dir, m, null, { times: win.score.spread ? 3 : 1 }), ...(win.score.held && { held: win.score.held }) }, near = [];
      // One that wasn't there again leaves nothing: the better version before it stays the work.
      if (merged && !beats(m, best, fresh)) {
        await R.backTo(main.dir, unmerged);
        win.text = `Scored ${show(win.score)} in its own copy but ${show(fresh)} on the joined work, so it was not kept`;
        win.score = fresh; fresh = best; merged = false;
      }
      for (const x of rows) {
        const won = merged && x === win, s = x.score;
        log({
          type: "job", job: x.name, lane: "council", label: `Attempt ${x.name.slice(4)}`, model: x.id, difficulty: next.difficulty,
          state: won ? "done" : "failed", text: `${x.text}. ${x.said}`, thread: x.thread, plain: won ? `New best: ${show(fresh)}.` : x.text,
        });
        if (x.untried || !x.said) continue; // out of time or quota, or the ruler was touched: that says nothing about the idea
        const fitted = !!s?.valid && beats(m, best, s) && !holds(m, best, s); // higher only on the cases it saw: that is not close
        const close = !won && !fitted && nearMiss(m, best, s, before);
        if (close) near.push({ name: x.name, model: x.id, angle: x.angle, idea: x.said, score: s.score, spread: s.spread, ...(s.note && { note: s.note }) });
        jot({ ...attempt({ idea: x.said, angle: x.angle, ruler: m, best, score: s, won, near: close, fitted, problem: x.problem || (s?.lost ? s.note : "") || (won ? "" : x.text), head: x.head }), model: x.id, from: [from] });
      }
      return { best: fresh, winner: merged ? win.name : "", archive: archiveCandidates(m, archive, near, 5), ...(merged && { head: await R.headOf(main.dir) }) };
    });

    const gain = gainOf(m, before, best, now.best), was = best;
    ({ best, archive } = now);
    left -= jobs.length; paid = !!now.winner; changed ||= paid;
    rows.forEach((x, i) => {
      const won = x.name === now.winner, { idea, on } = jobs[i], text = `${x.text}. Idea: ${x.said || x.angle}`;
      ideas.recordImprovement(won, best.valid ? best.score * sign : 0);
      pays.record(won ? gain : 0);
      table.push({ text, idea: idea || x.said });
      if (idea) taken[idea] = clip(x.text, 300);
      if (on && !(x.score?.cases && (x.score.cases[on] - (was.cases?.[on] ?? NaN)) * sign > 0)) misses[on] = (misses[on] ?? 0) + 1;
      if (x.head && (x.score?.valid || x.score?.lost)) versions.push({ name: x.name, head: won ? now.head : x.head, score: x.score.score, cases: x.score.cases, ...(won && { best: true }) });
    });
  }

  // The best score measured, and the commit that had it: a later fix can cost some of it.
  const top = { m, head: yield* code("score top", () => R.headOf(main.dir)), score: best };
  let g = first;
  if (changed) {
    g = yield* passing("score");
    best = yield* code("score final", async () => ({ ...await gate(main.dir, m), ...(m.held.length && { held: await heldOut(main.dir, m) }) })); // a repair may have cost some of it
  }
  yield* code("score tidy", async () => { for (let i = 0; i < versions.length; i++) await R.drop(root, `mnm/${id}/from-${i}`); });
  const tries = count(table.length, "attempt");
  notes.push(`Score: ${show(before)} at first, ${show(best)} after ${tries}.${base.tuned ? ` ${base.tuned}.` : ""}${why}`);
  if (best.held && base.best.held) notes.push(`On ${count(m.held.length, "case")} that no attempt was told about: ${show(base.best.held)} at first, ${show(best.held)} now.`);
  if (archive.length) notes.push(`Near-miss candidates kept (${archive.length}): ${archive.map((c) => `${c.idea} (${show({ valid: true, score: c.score })})`).join("; ")}.`);
  if (!best.valid) unproven.push("No attempt gave an answer the ruler accepts.");
  else if (!Number.isFinite(m.target)) unproven.push(`${show(best)} is the best of ${tries}, not proven to be the best possible.`);
  else if (!reached(m, best)) unproven.push(`The target ${m.target} was not reached in ${tries}. That doesn't show it is impossible.`);
  return { g, top, scored: { before: before.valid ? before.score : null, after: best.valid ? best.score : null, tries: table.length, ...(archive.length && { archive }) } };
});
