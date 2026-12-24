// Shared tasks: what may happen to one, and that of several people who want the same at once exactly one gets it. Two clones of one remote stand for two people.
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { tasks } from "../app/tasks.mjs";
import * as R from "../mnm/tasks/refs.mjs";
import * as T from "../mnm/tasks/task.mjs";
import { apart, as, people } from "./people.mjs";
import { git, tmp } from "./repos.mjs";

const A = { id: "aaaaaaaaaaaa", name: "Ann" }, B = { id: "bbbbbbbbbbbb", name: "Ben" }, SHA = "1".repeat(40), HOUR = 3600000;
const fresh = (more = {}, now) => T.post(A, { title: "Fix it", base: SHA, onto: "main", ...more }, now);
const no = (code, re = /./) => (e) => { assert.equal(e.code, code, e.message); assert.match(e.message, re); return true; };
const post = (who, more = {}) => as(who, (r) => R.create(r, { title: "Fix it", ...more }));
const take = (who, id, o) => as(who, (r) => R.change(r, id, (t, since) => T.take(t, R.me(), { since, ...o })));
/** Writes anything at all where a task belongs, as somebody without MnM could. */
function plant(who, id, text, file = "task.json") {
  const f = path.join(tmp, `plant-${id}`);
  fs.writeFileSync(f, text);
  const blob = git(who.root, "hash-object", "-w", f), idx = path.join(tmp, `idx-${id}`), env = { GIT_INDEX_FILE: idx };
  const before = process.env.GIT_INDEX_FILE;
  Object.assign(process.env, env);
  try { git(who.root, "read-tree", "--empty"); git(who.root, "update-index", "--add", "--cacheinfo", `100644,${blob},${file}`); const c = git(who.root, "commit-tree", git(who.root, "write-tree"), "-m", "x"); git(who.root, "push", "-q", "-f", "origin", `${c}:refs/mnm/tasks/${id}`); return c; }
  finally { if (before === undefined) delete process.env.GIT_INDEX_FILE; else process.env.GIT_INDEX_FILE = before; }
}

test("a claim: taken, renewed, run out, taken over, and the old number counts no more", () => {
  const t0 = Date.now(), t = T.take(fresh({}, t0), B, {}, t0);
  assert.throws(() => T.take(t, A, {}, t0 + HOUR), no("taken", /Ben already has this task, for another 60 minutes\./));
  assert.throws(() => T.take(t, A, {}, t0 + 2 * HOUR + T.GRACE - 1), no("taken"), "clocks differ, so not on the dot");
  const longer = T.renew(t, B, { n: 1 }, t0 + HOUR);
  assert.throws(() => T.take(longer, A, {}, t0 + 2.5 * HOUR), no("taken"));
  const late = t0 + 4 * HOUR, mine = T.take(longer, A, {}, late);
  assert.equal(mine.claim.n, 2);
  assert.throws(() => T.renew(mine, B, { n: 1 }, late), no("lost", /Ann has this task now/));
  assert.throws(() => T.hand(mine, B, { n: 1, commit: SHA }, late), no("lost"));
  const again = T.take(mine, B, {}, late + 4 * HOUR);
  assert.throws(() => T.hand(again, B, { n: 1, commit: SHA }, late + 4 * HOUR), no("lost"), "the same person, but an old claim");
  assert.equal(T.renew(longer, B, { n: 1 }, late).claim.n, 1, "ran out and nobody wanted it: it goes on");
});

test("a claim from a clock far ahead ends too, once it stood still here for as long as it may last", () => {
  const now = Date.now(), t = T.take(fresh(), B, {}, now + 1000 * HOUR);
  assert.equal(T.expired(t, now + 3 * HOUR), false);
  assert.equal(T.expired(t, now + HOUR, now), false);
  assert.equal(T.expired(t, now + 2 * HOUR + T.GRACE + 1, now), true);
  assert.equal(T.take(t, A, { since: now }, now + 3 * HOUR).claim.by.id, A.id);
});

test("finished, sent back, taken again from there, merged; and nobody but the poster decides", () => {
  const h = T.hand(T.take(fresh(), B), B, { commit: SHA.replace("1", "2"), text: "done" });
  assert.throws(() => T.take(h, A), no("taken", /finished/));
  for (const f of [T.sendBack, T.merged]) assert.throws(() => f(h, B), no("not yours"));
  const back = T.sendBack(h, A, { why: "no" });
  assert.equal(back.start, h.result.commit); assert.notEqual(T.spec(back), T.spec(h)); assert.equal(R.asPosted(back), R.asPosted(h));
  assert.throws(() => T.take(back, B, { agreed: T.spec(h) }), no("changed"));
  assert.throws(() => T.merged(h, A, { commit: SHA }), no("changed"));
  assert.throws(() => T.ask(T.merged(h, A), B, { text: "?" }), no("over"));
});

test("the post in the chat: one makes it, another only when the first is too slow or it was deleted", () => {
  const now = Date.now(), ref = { chat: "discord", server: "1", room: "2", thread: "3", message: "4" }, p = T.posting(fresh(), A, {}, now);
  assert.throws(() => T.posting(p, B, {}, now + 60000), no("taken"));
  assert.equal(T.posting(p, B, {}, now + 4 * 60000).posting.by.id, B.id);
  assert.equal(T.posting({ ...p, posting: { by: A, until: new Date(now + 100 * HOUR).toISOString() } }, B, {}, now).posting.by.id, B.id, "nobody asks for that long");
  assert.deepEqual(T.parse(JSON.stringify(p), p.id).posting, p.posting);
  const l = T.link(p, A, ref);
  assert.equal(l.posting, null);
  assert.equal(T.link(l, B, { ...ref, thread: "9" }), l); assert.equal(T.link(l, B, { ...ref, thread: "9" }, { instead: true }).post.thread, "9");
  assert.throws(() => T.posting(l, B), no("over")); assert.throws(() => T.link(fresh(), A, { ...ref, room: "../x" }), no("bad"));
});

test("which files a task allows, also with a pattern made to keep a computer busy", () => {
  const ok = (p, f) => T.allows({ files: [p] }, f);
  for (const [p, f] of [["src/", "src/a/b.js"], ["src", "src/a.js"], ["a.md", "a.md"], ["src/**/*.js", "src/x.js"], ["src/**/*.js", "src/a/b/x.js"], ["*.js", "x.js"], ["**", "a/b"], ["a/*/", "a/b/c"], ["a+(b).js", "a+(b).js"]]) assert.ok(ok(p, f), `${p} ${f}`);
  for (const [p, f] of [["src/", "srcs/a"], ["src/", "Src/a"], ["*.js", "a/x.js"], ["src/**/*.js", "src/x.ts"], ["a.md", "a.mdx"], ["a.md", "aXmd"], ["src/**/x", "src/ax"], ["a/*/", "a/b"]]) assert.ok(!ok(p, f), `${p} ${f}`);
  const t0 = Date.now();
  assert.equal(ok("*a".repeat(140), `${"a".repeat(3000)}/b`), false); assert.equal(ok("**/".repeat(99), "a/".repeat(1000)), true);
  assert.ok(Date.now() - t0 < 3000);
});

test("what isn't a task as we write them is none", () => {
  const good = fresh(), bad = (more) => assert.equal(T.parse(JSON.stringify({ ...good, ...more }), good.id), null, JSON.stringify(more).slice(0, 80));
  assert.deepEqual(T.parse(JSON.stringify(good), good.id), good);
  for (const more of [{ onto: "--force" }, { onto: "../x" }, { onto: "a..b" }, { base: [SHA] }, { base: "HEAD" }, { files: ["../x"] }, { files: ["a", "/etc/x"] }, { files: ["C:/x"] }, { files: [".git/hooks/x"] }, { files: "a" }, { check: "a\nb" }, { check: ["x"] }, { n: "1" }, { state: "taken" }, { state: "handed" }, { by: { id: ["aaaaaaaaaaaa"] } }, { title: "" }, { id: "zzzzzz" }, { v: 2 }, { at: 5 }]) bad(more);
  for (const text of ["", "null", "[]", "5", "{", "x".repeat(300000), "[".repeat(100000)]) assert.equal(T.parse(text, good.id), null);
  assert.equal(T.parse(JSON.stringify({ ...good, start: "--x", asks: [null, 5, { by: A }], log: [null, {}], post: { chat: "discord" }, title: "a\u202Eb" }), good.id).title, "ab");
});

test("several people want the same task at the same moment: exactly one gets it, and the others hear who has it", async () => {
  const p = people(["ann", "ben", "cat"]);
  for (let i = 0; i < 4; i++) {
    const { id } = await post(p.ann), at = Date.now() + 1200;
    const got = await Promise.all([p.ann, p.ben, p.cat].map((w) => apart(w, at, `await R.read(root, "${id}"); await go(); return (await R.change(root, "${id}", (t, since) => T.take(t, R.me(), { since }))).claim.by.name;`)));
    const won = got.filter((g) => g.ok), { task } = await as(p.ann, (r) => R.read(r, id));
    assert.equal(won.length, 1, JSON.stringify(got)); assert.equal(won[0].v, task.claim.by.name); assert.equal(task.n, 1);
    for (const l of got.filter((g) => !g.ok)) { assert.equal(l.code, "taken"); assert.match(l.message, new RegExp(`${won[0].v} already has`)); }
  }
});

test("a claim that ran out is taken over by one of two, and the old holder can't renew or hand in", async () => {
  const p = people(["ann", "ben", "cat"]), { id } = await post(p.ann), old = Date.now() - 5 * HOUR;
  await as(p.ann, (r) => R.change(r, id, (t) => T.take(t, R.me(), {}, old)));
  const at = Date.now() + 1200, got = await Promise.all([p.ben, p.cat].map((w) => apart(w, at, `await go(); return (await R.change(root, "${id}", (t, since) => T.take(t, R.me(), { since }))).claim.n;`)));
  assert.deepEqual(got.map((g) => g.ok).sort(), [false, true]); assert.equal(got.find((g) => g.ok).v, 2); assert.equal(got.find((g) => !g.ok).code, "taken");
  await assert.rejects(as(p.ann, (r) => R.change(r, id, (t) => T.renew(t, R.me(), { n: 1 }))), no("lost"));
});

test("two different changes at once both stay", async () => {
  const p = people(["ann", "ben"]), { id } = await post(p.ann), at = Date.now() + 1200;
  const got = await Promise.all([p.ann, p.ben].map((w) => apart(w, at, `await go(); for (let i = 0; i < 4; i++) await R.change(root, "${id}", (t) => T.say(t, R.me(), { text: "hi " + i })); return 1;`)));
  assert.ok(got.every((g) => g.ok), JSON.stringify(got));
  assert.equal((await as(p.ann, (r) => R.read(r, id))).task.log.filter((e) => e.what === "said").length, 8);
});

test("a push that worked though its answer was lost counts as done, once", async () => {
  const p = people(["ann", "ben"]), { id } = await post(p.ann);
  // The remote takes the push, and the program that would say so dies afterwards.
  const wrap = path.join(tmp, "lost.sh");
  fs.writeFileSync(wrap, "#!/bin/sh\ngit-receive-pack \"$@\"\nexit 7\n"); fs.chmodSync(wrap, 0o755);
  git(p.ben.root, "config", "remote.origin.receivepack", `sh ${wrap.replaceAll("\\", "/")}`);
  assert.throws(() => git(p.ben.root, "push", "-q", "origin", "HEAD:refs/heads/other"), "git takes it for a failure");
  let asked = 0;
  const t = await as(p.ben, (r) => R.change(r, id, (x, since) => { asked++; return T.take(x, R.me(), { since }); }));
  assert.equal(t.claim.by.name, "ben"); assert.ok(asked >= 1);
  const { task } = await as(p.ann, (r) => R.read(r, id));
  assert.equal(task.n, 1); assert.equal(task.log.filter((e) => e.what === "took").length, 1);
});

test("a remote that says no, and one that isn't there: a plain sentence, and nothing changed", async () => {
  const p = people(["ann"]), { id } = await post(p.ann), hook = path.join(p.hub, "hooks", "pre-receive");
  fs.writeFileSync(hook, "#!/bin/sh\necho 'closed for today' >&2\nexit 1\n"); fs.chmodSync(hook, 0o755);
  await assert.rejects(take(p.ann, id), no("refused", /nothing was changed/));
  fs.rmSync(hook);
  assert.equal((await as(p.ann, (r) => R.read(r, id))).task.state, "open");
  fs.renameSync(p.hub, `${p.hub}-away`);
  for (const f of [(r) => R.all(r), (r) => R.read(r, id), (r) => R.change(r, id, (t) => T.take(t, R.me())), (r) => R.create(r, { title: "x" })]) await assert.rejects(as(p.ann, f), no("down", /can't be reached/));
  assert.equal((await as(p.ann, (r) => R.all(r, { fetch: false }))).length, 1, "what is known is still there");
  fs.renameSync(`${p.hub}-away`, p.hub);
  assert.equal((await take(p.ann, id)).state, "taken");
});

test("a remote that asks for a password or never answers doesn't keep anybody waiting", async () => {
  const p = people(["ann"]), { root } = p.ann, server = http.createServer((q, r) => r.writeHead(401, { "www-authenticate": 'Basic realm="x"' }).end()).listen(0, "127.0.0.1");
  await once(server, "listening");
  const t0 = Date.now();
  try {
    git(root, "remote", "set-url", "origin", `http://127.0.0.1:${server.address().port}/x.git`);
    await assert.rejects(as(p.ann, (r) => R.all(r)), no("down"));
  } finally { server.close(); }
  git(root, "remote", "set-url", "origin", p.hub); git(root, "config", "remote.origin.uploadpack", "sleep 60;");
  await assert.rejects(as(p.ann, (r) => R.bring(r, ["+refs/mnm/tasks/*:refs/mnm/theirs/tasks/*"], { timeout: 1500 })), no("down", /too long/));
  assert.ok(Date.now() - t0 < 30000);
});

test("broken and hostile entries are skipped and harm no other", async () => {
  const p = people(["ann", "ben"]), { id } = await post(p.ann, { title: "Good" }), t = (await as(p.ann, (r) => R.read(r, id))).task;
  const evil = (n, more) => plant(p.ben, n, JSON.stringify({ ...t, id: n, ...more }));
  evil("bad222", { onto: "--upload-pack=x" }); evil("bad333", { files: ["../../x"] }); evil("bad444", { base: [t.base] }); evil("bad555", { id });
  plant(p.ben, "bad666", "x".repeat(2e6)); plant(p.ben, "bad777", "{}", "other.json");
  plant(p.ben, "bad888", Buffer.concat([Buffer.alloc(3000, 0xff), Buffer.from(`\n${JSON.stringify(t).length}\n${JSON.stringify(t)}`)]));
  git(p.ben.root, "push", "-q", "origin", "HEAD:refs/mnm/tasks/NOT-ONE", "HEAD:refs/mnm/tasks/bad999");
  const got = await as(p.ann, (r) => R.all(r));
  assert.deepEqual(got.map((x) => x.task.title), ["Good"]);
  await assert.rejects(as(p.ann, (r) => R.read(r, "bad222")), no("none")); await assert.rejects(as(p.ann, (r) => R.read(r, "--x")), no("none")); await assert.rejects(as(p.ann, (r) => R.read(r, "abcdef")), no("none"));
});

test("since: kept while a claim stands still, new with every renewal", async () => {
  const p = people(["ann"]), { id } = await post(p.ann);
  await take(p.ann, id);
  const [a] = await as(p.ann, (r) => R.all(r)), [b] = await as(p.ann, (r) => R.all(r));
  assert.ok(a.since); assert.equal(a.since, b.since);
  await as(p.ann, (r) => R.change(r, id, (t) => T.renew(t, R.me(), {}, Date.now() + 10)));
  assert.ok((await as(p.ann, (r) => R.read(r, id))).since > a.since);
});

test("several remotes: never guessed", async () => {
  const p = people(["ann"]), { root } = p.ann;
  git(root, "remote", "add", "public", "https://user:geheim@example.com/x.git");
  await assert.rejects(as(p.ann, (r) => R.all(r)), (e) => /tasks use/.test(e.message) && /public/.test(e.message) && !/geheim/.test(e.message));
  await assert.rejects(R.useRemote(root, "nope"), no("remote"));
  await R.useRemote(root, "origin");
  assert.deepEqual(await as(p.ann, (r) => R.all(r)), []);
  git(root, "remote", "remove", "origin");
  await assert.rejects(as(p.ann, (r) => R.all(r)), no("remote", /isn't there any more/), "the one that is left may be the public one");
});

test("the room: one of two sets it up, and a bad one is none", async () => {
  const p = people(["ann", "ben"]), at = Date.now() + 1200;
  const got = await Promise.all([p.ann, p.ben].map((w) => apart(w, at, `await go(); let mine = false; const r = await R.changeRoom(root, (now) => { mine = !now; return now ?? { chat: "discord", server: "1", serverName: "S", room: null, making: { by: R.me(), until: new Date(Date.now() + 180000).toISOString() } }; }); return { mine, by: r.making.by.name };`)));
  assert.deepEqual(got.map((g) => g.v?.mine).sort(), [false, true], JSON.stringify(got)); assert.equal(got[0].v.by, got[1].v.by);
  const done = await as(p.ann, (r) => R.changeRoom(r, (x) => ({ ...x, room: "2", url: "https://discord.com/channels/1/2", making: null, bots: [R.me().id, R.me().id, "x"] })));
  assert.deepEqual(await as(p.ben, (r) => R.room(r)), done); assert.equal(done.bots.length, 1); assert.equal(done.url, "https://discord.com/channels/1/2");
  await as(p.ben, (r) => R.changeRoom(r, (x) => ({ ...x, url: "https://evil.example/discord.com/" })));
  assert.equal((await as(p.ann, (r) => R.room(r))).url, "");
  assert.equal(await as(p.ben, (r) => R.changeRoom(r, () => null)), null); assert.equal(await as(p.ann, (r) => R.room(r)), null);
});

test("the project's mark is the same however its address is written", async () => {
  const p = people(["ann"]), of = (url) => { git(p.ann.root, "remote", "set-url", "origin", url); return R.marker(p.ann.root); }, want = await of("https://github.com/Some/Thing.git");
  for (const url of ["git@github.com:some/thing.git", "ssh://git@github.com:22/some/thing", "https://me:key@github.com/some/thing/"]) assert.equal(await of(url), want, url);
  assert.notEqual(await of("https://github.com/some/other"), want);
});

test("the command line: post, board, take, inbox, and approving is for a person", async () => {
  const p = people(["ann", "ben"]), lines = [], log = console.log;
  const cli = (who, ...a) => as(who, async (r) => { lines.length = 0; console.log = (x) => lines.push(x); try { await tasks([...a, "--project", r], { byUser: a[0] === "post" }); } finally { console.log = log; } return lines.join("\n"); });
  const id = /POSTED (\w+)/.exec(await cli(p.ann, "post", "Fix the door", "--files", "src/,a.js", "--check", "node a.js", "--deadline", "2d"))[1];
  assert.match(await cli(p.ann), new RegExp(`${id}  Fix the door\\n +now: free\\n +next: somebody takes it. Waiting on: whoever takes it. Wanted by`));
  assert.match(await cli(p.ben, "take", id, "--for", "30m", "--why", "I know doors"), /TAKEN[^]*in 30 min[^]*src\/, a.js[^]*--claim 1/);
  assert.match(await cli(p.ann), /ben has it until .*I know doors[^]*Waiting on: ben/);
  await cli(p.ben, "ask", id, "Which door?");
  assert.match(await cli(p.ann, "inbox", "--ack"), /ben took[^]*ben asked: Which door/); assert.equal(await cli(p.ann, "inbox"), "Nothing new.");
  await cli(p.ann, "answer", id, "The red one"); assert.match(await cli(p.ben, "show", id), /ann: The red one/);
  await assert.rejects(cli(p.ann, "take", id), no("taken")); await assert.rejects(cli(p.ben, "stop", id), no("not yours"));
  await assert.rejects(cli(p.ann, "approve", id), /Only the user approves/); await assert.rejects(cli(p.ann, "shwo"), /There is no/); await assert.rejects(cli(p.ann, "take", id, "--fro", "3"), /no option --fro/);
});

test("without a name in git nobody is called like everybody else", () => as({ home: fs.mkdtempSync(path.join(tmp, "nameless-")) }, () => {
  const before = { ...process.env };
  Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(tmp, "none"), GIT_CONFIG_SYSTEM: path.join(tmp, "none"), GIT_CEILING_DIRECTORIES: process.cwd() });
  try {
    const me = R.me();
    if (!R.hasName(me)) assert.equal(me.name, `Person ${me.id.slice(0, 4)}`);
    assert.equal(R.hasName(R.setMe("Ann")), true);
    assert.equal(R.me().name, "Ann");
  } finally { process.env = before; }
}));

test("the command line: a yes is for the commit that was shown, and a key for good is a choice of its own", async () => {
  const p = people(["ann", "ben"]), lines = [], log = console.log, code = process.exitCode;
  const cli = (who, person, ...a) => as(who, async (r) => { lines.length = 0; console.log = (x) => lines.push(x); try { await tasks([...a, "--project", r], { byUser: person }); } finally { console.log = log; process.exitCode = code; } return lines.join("\n"); });
  const { id } = await post(p.ann, { check: "node a.js" });
  await take(p.ben, id); fs.writeFileSync(path.join(p.ben.root, "a.js"), "2\n"); git(p.ben.root, "commit", "-qam", "w"); await cli(p.ben, true, "done", id);
  const at = (await as(p.ann, (r) => R.read(r, id))).task.result.commit.slice(0, 16), key = /key: ([\w-]+)/.exec(await cli(p.ben, false, "name"))[1];
  await assert.rejects(cli(p.ann, false, "check", id, "--yes", at), /Only the user can agree/);
  assert.match(await cli(p.ann, true, "check", id), new RegExp(`code of commit ${at}[^]*this work alone: .* --yes ${at}`)); assert.doesNotMatch(await cli(p.ann, true, "check", id, "--yes"), /PASSED/);
  await assert.rejects(cli(p.ann, true, "check", id, "--yes", "0".repeat(16)), new RegExp(`commit ${at} now`));
  await assert.rejects(cli(p.ann, false, "check", id, "--always"), /Only the user decides/);
  const shown = await cli(p.ann, true, "check", id, "--always"); assert.match(shown, /claims to be from ben/); assert.ok(shown.includes(key)); assert.doesNotMatch(shown, /PASSED/);
  await assert.rejects(cli(p.ann, true, "check", id, "--always", "0000-0000-0000-0000-0000"), /Nothing was trusted/);
  assert.match(await cli(p.ann, true, "check", id, "--yes", at), /^PASSED/);
});
