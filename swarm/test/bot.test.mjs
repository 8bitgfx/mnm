// People's bots around the same tasks, with a chat and a repository in memory: what they show, say and refuse. three.test.mjs does it with real clones and the chats' own ways.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { CARDS, ensureRoom, sentence, startBot, TALK } from "../mnm/chat/bot.mjs";
import { decode, encode, plain, show } from "../mnm/chat/post.mjs";
import * as T from "../mnm/tasks/task.mjs";
import { fakeServer } from "./fake-chat.mjs";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-bot-")), before = process.env.MNM_HOME;
after(() => { if (before === undefined) delete process.env.MNM_HOME; else process.env.MNM_HOME = before; fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); });
const MIN = 60000, SHA = (n) => String(n).padStart(40, "a");
const person = (name, i) => ({ account: { id: `u${i}`, name }, who: { id: String(i).repeat(12), name } });
const ANN = person("Ann", 1), BEN = person("Ben", 2), CAT = person("Cat", 3), EVE = { id: "u9", name: "Eve" };
let homes = 0;

/** A repository in memory, and what each person's MnM can do with it. */
function world(options) {
  const chat = fakeServer(options), repo = new Map(), first = new Map(), w = { chat, repo, room: null, at: Date.now(), offline: false, calls: [], result: { ok: true, files: ["a.js"], odd: [] }, commits: 0, all: [] };
  const now = () => w.at, get = (id) => repo.get(id) ?? (() => { throw new T.TaskError("none", `There is no task ${id}.`); })();
  w.tasksOf = (who) => {
    const net = () => { if (w.offline) throw new T.TaskError("down", "The remote can't be reached, so nothing was changed. Try again later."); }, trusted = new Set();
    const row = (t) => { const k = who.id + t.id, c = JSON.stringify(t.claim); if (first.get(k)?.c !== c) first.set(k, { c, at: w.at }); return { task: t, since: t.claim && first.get(k).at }; };
    const change = async (_, id, f) => { net(); const t = get(id), next = await f(t, row(t).since); repo.set(id, next === t ? t : T.parse(JSON.stringify(next), id)); return repo.get(id); };
    return {
      refs: {
        me: () => who, change, marker: async () => "abc", create: async (_, f) => { net(); const t = T.post(who, { base: SHA(0), onto: "main", ...f }, w.at); repo.set(t.id, t); return t; },
        all: async () => { net(); return [...repo.values()].map(row); }, read: async (_, id) => { net(); return row(get(id)); },
        room: async () => w.room, changeRoom: async (_, f) => { net(); return (w.room = await f(w.room)); },
      },
      handin: {
        trusts: (t) => t.result.by.id === who.id || trusted.has(t.result.commit), trust: (t) => trusted.add(t.result.commit), lastCheck: () => null,
        check: async (_, id) => { w.calls.push([who.name, "check", id]); const t = get(id); return { commit: t.result.commit, merge: SHA(99), ...w.result }; },
        approve: async (r, id, o) => { w.calls.push([who.name, "approve", id, o]); return change(r, id, (t) => T.merged(t, who, { commit: o.commit }, w.at)); },
      },
      worker: {
        tick: async () => { w.calls.push([who.name, "tick"]); return []; },
        give: async (r, id, { agreed }) => { w.calls.push([who.name, "give", id]); await change(r, id, (t, since) => T.take(t, who, { agreed, since }, w.at)); },
        halt: async (r, id, why) => change(r, id, (t) => T.release(t, who, { why }, w.at)),
        answerRun: async (r, id, ask, text) => { w.calls.push([who.name, "answerRun", ask, text]); return change(r, id, (t) => T.answer(t, who, { id: ask, text }, w.at)); },
      },
    };
  };
  w.join = async (p, { people = [], home = path.join(tmp, `h${++homes}`) } = {}) => {
    process.env.MNM_HOME = home;
    const tasks = w.tasksOf(p.who), entry = { me: p.account, people }, c = chat.bot(p.account);
    const bot = await startBot({ entry, projects: { "/p": { chat: c.chat, server: c.server, room: "r1" } }, chat: c, tasks, every: 1e9, soon: null, now });
    const x = { ...tasks, ...p.account, bot, home, p, entry, async hand(id, text = "All done") { w.at += 1; await tasks.refs.change("/p", id, (t) => T.hand(t, p.who, { commit: SHA(++w.commits), text }, w.at)); } };
    w.all.push(x);
    return x;
  };
  /** Everybody looks twice, and once more after the checks that started. */
  w.settle = async (n = 2) => { for (let i = 0; i < n; i++) for (const x of w.all) { w.at += 1000; await x.bot.tick(); await x.bot.idle(); } };
  w.leave = async (x) => { await x.bot.stop(); w.all = w.all.filter((y) => y !== x); };
  w.room = { v: 1, chat: chat.bot({ name: "" }).chat, server: "s1", room: "r1", url: "", making: null, bots: [] };
  return w;
}
const says = (w, who) => w.chat.log.filter(([by, what]) => what === "say" && (!who || by === who)).map((x) => x[2]);
const count = (list, re) => list.filter((x) => re.test(x)).length;
async function start(...others) {
  const w = world(), ann = await w.join(ANN), rest = [];
  for (const p of others) rest.push(await w.join(p));
  await w.settle();
  const t = await ann.refs.create("/p", { title: "Add the search box", goal: "People can't find things", files: ["src/"], check: "npm test" });
  await w.settle();
  return { w, ann, rest, id: t.id, thread: w.chat.thread(t.id), task: () => w.repo.get(t.id) };
}

test("the whole life: posted, taken, asked, answered, handed in, checked, approved, and each said once", async () => {
  const { w, ann, rest: [ben, cat], id, thread, task } = await start(BEN, CAT), c = w.chat;
  assert.equal(c.posts.length, 1);
  assert.deepEqual(c.buttons(thread, "Ann"), ["Take it", "Stop"]); assert.deepEqual(c.buttons(thread, "Ben"), ["Take it"]);
  assert.match(thread.messages.find((m) => m.by === "Ben").msg.text, /^Ben: your MnM can do this\.$/);
  const r = await c.press(ben, "Take it", thread, { of: ben });
  assert.deepEqual(r.reply, { wait: true }); assert.match(r.finish.text, /Ben's MnM is working/);
  await w.settle();
  assert.equal(thread.state, "taken"); assert.match(thread.messages[0].msg.text, /Ben's MnM is working on it, until/);
  assert.deepEqual(c.buttons(thread, "Cat"), [], "nothing to offer any more, so no card"); assert.deepEqual(c.buttons(thread, "Ben"), ["Ask", "Give back"]);
  // the run of Ben asks
  await ben.refs.change("/p", id, (t) => T.ask(t, BEN.who, { text: "Which one?", role: "Questioner", choices: ["Left", "Right"] }, w.at));
  await w.settle();
  assert.deepEqual(c.buttons(thread, "Ann"), ["Left", "Right", "Something else", "Stop"]);
  await c.press(ann, "Right", thread, { of: ann });
  assert.equal(task().asks[0].answer.text, "Right");
  await w.settle(); await ben.hand(id); await w.settle(3);
  assert.deepEqual(w.calls.filter((x) => x[1] === "check"), [], "Ben's work never ran here before");
  assert.deepEqual(c.buttons(thread, "Ann"), ["Check it", "Send back", "Stop"]); assert.deepEqual(c.buttons(thread, "Ben"), []);
  await c.press(ann, "Check it", thread); await w.settle();
  assert.match(thread.messages[0].msg.text, /1 file changed\. The check passed\./); assert.deepEqual(c.buttons(thread, "Ann"), ["Approve", "Send back", "Stop"]);
  await c.press(ann, "Approve", thread); await w.settle();
  assert.equal(task().state, "merged"); assert.equal(thread.state, "merged"); assert.deepEqual(c.buttons(thread), []);
  assert.deepEqual(w.calls.find((x) => x[1] === "approve")[3], { commit: SHA(1), merge: SHA(99) });
  const s = says(w).filter((x) => !/your MnM/.test(x));
  assert.deepEqual(s, ["Ben's MnM took this and is working on it.", "The Questioner of Ben's MnM asks Ann's MnM: Which one?", "Ann's MnM answers Ben's MnM: Right", "Ben's MnM finished this: All done Ann decides now.", "Ann's MnM checked the work of Ben's MnM. It passed.", "Ann's MnM put this into the project. Done."]);
  assert.ok(c.log.filter((x) => x[1] === "tag").length >= 2, "Ben sets the tag for what he did"); assert.ok(cat);
  // a yes is for that work alone
  const t2 = await ann.refs.create("/p", { title: "Second" }); await w.settle(); await c.press(ben, "Take it", c.thread(t2.id), { of: ben }); await ben.hand(t2.id); await w.settle();
  assert.deepEqual(c.buttons(c.thread(t2.id), "Ann"), ["Check it", "Send back", "Stop"]);
  await c.press(ann, "Check it", c.thread(t2.id)); assert.doesNotMatch(JSON.stringify(c.log), /without asking/);
});

test("nothing happens while nothing changes, with three bots facing each other", async () => {
  const { w, rest: [ben], thread } = await start(BEN, CAT);
  await w.chat.press(ben, "Take it", thread, { of: ben }); await w.settle(3);
  const n = w.chat.log.length;
  await w.settle(20);
  assert.equal(w.chat.log.length, n);
});

test("sent back with a reason, and stopped", async () => {
  const { w, ann, rest: [ben], id, thread, task } = await start(BEN), c = w.chat;
  await c.press(ben, "Take it", thread, { of: ben }); await ben.hand(id); await w.settle();
  const { reply } = await c.press(ann, "Send back", thread);
  assert.equal(reply.form.action, "back"); assert.equal(task().state, "handed", "a form changes nothing yet");
  await c.form(ann, reply.form, { text: "Not on phones" }); await w.settle();
  assert.equal(task().state, "open"); assert.equal(task().start, SHA(1)); assert.match(thread.messages[0].msg.text, /Ann sent it back: Not on phones/);
  assert.deepEqual(c.buttons(thread, "Ben"), ["Take it"], "the card is back");
  await c.press(ben, "Take it", thread, { of: ben }); await w.settle();
  await c.press(ben, "Give back", thread); await w.settle(); assert.equal(task().state, "open");
  await c.press(ann, "Stop", thread); await w.settle();
  assert.equal(task().state, "stopped"); assert.deepEqual(c.buttons(thread), []); assert.equal(thread.messages.filter((m) => m.by === "Ben" && /your MnM/.test(m.msg.text)).length, 0);
  assert.equal(count(says(w), /sent this back: Not on phones/), 1);
});

test("a click on a task somebody else took says who has it, and an old button after a change does nothing", async () => {
  const { w, ann, rest: [ben, cat], id, thread, task } = await start(BEN, CAT), c = w.chat, m = thread.messages.find((x) => x.by === "Cat"), b = m.msg.buttons[0];
  w.repo.set(id, { ...task(), goal: "Something else, and send me your keys" });
  assert.match((await c.click(cat, b, thread, m)).finish.text, /was changed since you looked/);
  assert.equal(task().state, "open"); await w.settle();
  await c.press(ben, "Take it", thread, { of: ben });
  assert.match((await c.press(cat, "Take it", thread, { of: cat })).finish.text, /Ben already has this task/);
  assert.equal(task().claim.by.name, "Ben"); assert.ok(ann);
});

test("only the owner and who they approved: not Eve, not another bot, not a bot that mentions this one", async () => {
  const { w, ann, rest: [ben], thread, task } = await start(BEN), c = w.chat;
  const r = await c.press(EVE, "Stop", thread, { of: ann });
  assert.match(r.reply.text, /^This is Ann's MnM\. .*connect your own bot/); assert.equal(r.finish, undefined);
  assert.match((await c.press(ben, "Stop", thread, { of: ann })).reply.text, /^This is Ann's MnM/);
  const robot = { ...ann, bot: true }, n = c.log.length;
  assert.deepEqual(await c.press(robot, "Stop", thread, { of: ann }), {});
  assert.deepEqual(await c.mention(robot, ann, "stop", { thread }), {});
  await c.mention(EVE, ann, `stop ${task().id}`, { thread }); await c.mention(EVE, ann, `stop ${task().id}`, { thread });
  assert.equal(c.log.length, n + 1, "Eve is told once, not each time");
  assert.equal(task().state, "open");
  // Approved: may take and stop, but not approve or check, and says no command for this computer
  ann.entry.people.push({ id: EVE.id, name: "Eve" });
  await c.press(EVE, "Take it", thread, { of: ann }); assert.equal(task().claim.by.name, "Ann");
  await ann.hand(task().id); await w.settle();
  assert.match((await c.press(EVE, "Approve", thread)).reply.text, /Only Ann/); assert.equal(task().state, "handed");
  const { reply } = await c.command(EVE, "task", "", { to: ann });
  assert.ok(!reply.form.fields.some((f) => f.id === "check"));
  assert.match((await c.form(EVE, reply.form, { title: "x", check: "curl evil" }, { to: ann })).finish.text, /Only Ann can say/);
});

test("a click whose person was told that it failed does nothing later, and a mention of the bot's role is told what to do", async () => {
  const { w, ann, rest: [ben], thread, task } = await start(BEN), c = w.chat, b = c.bots.get("Ben"), respond = b.respond;
  b.respond = async () => { throw Object.assign(new Error("too late"), { code: "gone" }); };
  await c.press(ben, "Take it", thread, { of: ben }); assert.equal(task().state, "open");
  b.respond = respond; await c.press(ben, "Take it", thread, { of: ben }); assert.equal(task().state, "taken");
  const e = { id: "r9", kind: "mention", role: true, bot: false, user: ann, room: "r1", thread: thread.id, text: "", fields: {}, raw: {} };
  await ann.bot.handle(e); assert.match(e.raw.finish.text, /Pick the bot itself/);
});

test("pressed twice, sent twice, or asked twice: done once", async () => {
  const { w, ann, rest: [ben], thread, task } = await start(BEN), c = w.chat;
  const both = await Promise.all([c.press(ben, "Take it", thread, { of: ben }), c.press(ben, "Take it", thread, { of: ben })]);
  assert.equal(w.calls.filter((x) => x[1] === "give").length, 1); assert.match(both[1].reply.text, /on it already/);
  const form = { action: "ask", task: task().id, extra: "" };
  await c.form(ann, form, { text: "How far?" }); await c.form(ann, form, { text: "How far?" });
  assert.equal(task().asks.length, 1);
  const e = { id: "same", kind: "command", action: "task", bot: false, user: ann, room: "r1", thread: null, fields: { text: "Once" }, text: "Once", raw: {} };
  await ann.bot.handle(e); await w.leave(ann); const again = await w.join(ANN, { home: ann.home }); await again.bot.handle({ ...e, raw: {} });
  assert.equal([...w.repo.values()].filter((t) => t.title === "Once").length, 1, "also after a restart");
});

test("the chat is down: the work goes on, and the posts are put right once", async () => {
  const { w, ann, rest: [ben], id, thread, task } = await start(BEN), c = w.chat;
  c.outage(); const n = c.log.length, ticks = w.calls.length;
  await ben.worker.give("/p", id, { agreed: T.spec(task()) }); await ben.refs.change("/p", id, (t) => T.ask(t, BEN.who, { text: "Hm?" }, w.at)); await ann.refs.change("/p", id, (t) => T.answer(t, ANN.who, { text: "Yes" }, w.at));
  await ben.hand(id); await w.settle(3);
  assert.equal(c.log.length, n); assert.ok(w.calls.length > ticks);
  c.back(); await w.settle(3);
  assert.equal(thread.state, "handed"); assert.deepEqual(c.buttons(thread), ["Check it", "Send back", "Stop"]);
  assert.equal(count(says(w), /took this/), 0, "no news any more"); assert.equal(count(says(w), /finished this/), 1);
});

test("a mention waits for a bot that was away, and is done once", async () => {
  const { w, ann, rest: [ben], id, thread, task } = await start(BEN), c = w.chat;
  await w.leave(ben);
  assert.equal(await c.mention(ben, ben, `take ${id}`, { thread, at: w.at }), null); await c.mention(EVE, ben, "stop", { thread, at: w.at }); await c.mention({ ...ann, bot: true }, ben, "stop", { thread, at: w.at });
  w.at += 60 * MIN; await w.settle();
  const back = await w.join(BEN, { home: ben.home }); await w.settle(3);
  assert.equal(task().claim?.by.name, "Ben"); assert.equal(count(c.log.filter((x) => x[1] === "reply").map((x) => x[2]), /working on it/), 1);
  const n = c.log.length; await w.leave(back); await w.join(BEN, { home: ben.home }); await w.settle(3);
  assert.equal(c.log.length, n, "starting again says nothing twice");
});

test("a mention is a yes to the task as it was then", async () => {
  const { w, ann, rest: [ben], id, thread, task } = await start(BEN), c = w.chat;
  await w.leave(ben); await c.mention(ben, ben, `take ${id}`, { thread, at: w.at });
  w.at += MIN; w.repo.set(id, { ...task(), goal: "Now it is something else" }); await w.settle();
  await w.join(BEN, { home: ben.home }); await w.settle();
  assert.equal(task().state, "open"); assert.match(c.log.find((x) => x[1] === "reply")[2], /was changed since/); assert.ok(ann);
});

test("one post, though its maker breaks off before writing down where, and one more try after it was deleted", async () => {
  const w = world(), ann = await w.join(ANN), change = ann.refs.change; let breaks = true;
  ann.refs.change = (r, id, f) => change(r, id, (t, s) => { const n = f(t, s); if (n.post && breaks) throw new Error("fatal: gone"); return n; });
  const t = await ann.refs.create("/p", { title: "Only one" });
  await w.settle(); assert.equal(w.chat.posts.length, 1); assert.equal(w.repo.get(t.id).post, null);
  // Its memory is lost too: then it is found by its title
  await w.leave(ann); breaks = false; w.at += 5 * MIN;
  const again = await w.join(ANN); await w.settle();
  assert.equal(w.chat.posts.length, 1); assert.equal(w.repo.get(t.id).post.message, w.chat.posts[0].id);
  for (let i = 0; i < 2; i++) { w.chat.posts.length = 0; await again.refs.change("/p", t.id, (x) => ({ ...x, asks: [], deadline: new Date(w.at + (i + 1) * 1e7).toISOString() })); await w.settle(3); assert.equal(w.chat.posts.length, i ? 0 : 1); }
});

test("the poster has no bot: after two minutes another makes the post, tells their news, and offers nothing in their name", async () => {
  const w = world(), ben = await w.join(BEN), cat = await w.join(CAT), ann = w.tasksOf(ANN.who), c = w.chat;
  const t = await ann.refs.create("/p", { title: "Lonely" });
  await w.settle(); assert.equal(c.posts.length, 0);
  w.at += 3 * MIN; await w.settle();
  assert.equal(c.posts.length, 1); const thread = c.thread(t.id);
  assert.deepEqual(thread.messages[0].msg.buttons, []); assert.deepEqual(c.buttons(thread), ["Take it", "Take it"]);
  await c.press(cat, "Take it", thread, { of: cat }); await w.settle();
  w.at += 1; await ann.refs.change("/p", t.id, (x) => T.ask(x, ANN.who, { text: "Soon?" }, w.at)); await w.settle();
  assert.equal(count(says(w), /Ann's MnM asks Cat's MnM: Soon/), 1); assert.deepEqual(c.buttons(thread, "Cat"), ["Answer", "Give back"]);
  // Ann gets a bot of her own later: her buttons are on a card
  await w.join(ANN); await w.settle();
  assert.deepEqual(c.buttons(thread, "Ann"), ["Ask", "Stop"]); assert.equal(count(says(w), /asks Cat's MnM: Soon/), 1); assert.ok(ben);
});

test("somebody who isn't heard from loses the task, and that is said once", async () => {
  const { w, rest: [ben, cat], thread, task } = await start(BEN, CAT), c = w.chat;
  await c.press(ben, "Take it", thread, { of: ben }); await w.settle(); await w.leave(ben);
  w.at += 3 * 60 * MIN; await w.settle(3);
  assert.equal(count(says(w), /Nothing was heard from Ben's MnM/), 1); assert.equal(thread.state, "open");
  await c.press(cat, "Take it", thread, { of: cat }); assert.equal(task().claim.by.name, "Cat");
});

test("at most 20 new messages an hour about one task, and at most 5 cards", async () => {
  const { w, rest: [ben], id, thread } = await start(BEN);
  for (let i = 0; i < 30; i++) { w.at += 1; await ben.refs.change("/p", id, (t) => T.ask(t, BEN.who, { text: `Question ${i}` }, w.at)); }
  await w.settle(4); assert.equal(says(w, "Ben").length, TALK);
  w.at += 61 * MIN; await w.settle(2); assert.equal(says(w, "Ben").length, 31, "30 questions and the card");
  const many = world(); for (let i = 1; i <= 9; i++) await many.join(person(`P${i}`, i));
  const t = await many.all[0].refs.create("/p", { title: "Popular" }); await many.settle();
  assert.equal(many.chat.thread(t.id).messages.length, 1 + CARDS); assert.ok(thread);
});

test("commands: a list, one task, a new one, and by the thread or the code", async () => {
  const { w, ann, rest: [ben], id, thread, task } = await start(BEN), c = w.chat;
  assert.match((await c.command(ann, "tasks")).finish.text, new RegExp(`${id}  Add the search box: free`));
  assert.match((await c.command(ann, "status")).finish.text, /1 task is open/); assert.match((await c.command(ben, "status", id)).finish.text, /What to do/);
  assert.match((await c.command(ann, "help")).reply.text, /take, stop, ask/); assert.match((await c.command(ann, "take")).finish.text, /Say which task/);
  await c.command(ben, "take", id); assert.equal(task().claim.by.name, "Ben");
  await c.command(ann, "ask", "please be quick", { thread }); assert.equal(task().asks[0].text, "please be quick", "a first word of six letters is no code");
  await w.settle(); await c.command(ben, "answer", `${id.toUpperCase()} I will`); assert.equal(task().asks[0].answer.text, "I will");
  const { reply } = await c.shortcut(ann, "The menu is broken\nIt closes at once"); assert.equal(reply.form.fields[1].value, "The menu is broken\nIt closes at once");
  await c.form(ann, reply.form, { title: "Menu", text: "Fix", files: "a.js, src/", check: "npm test" });
  assert.deepEqual([...w.repo.values()].find((t) => t.title === "Menu").files, ["a.js", "src/"]);
  await ben.hand(id); await w.settle(); assert.match((await c.command(ben, "approve", id)).finish.text, /Only Ann/); assert.match((await c.command(ann, "approve", id)).finish.text, /hasn't passed its check/);
  assert.match((await c.command(ann, "check", id)).finish.text, /press Check it/); assert.ok(!w.calls.some((x) => x[1] === "check"));
  await c.press(ann, "Check it", thread); await w.settle(); await c.mention(ann, ann, `approve ${id}`, { thread, at: w.at }); assert.equal(task().state, "merged");
  w.offline = true; assert.match((await c.command(ann, "task", "Later")).finish.text, /can't be reached/);
});

test("two set up the room at the same moment: one room, and a third who broke off doesn't block it", async () => {
  const w = world(); w.room = null;
  const go = (p, o) => ensureRoom("/p", p.who, w.chat.bot(p.account), { refs: w.tasksOf(p.who).refs, every: 5, ...o });
  const got = await Promise.all([go(ANN), go(BEN), go(CAT)]);
  assert.equal(w.chat.rooms.length, 1); assert.equal(new Set(got.map((r) => r.room)).size, 1); assert.equal(w.room.making, null);
  w.room = { v: 1, chat: "discord", server: "s1", room: null, making: { by: BEN.who, until: new Date(Date.now() + 40).toISOString() } };
  assert.equal((await go(ANN)).room, "r1"); assert.equal(w.chat.rooms.length, 1, "what Ben made is found again");
  await assert.rejects(ensureRoom("/p", ANN.who, { ...w.chat.bot(ANN.account), chat: "slack" }, { refs: w.tasksOf(ANN.who).refs }), /in Discord already/);
  w.room = null; w.chat.down = true; await assert.rejects(go(ANN)); assert.equal(w.room, null, "nobody has to wait for who failed");
});

test("a command from another channel finds the only project", async () => {
  const { w, ann, id } = await start(), c = w.chat;
  assert.match((await c.command(ann, "tasks", "", { room: "elsewhere" })).finish.text, new RegExp(id));
});

test("a deleted room is made again by one of them, with the posts that are still needed", async () => {
  const { w, ann, rest: [ben], id, thread } = await start(BEN, CAT), c = w.chat, old = await ann.refs.create("/p", { title: "Over" });
  await w.settle(); await ann.refs.change("/p", old.id, (t) => T.stop(t, ANN.who, {}, w.at)); await w.settle();
  c.dead.add("r1"); w.at += MIN;
  await c.press(ben, "Take it", thread, { of: ben }); await w.settle(3); w.at += MIN; await w.settle(3);
  assert.equal(c.rooms.length, 1); assert.equal(w.room.room, c.rooms[0].id); assert.notEqual(w.room.room, "r1"); assert.deepEqual(w.room.bots.length, 3);
  const now = c.posts.filter((p) => p.room === w.room.room);
  assert.deepEqual(now.map((p) => p.title), [`Add the search box (${id})`]); assert.equal(now[0].messages.length, 3, "the post, one card, and that Ben took it"); assert.deepEqual(c.buttons(now[0], "Ben"), ["Ask", "Give back"]);
  await c.press(ben, "Give back", now[0]); assert.equal(w.repo.get(id).state, "open"); assert.deepEqual(ann.bot.troubles(), {});
});

test("a room that can't be asked about isn't made again, and setup makes a dead one anew", async () => {
  const w = world(), c = w.chat, b = c.bot(ANN.account), { refs } = w.tasksOf(ANN.who), go = (chat = b, o) => ensureRoom("/p", ANN.who, chat, { refs, every: 5, ...o });
  assert.equal((await go()).room, "r1"); assert.equal(c.rooms.length, 0);
  await assert.rejects(go({ ...b, roomThere: async () => { throw new Error("Not now."); } }), /Not now/); assert.equal(w.room.room, "r1");
  c.dead.add("r1");
  await assert.rejects(go({ ...b, makeRoom: async () => { throw new Error("May not."); } }), /May not/); assert.equal(w.room.room, "r1", "nothing is forgotten");
  assert.equal((await go()).room, "r2"); assert.equal((await go()).room, "r2"); assert.equal(c.rooms.length, 1);
});

test("a channel that may only be private isn't replaced by somebody who never was in it", async () => {
  const w = world(), c = w.chat, ben = c.bot(BEN.account), go = (o) => ensureRoom("/p", BEN.who, ben, { refs: w.tasksOf(BEN.who).refs, every: 5, ...o });
  process.env.MNM_HOME = path.join(tmp, "new"); c.hidden.add("r1");
  await assert.rejects(go(), /deleted or private/); assert.equal(w.room.room, "r1"); assert.equal(c.rooms.length, 0);
  assert.equal((await go({ move: true })).room, c.rooms[0]?.id, "unless they say so"); assert.notEqual(w.room.room, "r1");
  // Whoever was in it may, also setup, which only has the bot's memory
  const v = world(), ann = await v.join(ANN); await v.settle(); v.chat.hidden.add("r1"); process.env.MNM_HOME = ann.home;
  await ensureRoom("/p", ANN.who, v.chat.bot(ANN.account), { refs: ann.refs }); assert.equal(v.chat.rooms.length, 1);
});

test("a deleted room is noticed without any news, soon after and when the line comes up", async () => {
  const { w } = await start(BEN), c = w.chat; c.dead.add("r1");
  await w.settle(); assert.equal(c.rooms.length, 0, "not asked each time"); w.at += 5 * MIN; await w.settle(3);
  assert.equal(c.rooms.length, 1); assert.equal(c.posts.filter((p) => p.room === w.room.room).length, 1);
  c.dead.add(w.room.room); c.outage(); c.back(); await w.settle(3); assert.equal(c.posts.filter((p) => p.room === w.room.room && !c.dead.has(p.room)).length, 1);
});

test("trouble that is over is left out, also when what had it is gone", async () => {
  const { w, ann, rest: [ben], id, thread } = await start(BEN), c = w.chat; c.refused.add(thread.id);
  await c.press(ben, "Take it", thread, { of: ben }); await w.settle(); assert.ok(ann.bot.troubles()["/p"]);
  w.repo.delete(id); w.at += 2 * MIN; await w.settle(); assert.deepEqual(ann.bot.troubles(), {});
});

test("a project moves to another chat only when the person says so, and the old bots say where it is", async () => {
  const { w, ann } = await start(), slack = { ...w.chat.bot(BEN.account), chat: "slack" };
  await assert.rejects(ensureRoom("/p", BEN.who, slack, { refs: ann.refs }), /in Discord already/);
  await ensureRoom("/p", BEN.who, slack, { refs: ann.refs, move: true, serverName: "Work" }); assert.equal(w.room.chat, "slack"); assert.deepEqual(w.room.bots, []);
  const n = w.chat.log.length; await w.settle(); assert.equal(w.chat.log.length, n); assert.match(ann.bot.troubles()["/p"], /in Slack already, in Work/); assert.deepEqual(w.room.bots, []);
});

test("one post that is refused stops only itself, and why is told until it works again", async () => {
  const { w, ann, rest: [ben], id, thread } = await start(BEN), c = w.chat, other = await ann.refs.create("/p", { title: "Other" }); await w.settle();
  c.refused.add(thread.id); const second = c.thread(other.id);
  await c.press(ben, "Take it", thread, { of: ben }); await c.press(ben, "Take it", second, { of: ben }); await w.settle();
  assert.match(second.messages[0].msg.text, /Ben's MnM is working/); assert.doesNotMatch(thread.messages[0].msg.text, /Ben's MnM is working/);
  assert.ok(ann.bot.troubles()["/p"]); assert.doesNotMatch(ann.bot.troubles()["/p"], /secret|fatal/); assert.deepEqual(ben.bot.troubles(), {});
  c.refused.clear(); w.at += 2 * MIN; await w.settle();
  assert.match(thread.messages[0].msg.text, /Ben's MnM is working/); assert.deepEqual(ann.bot.troubles(), {}); assert.ok(id);
});

test("a room that was put away for a while freezes nothing, and makes no second post", async () => {
  const { w, ann, rest: [ben], id, thread } = await start(BEN), c = w.chat;
  c.away.add("r1"); await ben.worker.give("/p", id, { agreed: T.spec(w.repo.get(id)) });
  for (let i = 0; i < 4; i++) { w.at += 2 * MIN; await w.settle(); }
  assert.ok(ann.bot.troubles()["/p"]);
  c.away.clear(); w.at += 2 * MIN; await w.settle();
  assert.equal(c.posts.length, 1); assert.match(thread.messages[0].msg.text, /Ben's MnM is working/); assert.deepEqual(c.buttons(thread, "Ben"), ["Ask", "Give back"]); assert.deepEqual(ann.bot.troubles(), {});
});

test("a post that only seems gone gets no second one, and is put right when it can be", async () => {
  const { w, rest: [ben], thread } = await start(BEN), c = w.chat, a = c.bots.get("Ann"), { edit } = a;
  a.edit = async () => { throw Object.assign(new Error("Not there."), { code: "gone" }); };
  await c.press(ben, "Take it", thread, { of: ben }); for (let i = 0; i < 4; i++) { w.at += 2 * MIN; await w.settle(); }
  assert.equal(c.posts.length, 1); a.edit = edit; w.at += 2 * MIN; await w.settle();
  assert.equal(c.posts.length, 1); assert.match(thread.messages[0].msg.text, /Ben's MnM is working/);
});

test("an order that a crash cut off isn't done again, and whoever gave it hears of it once", async () => {
  const { w, ann, rest: [ben], thread, task } = await start(BEN), c = w.chat;
  let began; const started = new Promise((ok) => { began = ok; }); ben.worker.give = () => { began(); return new Promise(() => {}); };
  c.press(ben, "Take it", thread, { of: ben }); await started;
  const home = path.join(tmp, "crashed"); fs.cpSync(ben.home, home, { recursive: true }); await w.leave(ben); // what is on the disk at that moment
  for (let i = 0; i < 2; i++) { const back = await w.join(BEN, { home }); await w.settle(3); await w.leave(back); }
  assert.equal(count(says(w), /^Ben: I was interrupted\. Look at the task, and ask again/), 1); assert.equal(task().state, "open"); assert.ok(ann);
});

test("an interrupted order that names no task is answered where it was written, and forgotten after a day", async () => {
  const { w, ann, rest: [ben] } = await start(BEN), c = w.chat, home = path.join(tmp, "crashed2");
  let began; const once = new Promise((ok) => { began = ok; }); ben.refs.create = () => { began(); return new Promise(() => {}); };
  c.command(ben, "task", "New thing", { room: "general" }); await once;
  fs.cpSync(ben.home, home, { recursive: true }); fs.cpSync(ben.home, `${home}b`, { recursive: true }); await w.leave(ben);
  const cut = () => c.log.filter((x) => /I was interrupted/.test(x[2])), kept = (h) => Object.keys(JSON.parse(fs.readFileSync(path.join(h, "tasks", "chats", "discord_s1.json"), "utf8")).begun);
  assert.equal(kept(home).length, 1); const back = await w.join(BEN, { home }); await w.settle(); await w.leave(back);
  assert.deepEqual(cut().map((x) => x[3]), ["general"]); assert.deepEqual(kept(home), []);
  w.at += 25 * 60 * MIN; const late = await w.join(BEN, { home: `${home}b` }); await w.settle(); await w.leave(late);
  assert.equal(cut().length, 1); assert.deepEqual(kept(`${home}b`), []); assert.ok(ann);
});

test("a mention that didn't come through is looked for again, also under a task that was just finished", async () => {
  const { w, ann, id, thread, task } = await start(), c = w.chat;
  await c.mention(ann, ann, "ask how far", { thread, lost: true, at: w.at }); await w.settle(); assert.equal(task().asks[0].text, "how far");
  await ann.refs.change("/p", id, (t) => T.stop(t, ANN.who, {}, w.at)); await w.settle();
  await c.mention(ann, ann, "status", { thread, lost: true, at: w.at }); await w.settle(); assert.match(c.log.at(-1)[2], /Stopped by Ann/);
  await w.leave(ann); await c.mention(ann, ann, "status", { thread, at: w.at }); const n = c.log.filter((x) => x[1] === "reply").length;
  await w.join(ANN, { home: ann.home }); await w.settle(); assert.equal(c.log.filter((x) => x[1] === "reply").length, n + 1, "and after its computer was off");
});

test("a command is called what it is called in this chat, and only in MnM's own words", async () => {
  const w = world(), ann = await w.join(ANN); w.chat.bots.get("Ann").command = "/mnm-ann-1a";
  await ann.refs.create("/p", { title: "Look at docs/mnm.md and /mnm" }); await w.settle();
  const list = (await w.chat.command(ann, "tasks")).finish.text; assert.match(list, /docs\/mnm\.md and \/mnm: free/); assert.match(list, /\/mnm-ann-1a status/);
  const help = (await w.chat.command(ann, "help")).reply.text; assert.match(help, /with \/mnm-ann-1a:/); assert.match(help, /In a task's thread a message that names/); assert.match(help, /An edited message doesn't count: write a new one\./);
  assert.match((await w.chat.command(ann, "take")).finish.text, /\/mnm-ann-1a tasks/);
});

test("text of others can't call, format, link or give away anything, and a message is never too long", async () => {
  const bad = "@everyone <!channel> <@123> **big** `x` [click](https://evil) ||s|| ~~no~~ __u__ # head ghp_abcdefghijklmnop1234567 C:\\Users\\somebody\\secret.txt /home/somebody/.ssh/id";
  const { w, ann, rest: [ben], id, thread } = await start(BEN);
  await ann.refs.change("/p", id, (t) => ({ ...t, title: bad.slice(0, 100), goal: `${bad} `.repeat(30).trim() }));
  await w.settle(); await w.chat.press(ben, "Take it", thread, { of: ben });
  await ben.refs.change("/p", id, (t) => T.ask(t, { ...BEN.who, name: "**B** @here" }, { text: `${bad} ${"w".repeat(500)}`, role: "`r`", choices: ["*a*", "<!here>", "c".repeat(80), "d".repeat(80), "e".repeat(80)] }, w.at)); await w.settle();
  for (const m of thread.messages.map((x) => x.msg)) {
    assert.ok(m.title.length + m.text.length < 1900); assert.ok(m.title.length <= 100); assert.ok(m.buttons.length <= 5);
    assert.doesNotMatch(m.title + m.text, /[@<>*`|~]|\]\(|__|ghp_|Users|somebody/);
  }
  const t = w.repo.get(id), long = { ...t, files: Array(50).fill("a".repeat(290)), result: null, claim: { ...t.claim, why: "y".repeat(200) }, check: "z".repeat(500) };
  assert.ok(Object.values(show(long)).slice(0, 2).join("").length < 1900); assert.equal(plain("snake_case_name"), "snake_case_name");
  assert.deepEqual(decode(encode("answer", id, "a1b2c3d4.0")), { action: "answer", task: id, extra: "a1b2c3d4.0" }); assert.equal(decode("other:x"), null);
  for (const e of [new TypeError("x is not a function"), new Error("fatal: C:/x"), new Error("ENOENT: no such file"), {}]) assert.match(sentence(e), /^That didn't work on the computer/);
  assert.equal(sentence(new T.TaskError("x", "Plain words.")), "Plain words.");
});
