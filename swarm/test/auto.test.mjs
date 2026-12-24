// The MnMs of two people work together with nobody pressing anything: real clones and git, stand-ins for T3 Code and for every AI.
import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { guarded } from "../app/chat.mjs";
import { DEFAULTS } from "../mnm/basics/config.mjs";
import * as A from "../mnm/tasks/auto.mjs";
import * as H from "../mnm/tasks/handin.mjs";
import * as R from "../mnm/tasks/refs.mjs";
import * as T from "../mnm/tasks/task.mjs";
import { as, people } from "./people.mjs";
import { git, put } from "./repos.mjs";

const MIN = 60000, DAY = 24 * 60 * MIN;
const FILES = { "a.js": "1\n", "README.md": "Colours are always blue.\n", "test.js": "if (require('fs').readFileSync('a.js', 'utf8').includes('bad')) process.exit(1);\n" };
const post = (who, more = {}) => as(who, (r) => R.create(r, { title: "Fix it", check: "node test.js", ...more }));
const now = (who, id) => as(who, async (r) => (await R.read(r, id)).task);
const main = (p, f) => git(p.hub, "show", `main:${f}`);
const model = (left) => ["claude-opus-5-6", "claude-sonnet-5-5"].map((m) => ({ id: `claudeAgent:${m}`, instanceId: "claudeAgent", model: m, provider: "claudeAgent", family: "anthropic", efforts: ["low", "medium", "high"], quota: { left } }));

/** Two people. `turn(who)` is one round of their MnM. `says`: what the AI answers, by its title. */
function world({ says = {}, left = 90, config, records = [] } = {}) {
  const p = people(["ann", "ben"], FILES), w = { ...p, asked: [], given: [], left };
  const ask = async (m, prompt, { title }) => {
    w.asked.push({ title, prompt });
    const out = /question/.test(title) ? says.answer ?? { sure: true, answer: "Blue, as the README says." } : says.read ?? { verdict: "in", why: "" };
    if (out instanceof Error) throw out;
    return { output: out };
  };
  const work = { records: () => records, give: async (root, id, o) => { w.given.push([R.me().name, id, o]); return R.change(root, id, (t, since) => T.take(t, R.me(), { agreed: o.agreed, why: o.why, since })); } };
  w.turn = (who, at = Date.now()) => as(who, async (r) => {
    await A.round({ projects: [r], now: at, config: { ...DEFAULTS, ...config }, t3: async () => "[]", ask, pick: async () => ({ id: "x", model: "m" }), models: async () => model(w.left), guarded: async () => w.guard ?? "", work });
    await A.idle();
  });
  /** What Ben's team makes of it, handed in. */
  w.made = async (id, files, who = p.ben) => {
    const t = await now(who, id);
    git(who.root, "fetch", "-q"); git(who.root, "checkout", "-q", "--detach", t.start); put(who.root, files); git(who.root, "add", "-A"); git(who.root, "commit", "-qm", "work");
    return as(who, (r) => H.done(r, id, { text: "Done" }));
  };
  return w;
}
const did = (t) => t.log.map((e) => e.what);

test("posted, taken, asked, answered, handed in, checked, read and let in, and nobody pressed anything; then taken out again", async () => {
  const w = world(), { id } = await post(w.ann, { goal: "Make it 2" });
  await w.turn(w.ann); await w.turn(w.ben);
  assert.deepEqual(w.given.map(([who, i, o]) => [who, i, o.byItself]), [["ben", id, true]], "the poster leaves it to others first");
  await as(w.ben, (r) => R.change(r, id, (t) => T.ask(t, R.me(), { text: "Which colour?", role: "Lead", choices: ["Red", "Blue"] })));
  await w.turn(w.ann); await w.turn(w.ann);
  const [q] = (await now(w.ann, id)).asks;
  assert.equal(q.answer.text, "Blue, as the README says."); assert.equal(q.answer.by.name, "ann");
  assert.equal(w.asked.length, 1, "asked once"); assert.match(w.asked[0].prompt, /Colours are always blue/);
  await w.made(id, { "a.js": "2\n" });
  await w.turn(w.ann);
  const t = await now(w.ben, id);
  assert.deepEqual(did(t), ["posted", "took", "asked", "answered", "handed in", "merged"]); assert.match(t.log.at(-1).text, /without a person/);
  assert.equal(main(w, "a.js"), "2");
  assert.match(w.asked[1].prompt, /\+2/, "the reader sees the change");
  await as(w.ann, () => assert.match(A.story().log.at(-1).text, /tasks undo/));
  // Something came after it, which stays.
  git(w.ben.root, "fetch", "-q"); git(w.ben.root, "checkout", "-q", "--detach", "origin/main"); put(w.ben.root, { "b.js": "b\n" }); git(w.ben.root, "add", "-A"); git(w.ben.root, "commit", "-qm", "b"); git(w.ben.root, "push", "-q", "origin", "HEAD:main");
  await assert.rejects(as(w.ben, (r) => H.undo(r, id)), (e) => e.code === "not yours");
  await as(w.ann, (r) => H.undo(r, id, { why: "Not yet" }));
  assert.equal(main(w, "a.js"), "1"); assert.equal(main(w, "b.js"), "b"); assert.equal(git(w.hub, "rev-list", "--count", "--merges", "main"), "1", "nothing is erased");
  assert.deepEqual([(await now(w.ann, id)).state, did(await now(w.ann, id)).at(-1)], ["stopped", "taken out"]);
  await assert.rejects(as(w.ann, (r) => H.undo(r, id)), (e) => e.code === "bad");
});

test("work that fails or that the reader sends back goes back with the reason, and after two times a person looks", async () => {
  const w = world({ says: { read: { verdict: "back", why: "It has to be 3." } } }), { id } = await post(w.ann);
  const take = () => as(w.ben, (r) => R.change(r, id, (t) => T.take(t, R.me())));
  await take(); await w.made(id, { "a.js": "bad\n" }); await w.turn(w.ann);
  let t = await now(w.ann, id);
  assert.equal(t.state, "open"); assert.equal(w.asked.length, 0, "what fails isn't read"); assert.match(t.log.at(-1).text, /doesn't pass/);
  await take(); await w.made(id, { "a.js": "2\n" }); await w.turn(w.ann);
  t = await now(w.ann, id); assert.equal(t.state, "open"); assert.equal(t.log.at(-1).text, "It has to be 3.");
  await take(); await w.made(id, { "a.js": "4\n" }); await w.turn(w.ann); await w.turn(w.ann);
  t = await now(w.ann, id); assert.equal(t.state, "handed"); assert.match(t.log.at(-1).text, /A person has to look at this: it was sent back 2 times/);
  assert.equal(did(t).filter((x) => x === "said").length, 1, "said once"); assert.equal(main(w, "a.js"), "1");
});

test("what no AI may wave through waits for a person, whatever the reader says", async () => {
  const says = {}, w = world({ says });
  for (const [name, files, o] of [
    ["runs by itself", { ".github/workflows/x.yml": "on: push\n" }, {}],
    ["is protected", { "a.js": "2\n" }, { guard: "main is protected on GitHub." }],
    ["gave no reason", { "a.js": "2\n" }, { read: { verdict: "yes" } }],
  ]) {
    w.guard = o.guard; says.read = o.read;
    const { id } = await post(w.ann);
    await as(w.ben, (r) => R.change(r, id, (t) => T.take(t, R.me()))); await w.made(id, files); await w.turn(w.ann);
    const t = await now(w.ann, id);
    assert.equal(t.state, "handed", name); assert.match(t.log.at(-1).text, new RegExp(name)); assert.equal(main(w, "a.js"), "1");
  }
});

test("whose work it is: unsigned waits, and a name keeps the key it first came with", async () => {
  const w = world(), first = await post(w.ann), hand = async (id, change) => { await as(w.ben, (r) => R.change(r, id, (t) => T.take(t, R.me()))); await w.made(id, { "a.js": `${id}\n` }); if (change) await as(w.ben, (r) => R.change(r, id, (t) => ({ ...t, result: change(t.result) }))); await w.turn(w.ann); return now(w.ann, id); };
  assert.equal((await hand(first.id, ({ key, sig, ...r }) => r)).state, "handed");
  assert.equal(w.asked.length, 0, "and nothing of it ran");
  assert.equal((await hand((await post(w.ann)).id)).state, "merged");
  // Somebody else with Ben's name and a key of their own.
  const { id } = await post(w.ann), fs = await import("node:fs");
  fs.rmSync(path.join(w.ben.home, "sign.pem"));
  const t = await hand(id);
  assert.equal(t.state, "handed"); assert.match(t.log.at(-1).text, /not their signature/);
  // The first key was only seen: with this off, Ben's next work needs a yes again.
  await as(w.ann, () => assert.equal(H.trusts({ ...t, result: { ...t.result, commit: "0".repeat(40) } }), false));
});

test("limits: as many as there are, five at once, until the user's own floor; a daily limit only for who sets one; never the same one twice", async () => {
  const records = [], w = world({ records }), mine = async (x, who, at) => { const n = x.given.length; await x.turn(who, at); return x.given.length > n; };
  for (let i = 0; i < 5; i++) await post(w.ann, { title: `Task ${i}` });
  w.left = 3; assert.equal(await mine(w, w.ben), false, "below the floor");
  w.left = 35; records.push({}, {}, {}, {});
  for (let i = 0; i < 4; i++) assert.equal(await mine(w, w.ben), true);
  records.push({}); assert.equal(await mine(w, w.ben), false); await as(w.ben, () => assert.match(A.story().why, /5 at once/));
  records[0].over = 1; assert.equal(await mine(w, w.ben), true); assert.equal(await mine(w, w.ben), false, "none is left");
  assert.equal(new Set(w.given.map(([, id]) => id)).size, 5);
  const day = world({ config: { tasksPerDay: 1 } }); await post(day.ann); await post(day.ann);
  assert.equal(await mine(day, day.ben), true); assert.equal(await mine(day, day.ben), false); assert.equal(await mine(day, day.ben, Date.now() + DAY + MIN), true, "a new day");
  const off = world({ config: { together: false } }); await post(off.ann); await off.turn(off.ben); assert.equal(off.given.length, 0);
});

test("which task: free ones, one's own only after a while, and not what others gave up on again and again", () => {
  const ann = { id: "a".repeat(12), name: "Ann" }, ben = { id: "b".repeat(12), name: "Ben" }, at = Date.now(), t = T.post(ann, { title: "x", base: "1".repeat(40), onto: "main" }, at), row = (task) => ({ task, since: null });
  assert.equal(A.wants(row(t), ben), true); assert.equal(A.wants(row(t), ann), false); assert.equal(A.wants(row(t), ann, { now: at + 11 * MIN }), true);
  assert.equal(A.wants(row(T.take(t, ann)), ben), false);
  assert.equal(A.wants(row(t), ben, { tried: { [t.id]: { spec: T.spec(t) } } }), false); assert.equal(A.wants(row({ ...t, goal: "more" }), ben, { tried: { [t.id]: { spec: T.spec(t) } } }), true, "it was changed since");
  let tired = t; for (let i = 0; i < 5; i++) tired = T.release(T.take(tired, ann), ann);
  assert.equal(A.wants(row(tired), ben), false);
});

test("a question only a person can answer is left, and an AI that is away is asked again later, not all the time", async () => {
  const w = world({ says: { answer: { sure: false, answer: "Pay" } } }), { id } = await post(w.ann), at = Date.now();
  const put = (x) => as(x.ben, (r) => R.change(r, x.id, (t) => T.ask(T.take(t, R.me()), R.me(), { text: "Buy the domain?" })));
  await put({ ...w, id }); await w.turn(w.ann); await w.turn(w.ann, at + DAY / 2);
  assert.equal((await now(w.ann, id)).asks[0].answer, null); assert.equal(w.asked.length, 1);
  const x = world({ says: { answer: new Error("it is away") } }), t = await post(x.ann);
  await put({ ...x, id: t.id });
  for (const m of [0, 1, 3, 4, 8, 30, 60]) await x.turn(x.ann, at + m * MIN);
  assert.equal(x.asked.length, 3);
});

test("which projects take part, and what GitHub says about a branch", async () => {
  const w = world();
  await as(w.ann, async (r) => {
    assert.deepEqual(A.joined([r]), [path.resolve(r)]); A.join(r, false); assert.deepEqual(A.joined([r]), []); A.join(r, true); assert.deepEqual(A.joined(), [path.resolve(r)]);
    assert.equal(await guarded(r, "main", assert.fail), "", "not on GitHub");
    git(r, "remote", "set-url", "origin", "git@github.com:o/p.git");
    const says = (b, rules) => async (what, { repo }) => { assert.equal(repo, "o/p"); return what.startsWith("rules/") ? rules : b; };
    assert.equal(await guarded(r, "main", says({ protected: false }, [{ type: "deletion" }])), "");
    assert.match(await guarded(r, "main", says({ protected: true }, [])), /protected/); assert.match(await guarded(r, "main", says({ protected: false }, [{ type: "pull_request" }])), /protected/);
    assert.match(await guarded(r, "main", async () => { throw Object.assign(new Error("x"), { status: 404 }); }), /gh auth login/);
    await assert.rejects(guarded(r, "main", async () => { throw new Error("away"); }), /away/);
  });
});
