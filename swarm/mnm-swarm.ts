// MnM swarm: a council plans and reviews, managers split the work, cheap workers write it, plain code checks it.
// Runs on T3 Code's workflow engine. Installed to ~/.t3/workflows/ with its helpers in ~/.t3/workflows/mnm/.
import * as B from "./mnm/briefs.mjs";
import { KIT } from "./mnm/kit.mjs";
import { ready } from "./mnm/tools.mjs";
import { loadConfig, merge, userRules } from "./mnm/config.mjs";
import { failures, detect, runChecks } from "./mnm/gates.mjs";
import { beats, reached, score } from "./mnm/measure.mjs";
import { survivors } from "./mnm/mutate.mjs";
import * as N from "./mnm/notes.mjs";
import { isLimit, pause, readModels } from "./mnm/providers.mjs";
import * as R from "./mnm/repo.mjs";
import { choose, menu, rank } from "./mnm/router.mjs";
import { loadAA, readRecord, recordJob } from "./mnm/scores.mjs";

const { workflow, agent, ask, step, title, stop } = T3;
const S = Schema;
const Text = S.String;
const list = (x) => S.Array(x);

const Task = S.Struct({
  id: Text, title: Text, instructions: Text, files: list(Text), needs: list(Text),
  difficulty: S.Literals(["easy", "medium", "hard"]), model: Text,
});
const planned = {
  summary: Text, contract: Text, acceptance: list(Text),
  lanes: list(S.Struct({ id: Text, title: Text, goal: Text, manager: Text, tasks: list(Task) })),
  measure: S.optional(S.Struct({ command: Text, better: S.Literals(["higher", "lower"]), files: list(Text), target: S.optional(S.Number) })),
};
/** What a council member or manager returns: its own fields, plus a sentence for plain mode. */
const talk = (fields) => S.Struct({ ...fields, plain: S.optional(Text) });
const Stance = S.Literals(["agree", "dispute", "refine"]);
const Plan = talk(planned);
const Settled = talk({ ...planned, rulings: list(S.Struct({ n: S.Number, stance: Stance, text: Text })) });
const Stances = talk({ stances: list(S.Struct({ about: Text, stance: Stance, text: Text })) });
const Questions = talk({
  size: S.Literals(["small", "normal", "large"]), why: Text,
  questions: list(S.Struct({ question: Text, choices: list(Text) })), challenges: list(Text),
});
const Found = talk({ found: list(S.Struct({ what: Text, where: Text, effect: Text })), dealbreaker: S.optional(Text), tools: S.optional(list(S.Struct({ name: Text, url: Text, install: Text, why: Text }))) });
const posts = S.optional(list(S.Struct({ to: Text, text: Text })));
const Split = talk({ tasks: list(Task), posts });
const Checked = talk({ fixes: list(Task), posts });
const Work = S.Struct({ worktree: Text, summary: Text, tell: S.optional(Text), learned: S.optional(Text), wrong: S.optional(list(S.Struct({ note: Text, proof: Text }))), blocked: S.optional(Text) });
const Evil = S.Struct({ worktree: Text, summary: Text, command: Text, blocked: S.optional(Text) });
const Ruling = talk({ wrongTests: list(S.Struct({ file: Text, reason: Text })), fix: Text });
const Review = talk({
  verdict: S.Literals(["PASS", "FIX"]),
  findings: list(S.Struct({ file: Text, line: S.Number, problem: Text, proof: Text, missing: S.optional(S.Boolean) })),
  closed: S.optional(list(S.Struct({ note: Text, proof: Text }))),
});
const Verdicts = talk({ verdicts: list(S.Struct({ n: S.Number, real: S.Boolean, reason: Text })) });
const Result = S.Struct({
  branch: Text, ok: S.Boolean, summary: Text, size: Text, checks: list(Text), unfinished: list(Text),
  droppedTests: list(Text), openFindings: list(Text), notes: list(Text), unproven: list(Text),
  score: S.optional(S.Struct({ before: S.NullOr(S.Number), after: S.NullOr(S.Number), tries: S.Number })),
});

const io = (f) => Effect.tryPromise({ try: f, catch: (e) => new Error(String(e?.message ?? e)) });
/** A journaled code step. JSON in, JSON out. */
const code = (name, f) => step(name, { returns: S.Any }, io(async () => JSON.parse(JSON.stringify((await f()) ?? null))));
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "part";

const runName = (id) => slug(id).slice(-12).replace(/^-/, "");
const clip = (s, n = 300) => String(s ?? "").slice(0, n);
const count = (n, what) => `${n || "no"} ${what}${n === 1 ? "" : "s"}`;

async function ranked(base, role, difficulty = "medium", avoidFamilies = [], exclude = [], effort, need) {
  const config = effort ? { ...base, effort: { ...base.effort, [role]: effort } } : base;
  return rank({ role, difficulty, need, avoidFamilies, exclude, config, models: readModels(), aa: await loadAA(), record: readRecord() });
}

/** Sorts tasks so each comes after what it needs, and gives each a unique key. A circular need is dropped, not waited on. */
export function order(tasks) {
  const keys = new Map(), done = new Set(), out = [];
  const left = tasks.map((t) => {
    let key = slug(t.id);
    while ([...keys.values()].includes(key)) key += "-x";
    keys.set(keys.has(t.id) ? key : t.id, key);
    return { ...t, key };
  });
  while (left.length) {
    const ready = left.findIndex((t) => t.needs.every((n) => !keys.has(n) || done.has(keys.get(n))));
    const [t] = left.splice(Math.max(0, ready), 1);
    out.push({ ...t, needs: t.needs.map((n) => keys.get(n)).filter((k) => done.has(k)) });
    done.add(t.key);
  }
  return out;
}

const swarm = Effect.fn(function* (payload, run) {
  const { goal } = payload;
  const id = runName(run.id);
  const log = (e) => R.note(id, e);
  const phase = (name, plain, more = {}) => code(`phase ${name}`, async () => log({ type: "phase", phase: name, plain, ...more }));
  yield* title(`MnM: ${goal.split("\n")[0].slice(0, 80)}`);

  const start = yield* code("start", async () => {
    const repo = await R.open(payload.project, id);
    const config = merge(loadConfig(), payload.options), blobs = await R.blobs(repo.main.dir);
    const recall = (as) => N.recall(repo.root, { as, text: goal, blobs, skipRun: id });
    const book = { plan: recall("plan"), judge: recall("judge") }, left = N.open(repo.root).slice(0, 8).map(({ id, text, why }) => ({ id, text: `${text}${why ? ` (${why})` : ""}` }));
    N.write(repo.root, { kind: "goal", text: goal, by: "the user", run: id, proven: true });
    const d = detect(repo.main.dir);
    log({ type: "start", goal, project: repo.root, branch: repo.main.branch, runId: run.id, plain: "Started. Your own files stay untouched; the work happens in a copy." });
    return { ...repo, checks: d.checks.map((c) => c.name), missing: d.missing, config, book, left, kit: B.kit(KIT, ready()), rules: userRules(repo.root) };
  });
  const { root, main, config } = start;
  const jot = (n, blobs) => N.write(root, { run: id, ...n }, blobs);

  /** Picks a model with code, honouring an AI's choice when it is on the shortlist. */
  const pick = (name, role, o = {}) => code(`pick ${name}`, async () => {
    const rows = await ranked(config, role, o.difficulty, o.avoid, o.exclude, o.effort, o.need);
    const c = choose(rows, o.wanted);
    if (!c && !o.optional) throw new Error(`No ${role} model is available. Check which models this run may use, which providers are on in T3 Code, and their quota.`);
    const facts = menu(rows).split("\n").find((l) => l.startsWith(`- ${c?.id}: `))?.slice(c.id.length + 4).replace(/^code's pick, /, "");
    if (c && o.who) log({ type: "thinking", who: o.who, model: c.id, plain: `The ${o.who} is thinking.` });
    return c && { ...c, why: `${c.honoured ? "The planner chose it" : "Best score for this kind of job"}: ${facts}` };
  });

  /** A council member or manager who reads and answers. `after` continues an earlier one's thread, so it still knows the project. */
  const read = Effect.fn(function* (name, role, label, brief, returns, o = {}) {
    const m = o.after?.m ?? (yield* pick(name, role, { ...o, who: label }));
    const r = yield* agent.try(name, {
      brief: brief + (o.after ? "" : B.ROLE + start.kit + B.rules(start.rules) + B.notebook(start.book[o.book ?? "plan"])) + (config.plain ? B.SAY : ""), returns, timeout: o.timeout ?? "30 minutes",
      ...(o.after ? { thread: o.after.thread } : {
        project: root, model: m.model, title: label, workspace: { type: "worktree", baseRef: main.branch, startFromOrigin: false },
      }),
    });
    const ok = r.outcome === "done";
    yield* code(`log ${name}`, async () => (!ok && isLimit(r.reason) && pause(m.id), log({
      type: "said", who: label, role: label.endsWith(" manager") ? "manager" : "council", model: m.id, ok, text: ok ? r.value : r.reason, thread: r.thread?.threadId,
      plain: ok ? r.value.plain ?? `The ${label} is done.` : `The ${label} could not finish.`,
    })));
    return { m, label, thread: r.thread, value: ok ? r.value : null, reason: r.reason };
  });

  /** Null when nobody answered in time or the user left it to us. */
  const askUser = Effect.fn(function* (wait, question, options) {
    if (!config.ask) return null;
    const choices = [...new Set(options)];
    const e = { type: "question", id: slug(wait), wait, title: question, choices };
    yield* code(`open ${wait}`, async () => log({ ...e, state: "open", plain: `Question for you: ${question}` }));
    const a = Option.getOrNull(yield* ask(wait, { title: question, choices, timeout: config.askTimeout }));
    yield* code(`answered ${wait}`, async () => log({ ...e, state: "answered", choice: a?.choice ?? "You decide", plain: !a ? "No answer came, so the team decides." : a.choice === "You decide" ? "You skipped this one, so the team uses its best option." : `You answered: ${a.choice}` }));
    return a && a.choice !== "You decide" ? { choice: a.choice, reason: a.reason } : null;
  });

  // 1. One quick agent sizes the job and questions it. The project's own checks run meanwhile, to learn what is already broken.
  const opening = Effect.gen(function* () {
    yield* phase("questions", "Looking at your project and working out what to ask you.");
    const asked = yield* read("questioner", "manager", "Questioner", B.questioner(goal), Questions, { effort: config.council.effort.quick, timeout: "10 minutes" });
    const set = config.size !== "auto";
    const size = set ? config.size : asked.value?.size ?? "normal", why = set ? "You set the size." : asked.value?.why ?? "Nobody could size it, so it is treated as normal.";
    yield* phase("plan", `This looks like a ${size} job. ${why}`, { size, why });
    const questions = (asked.value?.questions ?? []).slice(0, 5).filter((q) => q.choices.length >= 2);

    // 2. Nothing below waits for the user: the plan is drafted on the suggested answers, and only a different answer reopens it.
    const menus = code("shortlists", async () => ({
      manager: menu(await ranked(config, "manager")), easy: menu(await ranked(config, "worker", "easy")),
      medium: menu(await ranked(config, "worker", "medium")), hard: menu(await ranked(config, "worker", "hard")),
    }));
    const council = Effect.gen(function* () {
      const m = yield* menus;
      const draft = (found) => read("lead", "council", "Lead", B.lead({
        goal, size, answers: questions.map((q) => `${q.question} Assume "${q.choices[0]}".`), challenges: asked.value?.challenges ?? [], left: start.left.map((x) => x.text),
        found: found.map((f) => `${f.what} (${f.where}): ${f.effect}`), checks: start.checks, missing: start.missing, menu: m.manager,
      }) + B.workerMenus(m), Plan, { effort: config.council.effort[size] });
      if (size === "small") return { menus: m, lead: yield* draft([]), points: [] };
      const scouting = Effect.gen(function* () {
        const s = yield* read("scout", "manager", "Scout", B.scout(goal), Found, { effort: config.council.effort.quick, timeout: "15 minutes" });
        const no = s.value?.dealbreaker;
        const a = no ? yield* askUser("go anyway", `The Scout says this won't work or already exists: ${no} Build it anyway?`, ["Build it anyway", "Stop"]) : null;
        // Nothing new is downloaded unless the user says yes.
        const offers = a?.choice === "Stop" ? [] : (s.value?.tools ?? []).filter((t) => /^https:\/\//.test(t.url)).slice(0, 2);
        const said = yield* Effect.all(offers.map((t, i) => askUser(`tool ${i + 1}`, `${N.flat(t.name, 60)} would really help here. ${N.flat(t.why, 200)} Can we download and use it? ${N.flat(t.url, 200)}`, ["Yes, use it", "No, do without"])), { concurrency: "unbounded" });
        const tools = offers.filter((_, i) => said[i]?.choice === "Yes, use it").map((t) => `Use ${N.flat(t.name, 60)} (${N.flat(t.url, 200)}). They allowed the download. Install it in the project with: ${N.flat(t.install, 200)}`);
        return { ...s, tools, stop: a?.choice === "Stop" ? no : "" };
      });
      // With a debate, the Scout's finds reach the plan as stances. Without one, the Lead has to wait for them.
      if (!config.council.debate) {
        const scout = yield* scouting;
        return { menus: m, scout, lead: yield* draft(scout.value?.found ?? []), points: [] };
      }
      const [lead, scout] = yield* Effect.all([draft([]), scouting], { concurrency: 2 });
      if (!lead.value || scout.stop) return { menus: m, scout, lead, points: [] };
      const { plain, ...plan } = lead.value;
      const sides = yield* Effect.all([asked, scout].filter((x) => x.value && x.thread).map((x) =>
        read(`stance ${x.label}`, "manager", x.label, (x.label === "Questioner" ? B.probe : B.stance)(plan), Stances, { after: x, timeout: "10 minutes" })), { concurrency: 2 });
      const points = sides.flatMap((x) => (x.value?.stances ?? []).slice(0, 4).map((p) => ({ from: x.label, ...p, stance: x.label === "Questioner" && p.stance === "refine" ? "dispute" : p.stance }))); // his questions are for the Lead, never orders to builders
      const verb = { agree: "agrees with", dispute: "disagrees with", refine: "wants to improve" };
      yield* code("log debate", async () => points.forEach((p) => log({ type: "debate", to: "Lead", ...p, plain: `The ${p.from} ${p.from === "Questioner" && p.stance === "dispute" ? "questions" : verb[p.stance]} the plan on ${p.about}.` })));
      return { menus: m, scout, lead, points: points.filter((p) => p.stance !== "agree") };
    });
    const [replies, c] = yield* Effect.all([
      Effect.all(questions.map((q, i) => askUser(`question ${i + 1}`, q.question, [...q.choices.slice(0, 4), "You decide"])), { concurrency: "unbounded" }),
      council,
    ], { concurrency: 2 });
    yield* code("note answers", async () => questions.forEach((q, i) => replies[i] && jot({ kind: "decision", text: `${q.question} ${replies[i].choice}`, why: replies[i].reason, by: "the user", proven: true })));
    const told = (a) => `${a.choice}${a.reason ? ` (${a.reason})` : ""}`;
    return {
      ...c, size,
      answers: questions.map((q, i) => `${q.question} ${replies[i] ? told(replies[i]) : `Not answered; "${q.choices[0]}" was assumed.`}`),
      changed: [...(c.scout?.tools ?? []), ...questions.flatMap((q, i) => (replies[i] && (replies[i].choice !== q.choices[0] || replies[i].reason) ? [`${q.question} ${told(replies[i])}`] : []))],
    };
  });
  const [known, { menus, scout, lead, points, size, answers, changed }] = yield* Effect.all([
    code("checks before", async () => Object.fromEntries((await runChecks(main.dir)).results.filter((r) => !r.ok).map((r) => [r.name, r.failing ?? null]))), opening,
  ], { concurrency: 2 });
  if (scout?.stop) return yield* stop(`You stopped it: ${scout.stop}`);
  if (!lead.value?.lanes.length) return yield* stop(`No plan: ${lead.reason ?? "the Lead returned no work"}`);

  // The Lead speaks again only if somebody disagreed. Otherwise exact improvements simply join the contract.
  let plan = lead.value;
  if (changed.length || points.some((p) => p.stance === "dispute")) {
    const s = yield* read("settle", "council", "Lead", B.settle({ points, changed }), Settled, { after: lead });
    if (s.value?.lanes.length) {
      plan = { ...s.value, measure: s.value.measure ?? lead.value.measure };
      yield* code("log rulings", async () => s.value.rulings.forEach((r) => {
        const p = points[r.n - 1];
        if (p && r.stance === "dispute") jot({ kind: "decision", text: `Kept the plan on ${p.about}, although the ${p.from} said: ${p.text}`, why: r.text, by: "the Lead" });
        if (p) log({ type: "debate", from: "Lead", to: p.from, stance: r.stance, about: p.about, text: r.text, plain: `The Lead ${r.stance === "dispute" ? "kept the plan" : "changed the plan"} on ${p.about}.` });
      }));
    }
  }
  // Nobody reviewed an improvement, so it fills gaps but can't overrule the plan. What the user said can.
  const part = (title, xs) => (xs.length ? `\n\n${title}\n${xs.map((x) => `- ${N.flat(x, 600)}`).join("\n")}` : "");
  const fresh = plan === lead.value;
  const contract = plan.contract + part("The user decided (this wins over anything above):", fresh ? changed : [])
    + part("Details from the council (where one contradicts the contract above, the contract wins):", fresh ? points.filter((p) => p.stance === "refine").map((p) => `${p.about}: ${p.text}`) : []);
  const { acceptance } = plan;
  const lanes = plan.lanes.slice(0, 4).map((l, i) => ({ ...l, id: `${i + 1}-${slug(l.id)}` }));
  const effort = config.council.effort[size];
  const split = Object.fromEntries(lanes.map((l) => [l.id, l.tasks]));
  const logPlan = (name, plain) => code(`log plan ${name}`, async () => log({
    type: "plan", summary: plan.summary, plain, lanes: lanes.map((l) => ({
      id: l.id, title: l.title, goal: l.goal, tasks: split[l.id].length ? split[l.id].map((t) => ({ id: t.id, title: t.title, difficulty: t.difficulty, needs: t.needs })) : undefined,
    })),
  }));
  yield* logPlan("final", plan.summary);

  /** Passes messages to other parts' workers. Called inside steps only. */
  const post = (l, messages = []) => messages.forEach((m) => {
    const others = lanes.filter((x) => x.id !== l.id);
    const named = others.filter((x) => [x.id, slug(x.id).replace(/^\d-/, ""), slug(x.title)].includes(slug(m.to)));
    const to = named.length ? named : others;
    if (to.length) log({ type: "debate", from: `${l.title} manager`, to: to.map((x) => `${x.title} manager`).join(", "), stance: "refine", about: "how the parts fit together", text: m.text, lanes: to.map((x) => x.id), plain: `The ${l.title} team told the ${to.map((x) => x.title).join(" and ")} team about a change.` });
  });

  /** One writing job: agent works in its own copy, code checks it, one retry, then a stronger model. */
  const job = Effect.fn(function* (name, { lane = "council", brief, target, difficulty, wanted, label, files = [], checks = {}, tell }) {
    let problem = "", tried = [], fair = [];
    for (const [round, level] of [difficulty, "hard"].entries()) {
      // The second round goes to a stronger tier.
      const m = yield* pick(`${name} ${round}`, round ? "manager" : "worker", { difficulty: level, wanted: round ? undefined : wanted, exclude: tried, optional: round > 0 });
      if (!m) break;
      tried = [...tried, m.id];
      const why = round ? `The first try failed, so a stronger model took over. ${m.why}` : m.why;
      const event = { type: "job", job: name, lane, label, model: m.id, difficulty: level, why };
      // Messages are read here, inside a step, so a replay sees the same ones.
      const { t0, news, book, near } = yield* code(`clock ${name} ${round}`, async () => {
        log({ ...event, state: "working", text: "", plain: `Working on: ${label}.` });
        return { t0: Date.now(), news: R.board(id, lane), book: N.recall(root, { as: "build", text: label, files, blobs: await R.blobs(target.dir), size: 900 }), near: await R.similar(target.dir, `${label} ${brief.split("\n\n# ")[0]}`).catch(() => []) };
      });
      let turn = yield* agent.try(`${name} ${round}`, {
        project: root, model: m.model, title: label, returns: Work, timeout: "45 minutes",
        brief: brief + B.exists(near) + B.ROLE + start.kit + B.rules(start.rules) + B.notebook(book) + B.news(news) + (round && problem ? `\n\n# A first attempt failed. Avoid this:\n${problem}` : ""),
        workspace: { type: "worktree", baseRef: target.branch, startFromOrigin: false },
      });
      let failed = "";
      for (let n = 0; n < 2; n++) {
        const seen = yield* code(`check ${name} ${round}.${n}`, async () => {
          let r;
          if (turn.outcome !== "done") r = { ok: false, problem: turn.reason, dead: true };
          else if (turn.value.blocked) r = { ok: false, problem: `Blocked: ${turn.value.blocked}`, dead: true };
          else {
            r = await R.inspect(root, turn.value.worktree, target.branch, label, { known, expect: start.checks, mine: start.trees, first: failed, ...checks })
              .catch((e) => ({ ok: false, problem: e.message }));
            if (r.ok) {
              const merged = await R.mergeInto(target.dir, r.head, `Merge: ${label}`);
              if (!merged.ok) r = { ok: false, problem: merged.problem, dead: true };
            }
          }
          const over = r.ok || r.dead || n === 1;
          const seconds = Math.round((Date.now() - t0) / 1000);
          // Running out of quota says nothing about how good the model is.
          const limited = r.dead && turn.outcome !== "done" && isLimit(turn.reason);
          if (limited) pause(m.id);
          else if (over) recordJob({ model: m.id, role: "worker", difficulty: level, ok: r.ok, seconds });
          if (r.ok && turn.value.tell) tell?.(turn.value.tell);
          // Repeating a note you were shown is an echo, not a second witness.
          if (r.ok && turn.value.learned && !book.includes(N.flat(turn.value.learned, 400))) jot({ kind: "gotcha", text: turn.value.learned, files, by: `a builder (${m.id})` }, await R.blobs(target.dir));
          if (r.ok) for (const w of (turn.value.wrong ?? []).slice(0, 3)) if (book.includes(w.note)) N.dispute(root, w.note, w.proof, m.id);
          log({
            ...event, ...(r.failed && { check: r.failed }), state: r.ok ? "done" : over ? "failed" : "retrying", text: r.ok ? turn.value.summary : clip(r.problem, 1500), seconds, thread: turn.thread?.threadId,
            plain: r.ok ? turn.value.summary : over ? `${label}: this try did not work out.` : `${label}: the checks found a problem, so it is being fixed.`,
          });
          return { ok: r.ok, dead: !!r.dead, failed: r.failed ?? "", problem: r.problem ?? "", fair: over && !r.ok && !limited && turn.outcome === "done" && !turn.value.blocked };
        });
        problem = seen.problem;
        failed = seen.failed;
        if (seen.fair) fair = [...fair, m.id];
        if (seen.ok) return { ok: true, label, problem: "" };
        if (seen.dead || n === 1) break;
        turn = yield* agent.try(`${name} ${round} again`, { thread: turn.thread, brief: B.retry(problem), returns: Work, timeout: "30 minutes" });
      }
    }
    // A dead end only when nobody could do it: what one model fails, the next often solves.
    if (fair.length) yield* code(`dead end ${name}`, async () => jot({ kind: "deadend", text: `${label}: ${clip(problem, 250)}`, why: `tried by ${fair.join(" and ")}`, files, by: "the checks", proven: true }, await R.blobs(target.dir)));
    return { ok: false, label, problem };
  });

  /**
   * Runs a part's jobs, each as soon as the jobs it needs are merged, at most `config.workers` at once.
   * T3 replays this body from the top after every wait, so `done` and `free` are rebuilt from stored results each time.
   * That is safe: steps are stored by name, not by order. At worst one job more than the limit overlaps.
   */
  const team = Effect.fn(function* (l, target, tasks, kind = "") {
    const done = new Set();
    let free = config.workers, waiting = [];
    const next = () => {
      for (const w of [...waiting]) {
        if (!free || !w.needs.every((n) => done.has(n))) continue;
        free--; waiting = waiting.filter((x) => x !== w); w.go(Effect.void);
      }
    };
    const results = yield* Effect.all(order(tasks.slice(0, 8)).map((t) => Effect.gen(function* () {
      yield* Effect.callback((go) => { waiting.push({ needs: t.needs, go }); next(); });
      const r = yield* job(`${l.id} ${kind}${t.key}`, {
        lane: l.id, label: t.title, files: t.files, difficulty: t.difficulty, wanted: t.model, target, brief: B.worker({ task: t, contract }),
        tell: (text) => post(l, [{ to: "all", text }]),
      });
      done.add(t.key); free++; next();
      return { ...r, id: t.id };
    })), { concurrency: "unbounded" });
    return [...results, ...tasks.slice(8).map((t) => ({ id: t.id, ok: false, label: t.title, problem: "Not started: one part takes at most 8 jobs" }))];
  });

  const lane = Effect.fn(function* (l) {
    const target = yield* code(`branch ${l.id}`, () => R.branch(root, id, l.id, main.branch));
    const who = `${l.title} manager`, others = lanes.filter((x) => x.id !== l.id).map((x) => `${x.id} (${x.title}): ${x.goal}`);
    let tasks = l.tasks, boss = null;
    if (!tasks.length) {
      boss = yield* read(`manager ${l.id}`, "manager", who, B.manager({ goal, contract, lane: l, others, menus: B.workerMenus(menus) }), Split, { wanted: l.manager });
      tasks = boss.value?.tasks ?? [];
      if (!tasks.length) return { target, results: [{ ok: false, label: l.title, problem: boss.reason ?? "The manager returned no tasks" }] };
      split[l.id] = tasks;
      yield* code(`post ${l.id}`, async () => post(l, boss.value.posts));
      yield* logPlan(l.id, `The ${l.title} manager split the work into ${count(tasks.length, "job")}.`);
    }
    const results = yield* team(l, target, tasks);
    if (size === "small" || !config.laneReview || !results.some((r) => r.ok)) return { target, results };

    // The manager checks its part once and may order one round of fixes.
    const news = yield* code(`news ${l.id}`, async () => R.board(id, l.id));
    const after = boss?.thread ? boss : undefined;
    const c = yield* read(`lane check ${l.id}`, "manager", who, B.laneCheck({
      lane: l, contract, base: main.branch, branch: target.branch, news, others, fresh: !after, menus: B.workerMenus(menus),
      failed: results.filter((r) => !r.ok).map((r) => `${r.id} (${r.label}): ${clip(r.problem)}`),
    }), Checked, { after, wanted: l.manager });
    yield* code(`post check ${l.id}`, async () => post(l, c.value?.posts));
    const fixes = (c.value?.fixes ?? []).slice(0, 3);
    const fixed = fixes.length ? yield* team(l, target, fixes, "fix ") : [];
    return { target, results: [...results.filter((r) => !fixed.some((f) => f.id === r.id)), ...fixed] };
  });

  // 3. Building and test-writing happen at the same time. The test writer comes from another model family and never sees the code.
  yield* title(`Building: ${clip(plan.summary, 100)}`);
  yield* phase("build", `Building ${count(lanes.length, "part")}${config.harshTests ? ", while someone else writes hidden tests" : ""}.`);
  const breaking = Effect.gen(function* () {
    const m = yield* pick("breaker", "manager", { need: "tests", who: "Harsh test writer", avoid: [lead.m.family] });
    let r = yield* agent.try("breaker", {
      project: root, model: m.model, title: "Harsh test writer", returns: Evil, timeout: "45 minutes",
      brief: B.breaker({ goal, contract, acceptance, checks: start.checks }) + B.ROLE + start.kit + B.rules(start.rules) + B.notebook(start.book.judge),
      workspace: { type: "worktree", baseRef: main.branch, startFromOrigin: false },
    });
    // The feature doesn't exist yet, so tests that pass now prove nothing. One chance to fix them.
    const collect = (n) => code(`collect harsh tests ${n}`, async () => {
      let got = { ok: false, problem: r.reason ?? r.value?.blocked ?? "" };
      if (r.outcome === "done" && !r.value.blocked) {
        const c = await R.collect(root, r.value.worktree, main.branch, "Add harsh tests", start.trees).catch((e) => ({ changed: [], problem: e.message }));
        got = c.changed.some((f) => f.startsWith(R.EVIL + "/")) ? { ok: true, head: c.head, command: r.value.command } : { ok: false, problem: c.problem ?? "It wrote no tests" };
        if (got.ok) {
          const before = await runChecks(c.dir, { only: true, extra: [{ name: "harsh tests", cmd: r.value.command }] });
          got.weak = before.results.some((x) => x.name === "harsh tests" && x.ok);
          if (got.weak) got.problem = `\`${r.value.command}\` passes although the feature doesn't exist. It may be running no tests at all.`;
        }
      }
      log({
        type: "said", who: "Harsh test writer", role: "council", model: m.id, ok: got.ok, text: got.ok && !got.weak ? r.value.summary : got.problem, thread: r.thread?.threadId,
        plain: got.ok && !got.weak ? "The hidden tests are ready. They fail for now, as they should." : "The hidden tests are not usable yet.",
      });
      return got;
    });
    const first = yield* collect(1);
    if ((first.ok && !first.weak) || !r.thread) return first;
    r = yield* agent.try("breaker again", { thread: r.thread, brief: B.breakerRetry(first.problem), returns: Evil, timeout: "30 minutes" });
    return yield* collect(2);
  });
  const [evil, built] = yield* Effect.all([config.harshTests ? breaking : Effect.succeed({ ok: false, off: true }), Effect.all(lanes.map(lane), { concurrency: "unbounded" })], { concurrency: 2 });

  // 4. Put the parts together.
  yield* phase("join", "Putting the parts together.");
  const notes = [], unfinished = built.flatMap((b) => b.results).filter((r) => !r.ok).map((r) => `${r.label}: ${clip(r.problem)}`);
  unfinished.push(...plan.lanes.slice(4).map((l) => `${l.title}: not started, one run takes at most 4 parts`));
  if (plan === lead.value && points.some((p) => p.stance === "dispute")) notes.push(`The Lead never settled these objections: ${points.filter((p) => p.stance === "dispute").map((p) => p.text).join("; ")}`);
  if (start.dirty) notes.push(`${start.dirty} unsaved change(s) in your folder were not included.`);
  const unproven = [];
  if (Object.keys(known).length) notes.push(`Already failing before this run: ${Object.keys(known).join(", ")}.`);
  const blind = ["lint", "types", "build"].filter((k) => k in known && !known[k]);
  if (blind.length) unproven.push(`${blind.join(" and ")} already failed before this run, in a way that can't be compared, so new problems there could be missed.`);
  if ("test" in known && !known.test) unproven.push("The project's own tests were already failing, so they can't show whether this work broke something.");
  if (evil.off) notes.push("Hidden tests are turned off in your settings.");
  else if (!evil.ok) unproven.push(`The hidden tests could not be written: ${evil.problem}`);
  if (evil.weak) unproven.push("The hidden tests already passed before the work was done, so they prove little.");
  for (const [i, b] of built.entries()) {
    const m = yield* code(`join ${lanes[i].id}`, () => R.mergeInto(main.dir, b.target.branch, `Merge: ${lanes[i].title}`));
    if (!m.ok) {
      const f = yield* job(`untangle ${lanes[i].id}`, {
        label: `Join ${lanes[i].title}`, difficulty: "hard", target: main,
        brief: B.fixer({ contract, what: `Run \`git merge --no-commit ${b.target.branch}\` in your copy. ${m.problem}. Resolve it so both sides' work is kept.` }),
      });
      if (!f.ok) unfinished.push(`${lanes[i].title} could not be joined: ${clip(f.problem)}`);
    }
  }

  // 5. The full gate: the project's checks plus the harsh tests. A judge decides whether the code or a test is wrong.
  const dropped = [];
  const extra = evil.ok ? [{ name: "harsh tests", cmd: evil.command }] : [];
  const gate = (name) => code(`gate ${name}`, async () => {
    const left = evil.ok ? await R.plantEvil(main.dir, evil.head, dropped.map((d) => d.file)) : 0;
    const g = await runChecks(main.dir, { known, expect: start.checks, extra: left ? extra : [], real: true });
    log({ type: "gate", name, ok: g.ok, results: g.results.map((r) => ({ name: r.name, ok: r.ok, ...(r.failing && { failing: r.failing.slice(0, 10) }) })), ...(g.ok ? {} : { problem: clip(failures(g), 2000) }), plain: g.ok ? "All automatic checks passed." : `Not passing yet: ${g.results.filter((r) => !r.ok && !r.known).map((r) => r.name).join(", ")}.` });
    return { ok: g.ok, problem: failures(g), left, covered: left ? R.promises(main.dir) : [], tested: g.results.some((r) => r.ok && (r.name === "test" || r.name === "harsh tests")), results: g.results.map((r) => `${r.name}: ${r.ok ? "passed" : r.known ? "was already failing" : "failed"}`) };
  });
  const repair = Effect.fn(function* (name, g) {
    for (let n = 1; !g.ok && n <= 2; n++) {
      const j = yield* read(`judge ${name}${n}`, "council", "Judge", B.judge({ contract, acceptance, log: g.problem }), Ruling, { book: "judge", avoid: [lead.m.family], effort });
      if (!j.value) break;
      const wrong = j.value.wrongTests.filter((w) => w.file.startsWith(R.EVIL + "/"));
      dropped.push(...wrong);
      yield* code(`note judge ${name}${n}`, async () => wrong.forEach((w) => jot({ kind: "decision", text: `Dropped the hidden test ${w.file}`, why: w.reason, by: "the Judge" })));
      if (j.value.fix) yield* job(`repair ${name}${n}`, { label: "Fix failing checks", difficulty: "hard", target: main, brief: B.fixer({ contract, what: j.value.fix }), checks: { known: { ...known, test: null } } });
      g = yield* gate(`${name}${n}`);
    }
    return g;
  });
  yield* title(`Testing: ${clip(plan.summary, 100)}`);
  yield* phase("test", "Running every check on the finished work.");
  let g = yield* repair("build", yield* gate("build"));

  // 5b. A goal with a number: the ruler is built and tested, so now several agents try to beat the score. Code decides who won.
  const ruler = config.improve ? plan.measure : null;
  let scored = null;
  if (ruler && !g.ok) unproven.push("Nobody tried to improve the score, because the checks don't pass yet.");
  else if (ruler) {
    const show = (s) => (s.valid ? String(Number(s.score.toPrecision(6))) : "no valid answer");
    const before = yield* code("score base", async () => {
      const s = await score(main.dir, ruler);
      log({ type: "phase", phase: "test", plain: `The score to beat: ${show(s)}.` });
      return s;
    });
    let best = before, dry = 0, table = [];
    const [rounds, wide] = { small: [2, 2], normal: [3, 3], large: [5, 3] }[size];
    for (let n = 1; n <= rounds && dry < 2 && !reached(ruler, best); n++) {
      // A different model for each angle where there is one: the same model mostly has the same ideas.
      const crew = [];
      for (let i = 0; i < wide; i++) {
        const other = yield* pick(`try ${n}.${i + 1}`, "manager", { difficulty: "hard", exclude: crew.map((m) => m.id), optional: true });
        crew.push(other ?? crew[i % Math.max(1, crew.length)] ?? (yield* pick(`try ${n}.${i + 1} any`, "manager", { difficulty: "hard" })));
      }
      const tries = yield* Effect.all(B.ANGLES.slice(0, wide).map((angle, i) => Effect.gen(function* () {
        const name = `try ${n}.${i + 1}`, who = crew[i];
        yield* code(`start ${name}`, async () => log({ type: "job", job: name, lane: "council", label: `Attempt ${n}.${i + 1}`, model: who.id, difficulty: "hard", state: "working", text: angle, why: who.why, plain: `Trying to beat ${show(best)}.` }));
        const turn = yield* agent.try(name, {
          project: root, model: who.model, title: `Attempt ${n}.${i + 1}`, returns: Work, timeout: "45 minutes",
          brief: B.attempt({ goal, contract, ruler, best: show(best), table, angle }) + B.ROLE + start.kit + B.rules(start.rules),
          workspace: { type: "worktree", baseRef: main.branch, startFromOrigin: false },
        });
        return { name, id: who.id, angle, turn };
      })), { concurrency: "unbounded" });
      const round = yield* code(`score ${n}`, async () => {
        const rows = [];
        for (const t of tries) { // one at a time, so that timings stay fair
          const v = t.turn.value;
          let r, s = null;
          if (t.turn.outcome !== "done" || v.blocked) r = { ok: false, problem: t.turn.reason ?? v?.blocked };
          else r = await R.inspect(root, v.worktree, main.branch, t.name, { known, expect: start.checks, mine: start.trees, extra: g.left ? extra : [] }).catch((e) => ({ ok: false, problem: e.message }));
          const touched = (r.changed ?? []).filter((f) => ruler.files.includes(f) || f.startsWith(R.EVIL + "/"));
          if (touched.length) r = { ...r, ok: false, problem: `It changed the ruler itself: ${touched.join(", ")}` };
          if (r.ok) s = await score(r.dir, ruler);
          rows.push({ ...t, turn: undefined, head: r.head, score: s, idea: v?.summary ?? "", text: s ? (s.valid ? `Scored ${show(s)}` : `Not valid: ${s.note}`) : `Not counted: ${clip(r.problem, 200)}`, thread: t.turn.thread?.threadId });
        }
        const win = rows.filter((x) => x.score && beats(ruler, best, x.score)).reduce((a, b) => (!a || beats(ruler, a.score, b.score) ? b : a), null);
        const merged = win && await R.mergeInto(main.dir, win.head, `Better score: ${show(win.score)}`);
        // Measured again on the joined work, so a lucky reading can't stand.
        const now = merged?.ok ? await score(main.dir, ruler) : best;
        for (const x of rows) {
          const won = merged?.ok && x === win;
          log({ type: "job", job: x.name, lane: "council", label: `Attempt ${x.name.slice(4)}`, model: x.id, difficulty: "hard", state: won ? "done" : "failed", text: `${x.text}. ${x.idea}`, thread: x.thread, plain: won ? `New best: ${show(now)}.` : x.text });
          if (!won && x.score?.valid && x.idea) jot({ kind: "deadend", text: `${x.idea} (scored ${show(x.score)}, the best was ${show(best)})`, files: [], by: "the ruler", proven: true });
        }
        return { best: now, won: !!merged?.ok, rows: rows.map((x) => `${x.text}. Idea: ${x.idea || x.angle}`) };
      });
      table = [...table, ...round.rows];
      best = round.best;
      dry = round.won ? 0 : dry + 1;
    }
    if (table.length) {
      g = yield* repair("score", yield* gate("score"));
      best = yield* code("score final", () => score(main.dir, ruler)); // a repair may have cost some of it
    }
    scored = { before: before.valid ? before.score : null, after: best.valid ? best.score : null, tries: table.length };
    notes.push(`Score: ${show(before)} at first, ${show(best)} after ${count(table.length, "attempt")}.`);
    if (!best.valid) unproven.push("No attempt gave an answer the ruler accepts.");
    else if (Number.isFinite(ruler.target) && !reached(ruler, best)) unproven.push(`The target ${ruler.target} was not reached in ${count(table.length, "attempt")}. That doesn't show it is impossible.`);
    else if (!Number.isFinite(ruler.target)) unproven.push(`${show(best)} is the best of ${count(table.length, "attempt")}, not proven to be the best possible.`);
  }

  // 6. Reviewers from different families; one is enough for a small job. Findings must point at real lines,
  // and what only one of them saw is confirmed or refuted by the other before a fixer is paid.
  let open = [], found = [];
  if (!config.review) notes.push("Review is turned off in your settings, so no AI reviewed this work.");
  else {
    yield* phase("review", "Someone who didn't build it is looking for mistakes.");
    // What plain code noticed and only a reader can judge: edited tests, promises no test covers, lines no test notices.
    const watch = yield* code("watch list", async () => {
      const edited = await R.changedChecks(main.dir, start.base).catch(() => []);
      const weak = g.ok && g.tested ? await survivors(main.dir, start.base, g.left ? extra : []).catch(() => []) : [];
      return [
        ...await R.hints(main.dir, start.base).catch(() => []),
        ...start.left.map((x) => `An earlier run left this open [${x.id}]. If it is settled now, return it in closed with your proof: ${x.text}`),
        ...edited.map((x) => `An earlier check was changed; make sure it still checks as much: ${x}`),
        ...(g.covered.length ? acceptance.filter((_, i) => !g.covered.includes(i + 1)).map((a) => `No hidden test covers this promise, so check it yourself: ${a}`) : []),
        ...weak.map((w) => `No test notices when this line is changed: ${w}`),
      ];
    });
    if (watch.length) notes.push(`Pointed out to the reviewers: ${watch.map((w) => clip(w, 160)).join("; ")}`);
    const alone = size === "small";
    const ctx = { goal, answers, contract, acceptance, watch, base: start.base, alone, board: yield* code("news review", async () => R.board(id)) };
    const r1 = yield* pick("reviewer family", "council", { avoid: alone ? [lead.m.family] : [], effort });
    const panel = yield* Effect.all([
      read("reviewer", "council", "Reviewer", B.reviewer(ctx), Review, { book: "judge", wanted: r1.id, avoid: alone ? [lead.m.family] : [], effort }),
      ...(alone ? [] : [read("referee", "council", "Referee", B.referee(ctx), Review, { book: "judge", avoid: [r1.family], effort })]),
    ], { concurrency: 2 });
    for (const r of panel) if (!r.value) unproven.push(`The ${r.label} did not finish: ${clip(r.reason, 120)}`);
    const same = (a, b) => !a.missing && !b.missing && a.file === b.file && Math.abs(a.line - b.line) <= 3;
    const all = yield* code("sift findings", async () => panel.flatMap((r, by) => (r.value?.verdict === "FIX" ? R.realFindings(main.dir, r.value.findings).map((f) => ({ ...f, by })) : [])));
    for (const [by, r] of panel.entries()) if (r.value?.verdict === "FIX" && !all.some((f) => f.by === by)) unproven.push(`The ${r.label} was not satisfied but pointed at nothing that exists: ${clip(r.value.findings.map((f) => f.problem).join("; ") || "no reason given")}`);
    const crossed = yield* Effect.all(panel.map((r, i) => Effect.gen(function* () {
      const theirs = all.filter((f) => f.by !== i && !all.some((o) => o.by === i && same(o, f)));
      if (!theirs.length || !r.value || !r.thread) return [];
      const c = yield* read(`cross ${r.label}`, "council", r.label, B.crossCheck(theirs), Verdicts, { after: r, timeout: "15 minutes" });
      const ruled = (c.value?.verdicts ?? []).filter((v) => theirs[v.n - 1]).map((v) => ({ ...v, f: theirs[v.n - 1] }));
      yield* code(`log verdicts ${r.label}`, async () => ruled.forEach((v) => recordJob({ model: panel[v.f.by].m.id, role: "reviewer", difficulty: "review", ok: v.real, seconds: 0 }) ?? log({
        type: "debate", from: r.label, to: panel[v.f.by].label, stance: v.real ? "agree" : "dispute", about: `${v.f.file}:${v.f.line} ${v.f.problem}`, text: v.reason,
        plain: v.real ? `The ${r.label} confirmed a problem.` : `The ${r.label} says one reported problem is a false alarm.`,
      })));
      return ruled.filter((v) => !v.real);
    })), { concurrency: 2 });
    const refuted = crossed.flat();
    const closed = panel.flatMap((r) => (r.value?.closed ?? []).filter((c) => c.proof && start.left.some((x) => x.id === c.note)));
    if (closed.length) yield* code("close old items", async () => closed.forEach((c) => N.forget(root, c.note, c.proof)));
    if (refuted.length) yield* code("note false alarms", async () => { const blobs = await R.blobs(main.dir); refuted.forEach((v) => jot({ kind: "decision", text: `Not a bug: ${v.f.problem}`, why: v.reason, files: [v.f.file], by: "a reviewer" }, blobs)); });
    if (refuted.length) notes.push(`Dropped as false alarms after a second look: ${refuted.map((v) => `${v.f.file}:${v.f.line} ${v.f.problem} (${v.reason})`).join("; ")}`);
    found = all.filter((f, i) => !refuted.some((v) => v.f === f) && !all.slice(0, i).some((o) => o.by !== f.by && same(o, f)));
    // Whoever found a problem decides whether it is gone, not whoever fixed it.
    for (let n = 1, after = panel; found.length && n <= 2; n++) {
      const tag = n > 1 ? ` ${n}` : "";
      const what = found.map((f, i) => `${i + 1}. ${f.file}:${f.line} ${f.problem}\n   Proof: ${f.proof}`).join("\n");
      const f = yield* job(`fix review${tag}`, { label: "Fix review findings", files: found.map((x) => x.file), difficulty: "hard", target: main, brief: B.fixer({ contract, what }) });
      if (!f.ok) { open = found.map((x) => `${x.file}:${x.line} ${x.problem}`); break; }
      g = yield* repair(`final${tag}`, yield* gate(`final${tag}`));
      const looks = yield* Effect.all(after.map((r, by) => Effect.gen(function* () {
        const mine = found.filter((x) => x.by === by);
        if (!mine.length) return { r, still: [] };
        const c = yield* read(`confirm ${r.label}${tag}`, "council", r.label, B.confirm({ findings: mine, branch: main.branch }), Verdicts, { after: r, timeout: "15 minutes" });
        if (!c.value) unproven.push(`The ${r.label} did not confirm that the problems are fixed.`);
        return { r: c.thread ? c : r, still: (c.value?.verdicts ?? []).filter((v) => v.real && mine[v.n - 1]).map((v) => ({ ...mine[v.n - 1], proof: v.reason })) };
      })), { concurrency: 2 });
      after = looks.map((l) => l.r);
      found = looks.flatMap((l) => l.still);
      open = found.map((x) => `${x.file}:${x.line} ${x.problem}`);
    }
  }

  if (!g.tested) unproven.push("No test ran on this work.");
  else if (evil.ok && !g.left) unproven.push("Every hidden test was dropped, so only the project's own tests checked it.");

  return yield* code("finish", async () => {
    if (await R.state(root).then((s) => s !== start.state, () => false)) notes.push("Your own folder changed during this run. If that wasn't you, look at it with git status.");
    if (await R.addCi(main.dir)) notes.push("Added a CI file that runs the same checks on GitHub.");
    const out = {
      branch: main.branch, ok: g.ok && !unfinished.length && !open.length, summary: plan.summary, size: await R.stat(main.dir, start.base),
      checks: g.results, unfinished, openFindings: open, notes, unproven,
      droppedTests: dropped.map((d) => `${d.file}: ${d.reason}`), ...(scored && { score: scored }),
    };
    log({ type: "phase", phase: "done", plain: "Finished." });
    const left = [...unfinished, ...open, ...(g.ok ? [] : [`Not passing: ${g.results.filter((r) => r.endsWith(": failed")).join(", ")}`])];
    jot({ kind: "result", text: `${out.ok ? (unproven.length ? "Built, not fully checked" : "Built and checked") : "Not finished"}: ${plan.summary}`, why: clip([...left, ...unproven].join("; ")), by: "the checks", proven: true });
    for (const text of left.slice(0, 8)) jot({ kind: "open", text, why: `on the branch ${main.branch}, ${new Date().toISOString().slice(0, 10)}`, by: "the checks", proven: true });
    log({ type: "end", ...out, plain: out.ok ? `${unproven.length ? "Done, but it could not be fully checked." : "Done, and it passed every check."} ${plan.summary}` : "Finished, but not everything works. See what is left below." });
    await R.close(root, id);
    return out;
  });
});

/** A run that is stopped or cancelled says so in its log and leaves no copies behind. */
const onEnd = (payload, end) => io(async () => {
  if (end.outcome === "completed") return;
  const id = runName(end.id), summary = end.reason ?? end.outcome;
  R.note(id, { type: "end", branch: "", ok: false, summary, size: "", checks: [], unfinished: [], droppedTests: [], openFindings: [], notes: [], unproven: [], plain: `Stopped before it was finished. ${summary}` });
  await R.close(payload.project, id);
  const root = await R.rootOf(payload.project).catch(() => null);
  if (root) N.write(root, { kind: "result", text: `Stopped before it was finished: ${payload.goal}`, why: summary, by: "the checks", run: id, proven: true });
});

export default workflow("mnm-swarm", { version: 5, payload: S.Struct({ project: Text, goal: Text, options: S.optional(S.Any) }), returns: Result, concurrency: 2, onEnd }, swarm);
