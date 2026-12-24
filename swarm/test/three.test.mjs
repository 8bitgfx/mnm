// Three people with a clone, a home and a bot each, in one Discord and in one Slack. The repository, the bots and the way to the chat are real; the chats are stand-ins, and no AI runs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, test } from "node:test";
import { ensureRoom, startBot } from "../mnm/chat/bot.mjs";
import { discordBot } from "../mnm/chat/gateway.mjs";
import { commandOf, manifest } from "../mnm/chat/slack.mjs";
import { slackApp } from "../mnm/chat/socket.mjs";
import * as handin from "../mnm/tasks/handin.mjs";
import * as refs from "../mnm/tasks/refs.mjs";
import { answer, ask, release, take } from "../mnm/tasks/task.mjs";
import { fakeDiscord } from "./fake-discord.mjs";
import { fakeSlack } from "./fake-slack.mjs";
import { git, put, repo, tmp } from "./repos.mjs";

const before = process.env.MNM_HOME, over = [];
after(async () => {
  for (const f of over.reverse()) await f();
  if (before === undefined) delete process.env.MNM_HOME; else process.env.MNM_HOME = before;
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
});
const until = async (f, what) => { for (let i = 0; i < 500; i++) { if (await f()) return; await new Promise((r) => { setTimeout(r, 10); }); } assert.fail(`${what} never came`); };
const quick = { first: 20, most: 60, steady: 30000, patience: 2000 };

/** What the test does with each chat: a bot, a click of `user` on a button of `bot`, a message that mentions a bot, and what is to be seen. */
const CHATS = {
  async discord() {
    const d = await fakeDiscord(), server = d.server(), NUMBER = { Ann: "900000000000000001", Ben: "900000000000000002", Cat: "900000000000000003", Eve: "900000000000000009" };
    over.push(() => d.close());
    const user = (name, bot) => (bot ? bot.app.bot : { id: NUMBER[name], username: name.toLowerCase(), global_name: name });
    const buttons = (m) => m.components.flatMap((r) => r.components.map((b) => b.label));
    return {
      kind: "discord",
      member(name) { const app = d.app({ name: `${name}s MnM`, owner: user(name) }); d.join(app, server); return { app, me: { id: NUMBER[name], name }, open: () => discordBot({ token: app.token, server, me: { id: NUMBER[name], name }, base: d.base, pause: quick, most: 5000 }) }; },
      drop: (room) => d.drop(room), rooms: () => [...d.channels.values()].filter((c) => c.type === 15), posts: (room) => d.posts(room).map((c) => c.id),
      messages: (room, thread) => d.messages(thread).map((m) => ({ by: m.author.id, text: m.content, buttons: buttons(m), m })), botId: (x) => x.app.bot.id,
      click: (m, label, name, bot) => d.press(m.m, label, user(name, bot)),
      write: (room, thread, name, to, text, bot) => d.write(thread, `${d.at(to.app)} ${text}`, { user: user(name, bot) }),
      state: (room, thread) => d.tags(thread)[0],
    };
  },
  async slack() {
    const s = await fakeSlack(), people = new Map(), who = (name) => people.get(name) ?? people.set(name, s.person(name)).get(name);
    over.push(() => s.close());
    const list = (room, thread) => s.channels.find((c) => c.id === room).messages.filter((m) => !m.subtype && (thread ? m.ts === thread || m.thread_ts === thread : !m.thread_ts || m.thread_ts === m.ts));
    const buttons = (m) => (m.blocks ?? []).flatMap((b) => b.elements ?? []).filter((e) => e.type === "button").map((e) => e.text.text);
    return {
      kind: "slack",
      member(name) { const p = who(name), app = s.app(p, manifest({ name: `${name}'s MnM` })), me = { id: p.id, name }; return { app, me, open: () => Object.assign(slackApp({ botToken: app.botToken, appToken: app.appToken, server: s.team, me, base: s.base, pause: quick, patience: 3000 }), { command: commandOf(name) }) }; },
      rooms: () => s.channels.filter((c) => /mnm:/.test(`${c.topic} ${c.purpose}`)), posts: (room) => list(room).filter((m) => m.bot_id).map((m) => m.ts),
      messages: (room, thread) => list(room, thread).map((m) => ({ by: m.user, text: `${m.text ?? ""}\n${JSON.stringify(m.blocks ?? "")}`, buttons: buttons(m), ref: { room, thread, message: m.ts } })), botId: (x) => x.app.user,
      click: (m, label, name, bot) => s.press(bot ? { id: bot.app.user } : who(name), m.ref, label),
      write: (room, thread, name, to, text, bot) => s.say(bot ? { id: bot.app.user } : who(name), room, `<@${to.app.user}> ${text}`, { thread, ...(bot && { bot_id: "B0OTHER" }) }),
      state: (room, thread) => ["Merged", "Stopped", "Handed in", "Taken", "Open"].find((x) => JSON.stringify(list(room, thread)[0]).includes(x)),
    };
  },
};

let n = 0;
async function world(kind) {
  const chat = await CHATS[kind](), first = repo({ "a.js": "export const a = 1;\n", "check.mjs": "import fs from 'node:fs'; if (!fs.readFileSync('a.js', 'utf8').includes('2')) process.exit(1);\n" }), hub = path.join(tmp, `three${++n}.git`);
  git(tmp, "clone", "-q", "--bare", first, hub);
  const w = { chat, hub, shift: 0, room: null, people: [] };
  w.as = async (p, f) => { process.env.MNM_HOME = p.home; return f(p); };
  w.join = async (name) => {
    const root = path.join(tmp, `${name}${n}`), p = { name, root, home: path.join(tmp, `home-${name}${n}`), took: 0, ...chat.member(name) };
    git(tmp, "clone", "-q", hub, root);
    for (const [k, v] of [["user.name", name], ["user.email", "t@t"], ["core.autocrlf", "false"]]) git(root, "config", k, v);
    p.who = await w.as(p, () => refs.setMe(name));
    // Several look at the same moment in some tests, and all are in this one program.
    p.refs = { ...refs, me: () => p.who };
    p.worker = {
      tick: async () => [], give: async (r, id, { agreed }) => { const t = await refs.change(r, id, (x, since) => take(x, p.who, { agreed, since })); p.took++; return t; },
      halt: (r, id, why) => refs.change(r, id, (x) => release(x, p.who, { why })), answerRun: (r, id, q, text) => refs.change(r, id, (x) => answer(x, p.who, { id: q, text })),
    };
    p.on = () => w.as(p, async () => {
      const c = p.open(), connect = c.connect; p.handled = []; p.up = false;
      Object.defineProperty(c, "connect", { value: ({ event, state }) => connect({ event: (e) => { const done = Promise.resolve(event(e)); p.handled.push(done); return done; }, state: (s, why) => { p.up = s === "up"; state(s, why); } }) });
      p.bot = await startBot({ entry: { me: p.me, people: [] }, projects: { [root]: { chat: kind, server: c.server, room: w.room } }, chat: c, tasks: { refs: p.refs, handin, worker: p.worker }, every: 1e9, soon: null, now: () => Date.now() + w.shift });
      await until(() => p.up, `the line of ${name}`);
      return p;
    });
    p.off = async () => { await p.bot?.stop(); p.bot = null; };
    over.push(p.off); w.people.push(p);
    return p;
  };
  /** Everybody looks, all at once as in life. Only Ann checks work here, so it is her home that counts. */
  w.settle = async (times = 2) => { const on = w.people.filter((p) => p.bot); for (let i = 0; i < times; i++) await w.as(w.people[0], async () => { await Promise.all(on.map((p) => p.bot.tick())); await Promise.all(on.map((p) => p.bot.idle())); }); };
  w.setup = async (...names) => {
    const all = []; for (const x of names) all.push(await w.join(x));
    const made = await Promise.all(all.map((p) => ensureRoom(p.root, p.who, p.open(), { refs, name: "door", every: 50 })));
    w.room = made[0].room; assert.equal(new Set(made.map((r) => r.room)).size, 1);
    return all;
  };
  w.post = (p, fields) => w.as(p, () => refs.create(p.root, fields));
  w.task = async (id) => (await refs.read(w.people[0].root, id)).task;
  const threads = new Map(); // git takes 50 ms for each look on Windows, and the post stays the same one
  w.thread = async (id) => { if (!threads.has(id)) { const at = (await w.task(id)).post?.thread; if (!at) return at; threads.set(id, at); } return threads.get(id); };
  w.see = async (id) => chat.messages(w.room, await w.thread(id));
  w.buttons = async (id, p) => (await w.see(id)).filter((m) => m.by === chat.botId(p)).flatMap((m) => m.buttons);
  /** `name` clicks a button of `p`'s bot, and all is over that came of it. */
  w.click = async (id, p, label, name = p.name, bot) => {
    const m = (await w.see(id)).findLast((x) => x.by === chat.botId(p) && x.buttons.includes(label));
    assert.ok(m, `${p.name}'s bot has a button ${label}`);
    await w.as(p, async () => { const had = p.handled.length, sent = chat.click(m, label, name, bot); await until(() => p.handled.length > had, "the click"); await Promise.all(p.handled); await sent; });
  };
  w.count = async (id, re) => (await w.see(id)).filter((m) => re.test(m.text)).length;
  return w;
}

for (const kind of ["discord", "slack"]) {
  test(`${kind}: three at the same moment make one room, and two make one post for somebody without a bot`, async () => {
    const w = await world(kind), [ann, ben, cat] = await w.setup("Ann", "Ben", "Cat");
    assert.equal(w.chat.rooms().length, 1);
    await ben.on(); await cat.on();
    const t = await w.post(ann, { title: "Repair the door" });
    await w.settle(); assert.equal(w.chat.posts(w.room).length, 0, "Ann's bot may still come");
    w.shift = 150000;
    await Promise.all([ben.bot.tick(), cat.bot.tick()]); await w.settle();
    assert.equal(w.chat.posts(w.room).length, 1); assert.equal(await w.thread(t.id), w.chat.posts(w.room)[0]);
    assert.deepEqual([await w.buttons(t.id, ben), await w.buttons(t.id, cat)], [["Take it"], ["Take it"]]);
  });

  test(`${kind}: a task from the post to the merge while one is away, who then catches up and says nothing twice`, async () => {
    const w = await world(kind), [ann, ben, cat] = await w.setup("Ann", "Ben", "Cat");
    for (const p of [ann, ben, cat]) await p.on();
    const t = await w.post(ann, { title: "Repair the door", goal: "It creaks", files: ["a.js"], check: "node check.mjs" }), other = await w.post(ann, { title: "Paint the wall" });
    await w.settle(); assert.equal(w.chat.posts(w.room).length, 2);
    await w.click(t.id, ben, "Take it"); await w.click(t.id, cat, "Take it"); // Cat's bot hasn't looked yet
    assert.equal((await w.task(t.id)).claim.by.name, "Ben"); assert.equal(cat.took, 0);
    await w.settle(1); assert.deepEqual([await w.buttons(t.id, ben), await w.buttons(t.id, cat)], [["Ask", "Give back"], []]);
    await cat.off();
    // Only the owner's own click or word counts: not Ben's or his bot's on Ann's bot
    await w.click(t.id, ann, "Stop", "Ben"); await w.click(t.id, ann, "Stop", "Ben", ben);
    const at = await w.thread(t.id), had = ann.handled.length;
    w.chat.write(w.room, at, "Ben", ann, `stop ${t.id}`, ben); await new Promise((r) => { setTimeout(r, 150); }); await Promise.all(ann.handled.slice(had));
    assert.equal((await w.task(t.id)).state, "taken");
    await refs.change(ben.root, t.id, (x) => ask(x, ben.who, { text: "Oil or a new hinge?", role: "Questioner", choices: ["Oil", "Hinge"] })); await w.settle(1);
    await w.click(t.id, ann, "Oil"); await w.settle(1);
    assert.equal((await w.task(t.id)).asks[0].answer.text, "Oil");
    // Cat is away and is asked for something meanwhile, by herself and by somebody she never approved
    w.chat.write(w.room, await w.thread(other.id), "Cat", cat, `take ${other.id}`); w.chat.write(w.room, await w.thread(other.id), "Eve", cat, `stop ${other.id}`); w.chat.write(w.room, await w.thread(other.id), "Ann", cat, `take ${other.id}`, ann);
    git(ben.root, "checkout", "-qb", "work", t.base); put(ben.root, { "a.js": "export const a = 2;\n" }); git(ben.root, "commit", "-qm", "Oiled the door");
    await w.as(ben, () => handin.done(ben.root, t.id, {})); await w.settle();
    assert.equal(w.chat.state(w.room, at), "Handed in");
    await w.click(t.id, ann, "Check it"); await w.settle();
    await w.click(t.id, ann, "Approve"); await w.settle(1);
    assert.equal((await w.task(t.id)).state, "merged"); assert.match(git(w.hub, "show", "HEAD:a.js"), /a = 2/); assert.equal(w.chat.state(w.room, at), "Merged");
    assert.equal((await w.task(other.id)).state, "open");

    await cat.on(); await w.settle();
    assert.equal((await w.task(other.id)).claim?.by.name, "Cat"); assert.equal(cat.took, 1);
    assert.equal(await w.count(t.id, /your MnM can do this/), 0); assert.deepEqual(await w.buttons(t.id, cat), []);
    const all = async () => JSON.stringify([(await w.see(t.id)).map((m) => [m.by, m.text]), (await w.see(other.id)).map((m) => [m.by, m.text])]), was = await all();
    for (const re of [/Ben's MnM took this/, /The Questioner of Ben's MnM asks Ann's MnM/, /Ann's MnM answers Ben's MnM: Oil/, /Ben's MnM finished this/, /It passed\./, /Ann's MnM put this into/]) assert.equal(await w.count(t.id, re), 1, String(re));
    assert.equal(await w.count(other.id, /Cat's MnM took this/), 1); assert.equal(await w.count(other.id, /This is Cat's MnM/), 1, "Eve is told, Ann's bot isn't");
    await cat.off(); await cat.on(); await w.settle();
    assert.equal(await all(), was, "coming back again changes nothing"); assert.equal(cat.took, 1);
  });

  if (kind === "discord") test("discord: a deleted forum is made again once, though two notice it at the same moment, and the task goes on there", async () => {
    const w = await world(kind), [ann, ben] = await w.setup("Ann", "Ben");
    for (const p of [ann, ben]) await p.on();
    const t = await w.post(ann, { title: "Repair the door" }); await w.settle();
    w.chat.drop(w.room); await refs.change(ben.root, t.id, (x) => take(x, ben.who));
    await w.settle(3); w.shift = 200000; await w.settle(2);
    assert.equal(w.chat.rooms().length, 1); const room = w.chat.rooms()[0].id, { post } = await w.task(t.id);
    assert.notEqual(room, w.room); assert.equal((await refs.room(ann.root)).room, room);
    assert.deepEqual([post.room, w.chat.posts(room)], [room, [post.thread]]); assert.deepEqual([ann.bot.troubles(), ben.bot.troubles()], [{}, {}]);
  });
}
