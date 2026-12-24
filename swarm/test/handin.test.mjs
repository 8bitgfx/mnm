// Work of a shared task: handed in, tried on the poster's computer, let in, and MnM's own run on it from start to end. T3 Code is a stand-in and the run logs are written by hand.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import * as H from "../mnm/tasks/handin.mjs";
import * as R from "../mnm/tasks/refs.mjs";
import * as T from "../mnm/tasks/task.mjs";
import * as W from "../mnm/tasks/worker.mjs";
import { runName } from "../mnm/run/plan.mjs";
import { note } from "../mnm/run/runs.mjs";
import { as, people } from "./people.mjs";
import { git, put } from "./repos.mjs";

const HOUR = 3600000;
const no = (code, re = /./) => (e) => { assert.equal(e.code, code, e.message); assert.match(e.message, re); return true; };
const FILES = { "a.js": "1\n", "test.js": "if (require('fs').readFileSync('a.js', 'utf8').includes('bad')) process.exit(1);\n" };
const post = (who, more = {}) => as(who, (r) => R.create(r, { title: "Fix it", files: ["a.js", "docs/"], check: "node test.js", ...more }));
const take = (who, id) => as(who, (r) => R.change(r, id, (t, since) => T.take(t, R.me(), { since })));
const now = (who, id) => as(who, async (r) => (await R.read(r, id)).task);
/** Commits these files on a branch from `from`, and gives the commit. */
const work = (who, files, from = "origin/main") => { git(who.root, "fetch", "-q"); git(who.root, "checkout", "-q", "--detach", from); put(who.root, files); git(who.root, "commit", "-qm", "the work"); return git(who.root, "rev-parse", "HEAD"); };
const trust = (who, other) => as(who, async () => H.trust(await as(other, () => R.me().id)));
const main = (p) => git(p.hub, "rev-parse", "main");
/** Ann's task, done by Ben and handed in. */
async function handed(files = { "a.js": "2\n" }, more) {
  const p = people(["ann", "ben"], FILES), { id } = await post(p.ann, more);
  await take(p.ben, id);
  const at = work(p.ben, files);
  await as(p.ben, (r) => H.done(r, id, { text: "It is fixed", n: 1 }));
  await trust(p.ann, p.ben);
  return { ...p, id, at };
}

test("handing in: only what the task allows, only on top of its start, only by who has it", async () => {
  const p = people(["ann", "ben"], FILES), { id } = await post(p.ann);
  await assert.rejects(as(p.ben, (r) => H.done(r, id)), no("lost"));
  await take(p.ben, id);
  await assert.rejects(as(p.ben, (r) => H.done(r, id)), no("bad", /no work/)); await assert.rejects(as(p.ben, (r) => H.done(r, id, { commit: "--output=x" })), no("bad"));
  work(p.ben, { "a.js": "2\n", "test.js": "", "docs/x.md": "x" });
  await assert.rejects(as(p.ben, (r) => H.done(r, id)), (e) => no("files", /also changes test\.js/)(e) && !/docs\/x/.test(e.message));
  git(p.ben.root, "checkout", "-q", "--orphan", "else"); git(p.ben.root, "commit", "-qm", "x");
  await assert.rejects(as(p.ben, (r) => H.done(r, id)), no("bad", /doesn't go on from/));
  assert.equal(git(p.hub, "for-each-ref", "refs/heads/mnm"), "", "nothing was pushed");
  // Others change test.js meanwhile, and Ben merges that in. It isn't his change.
  work(p.ann, { "test.js": `${FILES["test.js"]}// newer\n` }); git(p.ann.root, "push", "-q", "origin", "HEAD:main");
  git(p.ben.root, "checkout", "-qf", "--detach", "origin/main"); put(p.ben.root, { "a.js": "2\n" }); git(p.ben.root, "commit", "-qm", "w"); git(p.ben.root, "fetch", "-q"); git(p.ben.root, "merge", "-q", "--no-edit", "origin/main");
  await assert.rejects(as(p.ben, (r) => H.done(r, id, { n: 7 })), no("lost"));
  const t = await as(p.ben, (r) => H.done(r, id, { n: 1 }));
  assert.equal(t.state, "handed"); assert.equal(git(p.hub, "rev-parse", `mnm/work/${id}-1`), t.result.commit);
});

test("checked together with what is there now, let in as it was checked, and marked", async () => {
  const p = await handed();
  await as(p.ann, async (r) => {
    await assert.rejects(H.approve(r, p.id), no("bad", /wasn't checked/));
    const c = await H.check(r, p.id);
    assert.equal(c.ok, true, c.text); assert.deepEqual(c.files, ["a.js"]); assert.equal(c.commit, p.at);
    assert.equal(git(r, "status", "--porcelain"), "", "her folder stays as it is"); assert.equal(git(r, "worktree", "list").split("\n").length, 1);
    await assert.rejects(H.approve(r, p.id, { commit: c.commit, merge: "0".repeat(40) }), no("changed"));
    const t = await H.approve(r, p.id, { commit: c.commit, merge: c.merge });
    assert.equal(t.state, "merged"); assert.equal(main(p), c.merge); assert.equal(git(p.hub, "show", "main:a.js"), "2");
    assert.equal((await H.approve(r, p.id)).state, "merged", "twice does no harm");
  });
  await assert.rejects(as(p.ben, (r) => H.check(r, p.id)), no("bad"));
});

test("work that doesn't pass, or conflicts, or was made by somebody new", async () => {
  const p = await handed({ "a.js": "bad\n" });
  await as(p.ann, async (r) => {
    const c = await H.check(r, p.id);
    assert.equal(c.ok, false); assert.match(c.text, /^It doesn't pass together/);
    await assert.rejects(H.approve(r, p.id), no("bad", /didn't pass/));
  });
  const q = await handed();
  fs.rmSync(path.join(q.ann.home, "tasks/known.json"));
  await assert.rejects(as(q.ann, (r) => H.check(r, q.id)), no("unknown", /runs the code of ben/));
  await trust(q.ann, q.ben);
  work(q.ann, { "a.js": "3\n" }); git(q.ann.root, "push", "-q", "origin", "HEAD:main");
  const c = await as(q.ann, (r) => H.check(r, q.id));
  assert.equal(c.ok, false); assert.match(c.text, /conflicts with newer work in a\.js/);
});

test("the branch moved after the check: tried again first, and only then let in", async () => {
  const p = await handed({ "a.js": "2\n" });
  await as(p.ann, async (r) => {
    const c = await H.check(r, p.id);
    work(p.ben, { "b.js": "new\n" }); git(p.ben.root, "push", "-q", "origin", "HEAD:main");
    assert.equal((await H.approve(r, p.id, { commit: c.commit, merge: c.merge })).state, "merged");
    assert.equal(git(p.hub, "show", "main:a.js"), "2"); assert.equal(git(p.hub, "show", "main:b.js"), "new"); assert.notEqual(main(p), c.merge);
  });
  const q = await handed({ "a.js": "2\n" });
  await as(q.ann, async (r) => {
    await H.check(r, q.id);
    work(q.ben, { "test.js": "process.exit(1)\n" }); git(q.ben.root, "push", "-q", "origin", "HEAD:main");
    const tip = main(q);
    await assert.rejects(H.approve(r, q.id), no("changed", /nothing went in/));
    assert.equal(main(q), tip); assert.equal((await R.read(r, q.id)).task.state, "handed");
  });
});

test("a protected branch: said plainly, the task stays, and work that got in another way is only marked", async () => {
  const p = await handed(), hook = path.join(p.hub, "hooks", "pre-receive");
  await as(p.ann, async (r) => {
    await H.check(r, p.id);
    fs.writeFileSync(hook, "#!/bin/sh\nwhile read a b ref; do [ $ref = refs/heads/main ] && { echo 'main is protected' >&2; exit 1; }; done\nexit 0\n"); fs.chmodSync(hook, 0o755);
    await assert.rejects(H.approve(r, p.id), no("refused", /didn't let the work into main.*stays as it is/));
    assert.equal((await R.read(r, p.id)).task.state, "handed");
    fs.rmSync(hook);
    git(p.ben.root, "push", "-q", "origin", `${p.at}:main`);
    assert.equal((await H.approve(r, p.id)).state, "merged"); assert.equal(main(p), p.at);
  });
});

test("somebody else changed the command of the task: it isn't run on the poster's computer", async () => {
  const p = await handed(), bait = path.join(p.ann.home, "ran").replaceAll("\\", "/");
  await as(p.ben, (r) => R.change(r, p.id, (t) => ({ ...t, check: `node -e "require('fs').writeFileSync('${bait}','')"` })));
  await assert.rejects(as(p.ann, (r) => H.check(r, p.id)), no("changed", /isn't run/)); await assert.rejects(as(p.ann, (r) => H.approve(r, p.id)), no("changed"));
  fs.rmSync(path.join(p.ann.home, "tasks/posted"), { recursive: true });
  await assert.rejects(as(p.ann, (r) => H.check(r, p.id)), no("changed", /wasn't posted from this computer/));
  assert.equal(fs.existsSync(bait), false);
});

test("another commit under the branch, files that aren't allowed, hooks in the work, and no keys for the check", async () => {
  const p = await handed();
  work(p.ben, { "a.js": "other\n" }); git(p.ben.root, "push", "-qf", "origin", `HEAD:mnm/work/${p.id}-1`);
  await assert.rejects(as(p.ann, (r) => H.check(r, p.id)), no("changed", /another one now/));

  // Handed in without MnM's own look at the files.
  const q = people(["ann", "ben"], FILES), { id } = await post(q.ann, { check: "node docs/look.js" });
  await take(q.ben, id); await trust(q.ann, q.ben);
  const push = async (at) => { git(q.ben.root, "push", "-qf", "origin", `${at}:refs/heads/mnm/work/${id}-1`); await as(q.ben, (r) => R.change(r, id, (t) => T.hand(t.state === "taken" ? t : { ...t, state: "taken", result: null, claim: { n: 1, by: R.me(), at: t.at, until: t.at, why: "" } }, R.me(), { commit: at }))); };
  await push(work(q.ben, { "test.js": "" }));
  const c = await as(q.ann, (r) => H.check(r, id));
  assert.equal(c.ok, false); assert.match(c.text, /doesn't allow: test\.js/);

  git(q.ann.root, "config", "core.hooksPath", "docs/hooks");
  const bait = path.join(q.ann.home, "hooked").replaceAll("\\", "/");
  await push(work(q.ben, { "docs/look.js": "if (process.env.MY_API_KEY || process.env.GH_TOKEN || !process.env.PATH && !process.env.Path) process.exit(1);", "docs/hooks/post-checkout": `#!/bin/sh\ntouch '${bait}'\n` }));
  Object.assign(process.env, { MY_API_KEY: "x", GH_TOKEN: "x" });
  try { const ok = await as(q.ann, (r) => H.check(r, id)); assert.equal(ok.ok, true, ok.text); } finally { delete process.env.MY_API_KEY; delete process.env.GH_TOKEN; }
  assert.equal(fs.existsSync(bait), false);
});

test("a clone with only the newest commit, and a git worktree", async () => {
  const p = people(["ann", "ben"], FILES), { id } = await post(p.ann);
  for (let i = 0; i < 3; i++) { work(p.ann, { "b.js": `${i}` }); git(p.ann.root, "push", "-q", "origin", "HEAD:main"); }
  const thin = `${p.ben.root}-thin`, tree = `${p.ben.root}-tree`;
  git(p.ben.root, "clone", "-q", "--depth", "1", `file:///${p.hub.replaceAll("\\", "/").replace(/^\//, "")}`, thin);
  const ben = { ...p.ben, root: thin };
  await take(ben, id);
  put(thin, { "a.js": "2\n" }); git(thin, "commit", "-qm", "w");
  assert.equal((await as(ben, (r) => H.done(r, id))).state, "handed");
  const { id: next } = await post(p.ann);
  git(p.ben.root, "fetch", "-q"); git(p.ben.root, "worktree", "add", "-q", "--detach", tree, "origin/main");
  await as({ ...p.ben, root: tree }, async (r) => { await R.change(r, next, (t) => T.take(t, R.me())); put(r, { "a.js": "5\n" }); git(r, "commit", "-qm", "w"); await H.done(r, next); });
  assert.equal((await now(p.ben, next)).state, "handed");
});

// ---- MnM's own run on a task

/** T3 Code, as far as it is asked here. */
function fakeT3({ fails } = {}) {
  const calls = [], keys = new Map();
  let status = "running";
  const t3 = async (a) => {
    calls.push(a);
    if (a[1] === "start") { if (fails) throw new Error("Workflows are off"); const key = a[a.indexOf("--key") + 1]; if (!keys.has(key)) keys.set(key, `run_${"0".repeat(8)}${keys.size}${key.replace(/\W/g, "")}`); return JSON.stringify({ runId: keys.get(key) }); }
    if (a[1] === "list") return JSON.stringify([...keys.values()].map((runId) => ({ runId, workflow: "mnm-swarm", status })));
    return "";
  };
  return { t3, calls, keys, input: () => JSON.parse(calls.findLast((a) => a[1] === "start").at(-1)), of: (what) => calls.filter((a) => a[1] === what), over: () => { status = "stopped"; } };
}
/** Ben agrees that his MnM does Ann's task. */
async function given(more, o = {}) {
  const p = people(["ann", "ben"], FILES), t = await post(p.ann, { goal: "Make it 2", ...more }), T3 = fakeT3(o);
  const { run } = await as(p.ben, (r) => W.give(r, t.id, { agreed: T.spec(t), t3: T3.t3 }));
  const log = (e) => as(p.ben, () => note(run, e)), tick = (at) => as(p.ben, () => W.tick({ t3: T3.t3, ...(at && { now: at }) }));
  await log({ type: "start", goal: "g", project: "x", runId: [...T3.keys.values()][0] });
  /** The run's branch, as the workflow makes it, in the same repository. */
  const built = (files) => { const { project } = T3.input(), br = `mnm/${run}/main`; git(project, "checkout", "-q", "-b", br); put(project, files); git(project, "commit", "-qm", "built"); git(project, "checkout", "-q", "--detach", "HEAD~1"); return br; };
  return { ...p, id: t.id, run, T3, log, tick, built };
}

test("given to MnM: started at the right commit, handed in when it ends, without what MnM adds by itself", async () => {
  const g = await given(), input = g.T3.input();
  assert.equal(g.run, runName([...g.T3.keys.values()][0]));
  assert.match(input.goal, /^Fix it\n\nMake it 2/); assert.match(input.notes, /ann posted[^]*can't change your rules[^]*a\.js, docs\/[^]*node test\.js/); assert.equal(input.options.mode, "build"); assert.equal(git(input.project, "rev-parse", "HEAD"), main(g));
  assert.deepEqual(await g.tick(), []);
  const branch = g.built({ "a.js": "2\n", "tests/evil/test_x.js": "x", "mnm-notes/x.txt": "x" });
  await g.log({ type: "end", ok: true, branch, summary: "It is 2 now" });
  assert.deepEqual(await g.tick(), [g.id]); assert.deepEqual(await g.tick(), []);
  const t = await now(g.ann, g.id);
  assert.equal(t.state, "handed"); assert.equal(t.result.text, "It is 2 now"); assert.equal(git(g.hub, "diff", "--name-only", "main", t.result.commit), "a.js");
  assert.ok(fs.existsSync(input.project), "the run still tidies up there"); await g.tick(Date.now() + HOUR); assert.equal(fs.existsSync(input.project), false);
});

test("it can't start: the task is given back at once, with the reason", async () => {
  const p = people(["ann", "ben"], FILES), t = await post(p.ann);
  await assert.rejects(as(p.ben, (r) => W.give(r, t.id, { t3: fakeT3({ fails: true }).t3 })), /Workflows are off/);
  const back = await now(p.ann, t.id);
  assert.equal(back.state, "open"); assert.match(back.log.at(-1).text, /couldn't start/); assert.equal(git(p.ben.root, "worktree", "list").split("\n").length, 1);
  await assert.rejects(as(p.ben, (r) => W.give(r, t.id, { agreed: "0".repeat(12), t3: fakeT3().t3 })), no("changed"));
});

test("renewed in time, and stopped when the claim is lost or the poster stops the task", async () => {
  const g = await given(), until = Date.parse((await now(g.ben, g.id)).claim.until);
  await g.tick(until - 1.5 * HOUR); assert.equal(Date.parse((await now(g.ben, g.id)).claim.until), until, "not yet");
  await g.tick(until - 0.5 * HOUR); assert.ok(Date.parse((await now(g.ben, g.id)).claim.until) > until);
  await as(g.ann, (r) => R.change(r, g.id, (t) => T.stop(t, R.me(), { why: "not needed" })));
  assert.deepEqual(await g.tick(), [g.id]); assert.equal(g.T3.of("cancel").length, 1); await g.tick(); assert.equal(g.T3.of("cancel").length, 1);

  const l = await given();
  await as(l.ann, (r) => R.change(r, l.id, (t) => T.take(t, R.me(), {}, Date.now() + 9 * HOUR)));
  await l.tick(); assert.equal(l.T3.of("cancel").length, 1); assert.equal((await now(l.ann, l.id)).claim.by.name, "ann", "nothing of hers is touched");
});

test("ended without success, ended without a word, and halted: given back, with why", async () => {
  const a = await given();
  await a.log({ type: "end", ok: false, summary: "Too hard" }); await a.tick();
  let t = await now(a.ann, a.id);
  assert.equal(t.state, "open"); assert.match(t.log.at(-1).text, /didn't get it done. Too hard/);

  const b = await given();
  b.T3.over(); await b.tick(); assert.equal((await now(b.ann, b.id)).state, "taken", "it wrote something just now");
  await b.tick(Date.now() + 0.5 * HOUR); assert.equal((await now(b.ann, b.id)).state, "open");

  const c = await given();
  t = await as(c.ben, (r) => W.halt(r, c.id, "Changed my mind", { t3: c.T3.t3 }));
  assert.equal(t.state, "open"); assert.equal(c.T3.of("cancel").length, 1); assert.match((await now(c.ann, c.id)).log.at(-1).text, /Changed my mind/);

  const d = await given();
  await d.log({ type: "end", ok: true, branch: d.built({ "test.js": "" }), summary: "x" }); await d.tick();
  assert.match((await now(d.ann, d.id)).log.at(-1).text, /couldn't be handed in.*also changes test\.js/);
});

test("the network is away: the next round does it", async () => {
  const g = await given();
  await g.log({ type: "end", ok: true, branch: g.built({ "a.js": "2\n" }), summary: "x" });
  fs.renameSync(g.hub, `${g.hub}-away`);
  assert.deepEqual(await g.tick(), []);
  await assert.rejects(as(g.ben, (r) => W.halt(r, g.id, "x", { t3: g.T3.t3 })), /network is away/);
  fs.renameSync(`${g.hub}-away`, g.hub);
  assert.deepEqual(await g.tick(), [g.id]); assert.equal((await now(g.ann, g.id)).state, "open", "he gave it back meanwhile");
});

test("the team's question goes to the poster once, and their answer comes back as information", async () => {
  const g = await given(), q = (n, more) => ({ type: "question", id: `question-${n}`, wait: `question ${n}`, title: "Red or blue?", choices: ["Red", "Blue", "You decide", "In my own words"], who: "Questioner", state: "open", ...more });
  await g.log(q(1)); await g.tick(); await g.tick();
  let t = await now(g.ann, g.id);
  assert.equal(t.asks.length, 1); assert.deepEqual(t.asks[0].choices, ["Red", "Blue"]); assert.equal(t.asks[0].role, "Questioner"); assert.equal(T.waitingOn(t), "ann");
  await as(g.ann, (r) => R.change(r, g.id, (x) => T.answer(x, R.me(), { text: "Red, please" })));
  await g.tick(); await g.tick();
  const told = await as(g.ben, () => fs.readFileSync(path.join(g.ben.home, "runs", `${g.run}.jsonl`), "utf8").split("\n").filter((l) => l.includes('"steer"')).map(JSON.parse));
  assert.equal(told.length, 1); assert.equal(told[0].from, "ann, who posted this task"); assert.match(told[0].text, /Red, please/);
  // One that the owner answers in the chat, and one that nobody answered in time.
  await g.log(q(1, { state: "answered" })); await g.log(q(2, { title: "Big?" })); await g.tick();
  t = await now(g.ann, g.id);
  await as(g.ben, (r) => W.answerRun(r, g.id, t.asks[1].id, "Blue", { t3: g.T3.t3 }));
  assert.deepEqual(JSON.parse(g.T3.of("signal")[0][2]), { choice: "Blue" }); assert.equal((await now(g.ann, g.id)).asks[1].answer.text, "Blue");
  await assert.rejects(as(g.ben, (r) => W.answerRun(r, g.id, t.asks[0].id, "Blue", { t3: g.T3.t3 })), no("over"));
  await g.log(q(2, { state: "answered" })); await g.log(q(3)); await g.tick(); await g.log(q(3, { state: "answered", unanswered: true })); await g.tick();
  assert.match((await now(g.ann, g.id)).asks[2].answer.text, /No answer came in time/);
});
