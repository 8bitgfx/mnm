// Nothing goes out that the user didn't share: no key, no private name, no task of an agent. And one yes is enough for a whole goal. Real clones and git, stand-ins for every AI.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { tasks } from "../app/tasks.mjs";
import { DEFAULTS } from "../mnm/basics/config.mjs";
import { keysIn } from "../mnm/basics/scrub.mjs";
import { others } from "../mnm/kit/elsewhere.mjs";
import { bookFile } from "../mnm/memory/book.mjs";
import { isOn } from "../mnm/memory/share.mjs";
import { userSaid } from "../mnm/memory/thread.mjs";
import * as A from "../mnm/tasks/auto.mjs";
import * as H from "../mnm/tasks/handin.mjs";
import * as R from "../mnm/tasks/refs.mjs";
import * as S from "../mnm/tasks/shares.mjs";
import * as T from "../mnm/tasks/task.mjs";
import { as, people } from "./people.mjs";
import { git, put, tmp } from "./repos.mjs";

const KEY = "Zq8vT2mLw9xRb4KdPn7sYh3c", REAL = ["sk", "ant", "api03", "Hj5kWc8uQe2nVf6gBt9y"].join("-"); // in pieces, so that this file has none
const no = (code) => (e) => e.code === code;
/** What each AI question gets, by its title. A function sees the prompt. */
const world = (says, config) => {
  const p = people(["ann", "ben"], { "a.js": "1\n", "README.md": "Doors.\n" }), w = { ...p, says, asked: [] };
  w.o = {
    config: { ...DEFAULTS, ...config }, pick: async () => ({ id: "x", model: "m" }), t3: async () => "[]",
    ask: async (m, prompt, { title }) => { w.asked.push({ title, prompt }); const [, a] = Object.entries(w.says).find(([k]) => title.includes(k)) ?? [], out = typeof a === "function" ? a(prompt) : a; if (!out) throw new Error(`nobody answers "${title}"`); return { output: out }; },
  };
  w.offer = (kind, f, more) => as(p.ann, (r) => S.offer(r, kind, f, { ...w.o, heard: async () => w.said ?? [], ...more }));
  w.turn = (at = Date.now()) => as(p.ann, async (r) => { await A.round({ projects: [r], now: at, ...w.o, models: async () => [], work: { records: () => [], give: async () => {} } }); await A.idle(); });
  w.all = async () => as(p.ben, async (r) => (await R.all(r)).map((x) => x.task));
  return w;
};

test("a key never goes out: not in a task, not in what is said, not in finished work; made-up ones do no harm", async () => {
  assert.equal(keysIn(`x ${REAL} y`).length, 1); assert.deepEqual(keysIn("sk-fading-circle-container sk-test-1234567890abcdef12 sk-aaaaaaaaaaaaaaaaaaaa1"), []);
  const w = world({}), { ann, ben } = w;
  put(ann.root, { ".env": `DB_PASSWORD="${KEY}"\nPORT=3000\nNAME=door-service-app\n`, ".gitignore": ".env\n" }); put(ben.root, { ".env.local": `API_TOKEN=${KEY}\n` });
  await assert.rejects(as(ann, (r) => R.create(r, { title: "Fix it", goal: `Use ${KEY}` })), no("private")); await assert.rejects(as(ann, (r) => R.create(r, { title: "Fix it", check: `X=${REAL} node a.js` })), no("private"));
  const { id } = await as(ann, (r) => R.create(r, { title: "Fix door-service-app on 3000" }));
  const t = await as(ann, (r) => R.change(r, id, (x) => T.say(T.ask(x, R.me(), { text: `Is it ${KEY}?` }), R.me(), { text: `or ${REAL}` })));
  assert.equal(t.asks[0].text, "Is it [removed]?"); assert.equal(t.log.at(-1).text, "or [removed]"); assert.doesNotMatch(JSON.stringify(await w.all()), new RegExp(KEY));
  await as(ben, (r) => R.change(r, id, (x) => T.take(x, R.me())));
  const work = (files) => { put(ben.root, files); git(ben.root, "add", "-f", ...Object.keys(files)); git(ben.root, "commit", "-qm", "w"); return as(ben, (r) => H.done(r, id)); }, back = () => git(ben.root, "reset", "-q", "--hard", "HEAD~1");
  for (const [f, text, why] of [["b.js", `const k = "${KEY}";\n`, /b\.js has one of your own keys/], ["b.js", `k("${Buffer.from(KEY).toString("base64")}")\n`, /own keys/], ["c.js", `"${REAL}"\n`, /c\.js has something in it that looks like a key/], [".env.production", "A=1\n", /keys are kept in/]]) {
    await assert.rejects(work({ [f]: text }), (e) => e.code === "private" && why.test(e.message) && !e.message.includes(KEY)); back();
    assert.equal(git(w.hub, "for-each-ref", "refs/heads/mnm"), "", "nothing was pushed");
  }
  assert.equal((await work({ "b.js": 'const k = process.env.API_TOKEN; // such as "sk-test-1234567890abcdef12"\n' })).state, "handed");
});

test("an agent's task waits for the user, unless their own words asked for it, and names nothing private", async () => {
  const w = world({ "did the user": { yes: true, quote: "Post the door fix for Marius" }, "part of": (p) => (/window/.test(p) ? { ok: false, why: "Windows aren't in the goal." } : { ok: true, why: "" }) });
  let s = await w.offer("task", { title: "Fix the door" }); // nobody typed anything
  assert.equal(s.state, "asked"); assert.equal(w.asked.length, 0); assert.deepEqual(await w.all(), []);
  assert.equal((await w.offer("task", { title: "Fix the door" })).id, s.id, "asked once");
  w.said = ["will it post by itself?"]; assert.equal((await w.offer("task", { title: "Other" })).state, "asked", "words the user never typed count for nothing");
  w.said = ["Hey. post the  DOOR fix for marius please"]; s = await w.offer("task", { title: "Fix the door quickly" });
  assert.deepEqual([s.state, s.by, (await w.all()).map((t) => t.title)], ["done", "your message", ["Fix the door quickly"]]);
  w.says["did the user"] = null; assert.equal((await w.offer("task", { title: "Third" })).state, "asked", "without an AI the user is asked");
  // What only this computer has is named to nobody.
  w.says["did the user"] = { yes: true, quote: "Post the door fix for Marius" }; put(w.ann.root, { "secret-plan.md": "x" }); git(w.ann.root, "branch", "feat/moon-base");
  for (const name of ["secret-plan.md", "feat/moon-base"]) { s = await w.offer("task", { title: `As in ${name}` }); assert.equal(s.state, "asked"); assert.ok(s.why.includes(name)); }
  assert.equal((await w.offer("task", { title: "As in a.js" })).state, "done");
  await assert.rejects(w.offer("task", { title: "Fix it", goal: REAL }), no("private"));
  // The user's click, and their no.
  const n = (await w.all()).length; await as(w.ann, () => S.decide(s.id, true)); assert.equal((await w.all()).length, n + 1);
  await assert.rejects(as(w.ann, () => S.decide(s.id, true)), no("over"));
  const other = await w.offer("task", { title: "In secret-plan.md" }); await as(w.ann, () => S.decide(other.id, false)); assert.equal((await w.all()).length, n + 1);
  // Under a goal that is shared, an agent goes on by itself, but only for that goal.
  const g = await w.offer("goal", { title: "All doors" }, { person: true });
  assert.equal((await w.offer("task", { title: "Paint a door" }, { under: g.id })).task.title, "Paint a door"); await assert.rejects(w.offer("task", { title: "A window" }, { under: g.id }), /Windows aren't/);
});

test("one yes for a goal: it is cut into tasks, round after round, until it is reached, and it can be taken back", async () => {
  const rounds = [{ reached: false, why: "", tasks: [{ title: "One", goal: "Make b.js", files: ["b.js", "../x"] }, { title: `Two ${REAL}`, goal: "c", files: ["c.js"] }] }, { reached: false, why: "", tasks: [{ title: "Three", goal: "d", files: [] }] }, { reached: true, why: "", tasks: [] }];
  const w = world({ "next tasks": () => rounds.shift() }), s = await w.offer("goal", { title: "All doors", goal: "Every door opens." }, { person: true }), t0 = Date.now(), now = () => as(w.ann, () => S.share(s.id));
  put(w.ann.root, { "secret-plan.md": "x" });
  await w.turn();
  let all = await w.all(); assert.deepEqual(all.map((t) => [t.title, t.files]).sort(), [["One", ["b.js"]], ["Two [removed]", ["c.js"]]]);
  assert.match(w.asked[0].prompt, /Every door opens/); assert.match(w.asked[0].prompt, /README\.md/); assert.doesNotMatch(w.asked[0].prompt, /secret-plan/, "the AI only knows what the remote has");
  await w.turn(); assert.equal(w.asked.length, 1, "it waits for the round");
  const over = (state) => as(w.ann, async (r) => { for (const { task: t } of await R.all(r)) if (!T.over(t)) await R.change(r, t.id, (x) => (state === "stopped" ? T.stop(x, R.me()) : { ...x, state, n: 1, result: { n: 1, by: R.me(), at: new Date().toISOString(), commit: x.base, text: "" } })); });
  await over("merged"); await w.turn(); all = await w.all(); assert.equal(all.length, 3); assert.match(w.asked[1].prompt, /One: done/);
  await over("merged"); await w.turn(); assert.equal((await now()).state, "done"); assert.equal((await now()).parts.length, 3);
  // Nothing of a round went in: it ends. An AI that is down: later again.
  const two = await w.offer("goal", { title: "Windows" }, { person: true }); await w.turn(); assert.match((await as(w.ann, () => S.share(two.id))).why, /.+/); assert.equal((await as(w.ann, () => S.share(two.id))).state, "on");
  rounds.push({ reached: false, why: "", tasks: [{ title: "Four", goal: "", files: [] }] }); await w.turn(); assert.equal((await w.all()).length, 3, "not at once"); await w.turn(t0 + 10 * 60000); assert.equal((await w.all()).length, 4);
  await over("stopped"); await w.turn(t0 + 20 * 60000); assert.equal((await as(w.ann, () => S.share(two.id))).state, "stopped");
  // Taken back: what is open is stopped, and nothing more goes out.
  rounds.push({ reached: false, why: "", tasks: [{ title: "Five", goal: "", files: [] }] }); const three = await w.offer("goal", { title: "Roof" }, { person: true }); await w.turn();
  await as(w.ann, () => S.end(three.id)); assert.equal((await w.all()).find((t) => t.title === "Five").state, "stopped"); const n = w.asked.length; await w.turn(); assert.equal(w.asked.length, n);
});

test("the command line: an agent opens no project, says no yes, and shows no more than the task", async () => {
  const w = world({ "did the user": { yes: true, quote: "share all doors" }, "show more": { ok: false, why: "b.js is another feature." } }), lines = [], log = console.log;
  const cli = (who, person, ...a) => as(who, async (r) => { lines.length = 0; console.log = (x) => lines.push(x); try { await tasks([...a, "--project", r], { byUser: person, t3: w.o.t3, share: { ...w.o, heard: async () => w.said ?? [] } }); } finally { console.log = log; } return lines.join("\n"); });
  await assert.rejects(cli(w.ann, false, "post", "Fix"), /didn't open this project/); await assert.rejects(cli(w.ann, false, "share", "All doors"), /didn't open/);
  git(w.ann.root, "remote", "add", "public", w.hub); git(w.ann.root, "config", "mnm.remote", "origin"); await assert.rejects(cli(w.ann, false, "use", "public"), /Only the user/); await cli(w.ann, true, "use", "origin");
  await cli(w.ann, true, "auto", "on");
  const id = /yes (\w{6})/.exec(await cli(w.ann, false, "post", "Fix"))[1]; assert.deepEqual(await w.all(), []);
  await assert.rejects(cli(w.ann, false, "yes", id), /Only the user says what is shared/); assert.match(await cli(w.ann, true, "yes", id), /SHARED: Fix/);
  w.said = ["please share all doors with the others"]; assert.match(await cli(w.ann, false, "share", "All doors"), /SHARED \w{6}[^]*"share all doors"/); assert.match(await cli(w.ann, false, "share"), /All doors\n +shared, goes on/);
  const [t] = await w.all(); await cli(w.ben, false, "take", t.id); put(w.ben.root, { "b.js": "x", "moon-notes.md": "x" }); git(w.ben.root, "add", "b.js"); git(w.ben.root, "commit", "-qm", "w");
  await assert.rejects(cli(w.ben, false, "ask", t.id, "As in moon-notes.md?"), /only this computer has/); await assert.rejects(cli(w.ben, false, "done", t.id), /another feature/); assert.equal(git(w.hub, "for-each-ref", "refs/heads/mnm"), "");
  await cli(w.ben, true, "done", t.id); assert.equal((await w.all())[0].state, "handed");
});

test("work for others knows nothing of private runs or of the user's other projects", async () => {
  const { ann } = people(["ann"]);
  await as(ann, (r) => {
    const dir = path.join(ann.home, "trees", "task-abc234-1"); git(r, "worktree", "add", "-q", "--detach", dir);
    const near = path.join(ann.home, "trees", "other"); git(r, "worktree", "add", "-q", "--detach", near);
    assert.equal(bookFile(near), bookFile(r)); assert.notEqual(bookFile(dir), bookFile(r)); assert.equal(isOn(dir), false); assert.deepEqual(others(dir), []);
  });
});

test("only what the user typed themselves counts as their words", async (t) => {
  const { DatabaseSync } = await import("node:sqlite").catch(() => ({})); if (!DatabaseSync) return t.skip("this Node has no sqlite");
  const home = path.join(tmp, "t3-words"), before = process.env.T3CODE_HOME; fs.mkdirSync(path.join(home, "userdata"), { recursive: true });
  const db = new DatabaseSync(path.join(home, "userdata/statev2.sqlite")), at = new Date().toISOString(); db.exec("CREATE TABLE orchestration_v2_projection_turn_items (thread_id TEXT, ordinal INTEGER, type TEXT, payload_json TEXT)");
  [["user", "web", "one", at], ["agent", "mcp", "share it", at], ["system", "server", "share it", at], ["user", "server", "share it", at], ["user", "web", "old", "2020-01-01T00:00:00.000Z"], ["user", "mobile", "two", at]].forEach(([createdBy, creationSource, text, startedAt], i) => db.prepare("INSERT INTO orchestration_v2_projection_turn_items VALUES ('t', ?, 'user_message', ?)").run(i, JSON.stringify({ createdBy, creationSource, text, startedAt })));
  db.close(); process.env.T3CODE_HOME = home;
  try { assert.deepEqual(await userSaid("t"), ["one", "two"]); assert.deepEqual(await userSaid(""), []); } finally { if (before === undefined) delete process.env.T3CODE_HOME; else process.env.T3CODE_HOME = before; }
});
