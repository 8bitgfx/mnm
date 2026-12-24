// A person's own Discord bot against a stand-in with Discord's real rules: posts and tags, clicks and mentions, limits, and a line that breaks in every way it can.
import assert from "node:assert/strict";
import http from "node:http";
import { after, test } from "node:test";
import { api, commands, invite, PERMISSIONS, permissions, replyBody, toEvent, toMention } from "../mnm/chat/discord.mjs";
import { discordBot } from "../mnm/chat/gateway.mjs";
import { encode } from "../mnm/chat/post.mjs";
import { wire } from "../mnm/chat/wire.mjs";
import { ALL, fakeDiscord } from "./fake-discord.mjs";
import { wsServer } from "./fake-ws.mjs";

const ends = [];
after(async () => { for (const f of ends.reverse()) await f(); });
const until = async (f, what = "it") => { for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 5)); } throw new Error(`${what} never happened`); };
const pause = { first: 2, most: 20, steady: 60000, patience: 2000 };
const code = (c) => (e) => { assert.equal(e.code, c, e.stack); return true; };

async function world(o) {
  const d = await fakeDiscord({ late: 400, ...o }), server = d.server(), app = d.app();
  ends.push(() => d.close());
  d.join(app, server);
  return { d, server, app, rest: api({ token: app.token, base: d.base, pause: 2 }) };
}
/** A connected bot, with what it heard. */
async function online(d, app, server, { event, wait = true, ...more } = {}) {
  const events = [], states = [], bot = discordBot({ token: app.token, server, base: d.base, me: { id: app.owner.id, name: "Ann" }, pause, ...more });
  const close = bot.connect({ event: (e) => { events.push(e); return event?.(e, bot); }, state: (...s) => states.push(s) });
  ends.push(close);
  if (wait) await until(() => states.at(-1)?.[0] === "up", "being up");
  return { bot, events, states, close };
}
const task = (more) => ({ title: "Fix the door (abc234)", text: "It squeaks.", state: "open", buttons: [{ label: "Take it", action: "take", task: "abc234", extra: "5f", style: "good" }, { label: "Stop", action: "stop", task: "abc234", style: "bad" }], ...more });

test("the invite asks for few permissions, for this server only when it is known", () => {
  assert.equal(permissions, String(ALL));
  const u = new URL(invite("12", "34")).searchParams;
  assert.deepEqual([u.get("scope"), u.get("guild_id"), u.get("disable_guild_select"), u.get("permissions")], ["bot applications.commands", "34", "true", permissions]);
  assert.equal(new URL(invite("12")).searchParams.has("guild_id"), false);
  assert.ok(!Object.keys(PERMISSIONS).some((k) => /admin|manage messages|everyone/i.test(k)));
});

test("a forum is made once, found again by its marker, and keeps the user's tags", async () => {
  const { d, server, rest } = await world();
  const a = await rest.makeRoom(server, { name: "My Project!", topic: "Tasks", marker: "1a2b" }), c = d.channels.get(a.room);
  assert.equal(a.url, `https://discord.com/channels/${server}/${a.room}`);
  assert.equal(c.name, "my-project"); assert.match(c.topic, /^Tasks\nmnm:1a2b$/);
  c.available_tags = [...c.available_tags.filter((t) => t.name !== "Merged"), { id: "77", name: "Urgent", moderated: false }];
  c.name = "renamed";
  assert.equal((await rest.makeRoom(server, { name: "My Project!", marker: "1a2b" })).room, a.room);
  assert.deepEqual(c.available_tags.map((t) => t.name).sort(), ["Handed in", "Merged", "Open", "Stopped", "Taken", "Urgent"]);
  assert.ok(c.available_tags.some((t) => t.id === "77"));
  assert.notEqual((await rest.makeRoom(server, { name: "My Project!", marker: "1a2" })).room, a.room, "a longer marker is another project");
});

test("a permission that is missing, is said plainly", async () => {
  const { d, app, rest, server } = await world();
  d.join(app, server, ALL & ~PERMISSIONS["Manage Channels"]);
  await assert.rejects(rest.makeRoom(server, { name: "x" }), (e) => code("refused")(e) && /"Manage Channels"/.test(e.message));
  const own = d.channel(server, { type: 15, name: "x" });
  const r = await rest.makeRoom(server, { name: "x" });
  assert.equal(r.room, own.id); assert.match(r.note, /no tags/);
  await rest.post(r.room, task()); // works without tags
  d.join(app, server, ALL & ~PERMISSIONS["Manage Threads"]);
  await assert.rejects(rest.makeRoom(server, { name: "y" }), /"Manage Threads"/);
});

for (const says of [undefined, "type"]) test(`a server without forums gets a normal channel${says ? ", also when Discord says it in other words" : ""}`, async () => {
  const { d, app, rest } = await world(), server = d.server({ community: false, says }), lacks = (k) => d.join(app, server, ALL & ~PERMISSIONS[k]);
  lacks("Manage Channels");
  await assert.rejects(rest.makeRoom(server, { name: "x", marker: "1a" }), (e) => code("refused")(e) && /"Manage Channels"/.test(e.message));
  lacks("Create Public Threads");
  await assert.rejects(rest.makeRoom(server, { name: "x", marker: "1a" }), /"Create Public Threads"/);
  d.join(app, server);
  const { room, note } = await rest.makeRoom(server, { name: "x", marker: "1a" }), all = [...d.channels.values()].filter((c) => c.guild_id === server);
  assert.deepEqual(all.map((c) => [c.id, c.type, c.topic]), [[room, 0, "mnm:1a"]]);
  assert.equal(note, "This server has no forums, so tasks are threads in a normal channel.");
  const full = await world(); // a forum needs no right to start threads, and other trouble makes no other kind of channel
  full.d.join(full.app, full.server, ALL & ~PERMISSIONS["Create Public Threads"]); await full.rest.makeRoom(full.server, { name: "x" });
  const n = full.d.log.length; full.d.fail(/POST .*channels$/, 400);
  await assert.rejects(full.rest.makeRoom(full.server, { name: "y" }), code("refused")); assert.equal(full.d.log.slice(n).filter((x) => x.method === "POST").length, 1);
});

test("without forums, tasks work the same for two bots and after a restart", async () => {
  const { d, app } = await world(), server = d.server({ community: false }), ben = d.app({ name: "Ben" }); d.join(app, server); d.join(ben, server);
  const a = await online(d, app, server, { event: (e, b) => b.respond(e, { text: "ok" }) }), { room } = await a.bot.makeRoom({ name: "p", marker: "1a" });
  const b = api({ token: ben.token, base: d.base }), ref = await a.bot.post(room, task()), first = d.messages(room)[0];
  assert.deepEqual(ref, { chat: "discord", server, room, thread: first.id, message: first.id });
  assert.equal((await b.makeRoom(server, { name: "other", marker: "1a" })).room, room);
  assert.equal(d.channels.get(ref.thread).name, "Fix the door (abc234)"); assert.match(first.content, /^\*\*Fix the door \(abc234\)\*\*\nIt squeaks\.\n-# Open · Ann's MnM$/);
  assert.equal((await d.press(first, "Take it")).data.content, "ok");
  assert.deepEqual([a.events[0].room, a.events[0].thread, a.events[0].message, a.events[0].title], [room, ref.thread, ref.message, "Fix the door (abc234)"]);
  const n = d.log.length; await b.tag(ref, "taken"); assert.equal(d.log.slice(n).filter((x) => x.method !== "GET").length, 0);
  assert.deepEqual(await b.find(server, room, "abc234"), ref);
  const card = await b.say(ref, { text: "Ben can", buttons: task().buttons.slice(0, 1) });
  assert.equal(card.thread, ref.thread); assert.equal(await a.bot.cards(ref), 1); await b.remove(card); assert.equal(await a.bot.cards(ref), 0);
  d.write(ref.thread, `${d.at(ben)} status`); assert.deepEqual((await b.missed(server, { room })).map((e) => [e.room, e.thread, e.text]), [[room, ref.thread, "status"]]);
  await assert.rejects(b.edit(ref, task()), code("refused"));
  const later = api({ token: app.token, base: d.base }); // knows nothing of what this room is
  await later.edit(ref, task({ state: "merged", title: "New (abc234)", text: "Done", buttons: [] }), { by: "Ann" });
  assert.match(first.content, /^\*\*New \(abc234\)\*\*\nDone\n-# Merged/); assert.equal(d.channels.get(ref.thread).name, "New (abc234)"); assert.equal(d.channels.get(ref.thread).thread_metadata.archived, true);
  assert.deepEqual(await later.find(server, room, "abc234"), ref); assert.equal(await later.roomThere(room), true);
  assert.equal(d.messages(room).length, 1);
  d.drop(room); assert.equal(await later.roomThere(room), false); await assert.rejects(later.edit(ref, task()), (e) => code("gone")(e) && e.room);
});

test("without forums, a message whose thread was never started gets it, from its own bot", async () => {
  const { d, app, rest } = await world(), server = d.server({ community: false }), ben = d.app({ name: "Ben" }); d.join(app, server); d.join(ben, server);
  const { room } = await rest.makeRoom(server, { name: "p" }), again = api({ token: app.token, base: d.base, pause: 2 });
  d.fail(/POST .*threads$/, 502, 3);
  await assert.rejects(rest.post(room, task()), code("down"));
  const [m] = d.messages(room);
  assert.equal(await api({ token: ben.token, base: d.base }).find(server, room, "abc234"), null);
  assert.equal(await again.find(server, room, "abc235"), null);
  assert.deepEqual(await again.find(server, room, "abc234"), { chat: "discord", server, room, thread: m.id, message: m.id });
  assert.equal(d.channels.get(m.id).name, "Fix the door (abc234)"); assert.equal(d.messages(room).length, 1);
  d.channels.delete(m.id); assert.equal(await again.find(server, room, "abc234"), null, "somebody deleted the thread");
});

test("a post shows its state by tag and word, and a finished one is put away and can still be changed", async () => {
  const { d, server, rest } = await world(), { room } = await rest.makeRoom(server, { name: "p" });
  const ref = await rest.post(room, task({ text: "x".repeat(3000) }), { by: "Ann" }), thread = d.channels.get(ref.thread), m = thread.messages[0];
  assert.deepEqual(ref, { chat: "discord", server, room, thread: thread.id, message: thread.id });
  assert.equal(m.content.length, 2000); assert.match(m.content, /…\n-# Open · Ann's MnM$/);
  assert.deepEqual(d.tags(ref.thread), ["Open"]);
  assert.deepEqual(d.log.find((x) => x.path.endsWith("/threads")).body.message.allowed_mentions.parse, []);
  const own = d.channels.get(room).available_tags; own.push({ id: "78", name: "Urgent" }); thread.applied_tags.push("78");
  await rest.edit(ref, task({ state: "merged", text: "Done", buttons: [] }));
  assert.deepEqual(d.tags(ref.thread), ["Merged", "Urgent"]);
  assert.equal(thread.thread_metadata.archived, true); assert.deepEqual(m.components, []); assert.match(m.content, /^Done\n-# Merged/);
  await rest.edit(ref, task({ state: "merged", text: "Done again", buttons: [] }));
  await rest.say(ref, { text: "One more thing" });
  assert.equal(thread.thread_metadata.archived, true); assert.equal(thread.messages.length, 2);
  await rest.edit(ref, task({ state: "open", title: "New name (abc234)" }));
  assert.equal(thread.thread_metadata.archived, false); assert.equal(thread.name, "New name (abc234)");
  const tag = d.channels.get(room).available_tags.find((t) => t.name === "Taken"); // deleted and made again by hand
  tag.id = "79"; await rest.edit(ref, task({ state: "taken" })); assert.deepEqual(d.tags(ref.thread), ["Taken", "Urgent"]);
});

test("another bot can't edit a post, but can set its tag, find it, and count the cards", async () => {
  const { d, server, rest } = await world(), ben = d.app({ name: "Ben" }), cat = d.app({ name: "Cat" });
  d.join(ben, server); d.join(cat, server);
  const b = api({ token: ben.token, base: d.base }), c = api({ token: cat.token, base: d.base }), { room } = await rest.makeRoom(server, { name: "p" }), ref = await rest.post(room, task());
  await assert.rejects(b.edit(ref, task({ state: "taken" })), code("refused"));
  await b.tag(ref, "taken"); assert.deepEqual(d.tags(ref.thread), ["Taken"]);
  assert.deepEqual(await b.find(server, room, "abc234"), ref);
  assert.equal(await b.find(server, room, "abc"), null);
  const card = await b.say(ref, { text: "Ben can do this", buttons: task().buttons.slice(0, 1) });
  await c.say(ref, { text: "just news" });
  assert.deepEqual([await rest.cards(ref), await b.cards(ref), await c.cards(ref)], [1, 0, 1]);
  await b.remove(card); await b.remove(card);
  assert.equal(await rest.cards(ref), 0);
  await b.tag(ref, "stopped"); assert.equal(d.channels.get(ref.thread).thread_metadata.archived, true);
  assert.deepEqual(await c.find(server, room, "abc234"), ref, "also when it is put away");
});

test("the same nonce says it once", async () => {
  const { d, server, rest } = await world(), { room } = await rest.makeRoom(server, { name: "p" }), ref = await rest.post(room, task());
  const a = await rest.say(ref, { text: "hi" }, { nonce: "n1" }), b = await rest.say(ref, { text: "hi" }, { nonce: "n1" });
  assert.equal(a.message, b.message); assert.equal(d.messages(ref.thread).length, 2);
  d.fail(/POST .*messages$/, 502, 1);
  await rest.say(ref, { text: "after a hiccup" }); assert.equal(d.messages(ref.thread).length, 3);
  await assert.rejects(rest.say(ref, { text: "x" }, { nonce: "no way!" }), code("bad"));
});

test("what was said is not said again, also when Discord has forgotten the nonce", async () => {
  const { d, server, app, rest } = await world(), ben = d.app({ name: "Ben" }); d.join(ben, server);
  const { room } = await rest.makeRoom(server, { name: "p" }), ref = await rest.post(room, task());
  d.nonces = 0;
  const a = await rest.say(ref, { text: "Ann took this." }, { nonce: "n1", by: "Ann" });
  for (let i = 0; i < 120; i++) d.write(ref.thread, `talk ${i}`);
  const fresh = api({ token: app.token, base: d.base }); // after a restart
  assert.equal((await fresh.say(ref, { text: "Ann took this." }, { nonce: "n1", by: "Ann" })).message, a.message);
  assert.notEqual((await fresh.say(ref, { text: "Ann took this." }, { nonce: "n2", by: "Ann" })).message, a.message, "the same words about something else");
  assert.notEqual((await api({ token: ben.token, base: d.base }).say(ref, { text: "x" }, { nonce: "n1" })).message, a.message);
  assert.equal(d.messages(ref.thread).length, 124);
  const long = await rest.say(ref, { text: "x".repeat(3000) }, { nonce: "n3", by: "Ann" });
  assert.equal(d.messages(ref.thread).find((m) => m.id === long.message).content.length, 2000);
  const m = d.write(ref.thread, `${d.at(app)} status`), e = (await rest.missed(server, { room })).find((x) => x.id === m.id), n = d.messages(ref.thread).length;
  await rest.finish(e, { text: "ok" }); await fresh.finish(e, { text: "ok" });
  assert.equal(d.messages(ref.thread).length, n + 1);
});

test("a forum that is gone or closed is told apart from one post that is", async () => {
  const { d, server, app, rest } = await world(), { room } = await rest.makeRoom(server, { name: "p" }), ref = await rest.post(room, task()), two = await rest.post(room, task());
  const room_ = (yes, c) => (e) => { assert.deepEqual([e.code, !!e.room], [c, yes], e.stack); return true; };
  assert.equal(await rest.roomThere(room), true);
  d.drop(two.thread); await assert.rejects(rest.edit(two, task()), room_(false, "gone")); await assert.rejects(rest.say(two, { text: "x" }), room_(false, "gone"));
  const ben = d.app({ name: "Ben" }); d.join(ben, server);
  await assert.rejects(api({ token: ben.token, base: d.base }).edit(ref, task()), room_(false, "refused"));
  d.join(app, server, 0n);
  for (const f of [() => rest.post(room, task()), () => rest.edit(ref, task()), () => rest.say(ref, { text: "x" }), () => rest.find(server, room, "abc234")]) await assert.rejects(f(), room_(true, "refused"));
  await assert.rejects(rest.roomThere(room), code("refused"));
  d.join(app, server); d.fail(/GET .*channels/, 502, 9);
  await assert.rejects(rest.roomThere(room), code("down")); d.failures.length = 0;
  d.drop(room);
  assert.equal(await rest.roomThere(room), false);
  for (const f of [() => rest.post(room, task()), () => rest.edit(ref, task()), () => rest.tag(ref, "taken"), () => rest.say(ref, { text: "x" }), () => rest.cards(ref), () => rest.find(server, room, "abc234")]) await assert.rejects(f(), room_(true, "gone"));
});

test("limits: waits when told, never runs into one it was warned of, and gives up when it takes too long", async () => {
  const { d, server, app, rest } = await world(), { room } = await rest.makeRoom(server, { name: "p" }), ref = await rest.post(room, task());
  d.limit(/POST .*messages$/, { times: 2, window: 60 });
  await Promise.all(Array.from({ length: 5 }, (_, i) => rest.say(ref, { text: `n${i}` })));
  assert.equal(d.hits429, 0); assert.equal(d.messages(ref.thread).length, 6);
  d.refuse(/GET .*channels/, { retry_after: 0.03, count: 2 });
  await rest.makeRoom(server, { name: "p" }); assert.equal(d.hits429, 2);
  d.refuse(/GET \/users\/@me\/guilds/, { retry_after: 600 });
  await assert.rejects(rest.whoami(), (e) => code("busy")(e) && e.wait > 500000);
  const far = api({ token: app.token, base: "http://127.0.0.1:9", pause: 1 });
  await assert.rejects(far.whoami(), code("down"));
});

test("a click is answered at once, though other calls wait", async () => {
  const { d, server, app } = await world(), { bot } = await online(d, app, server, { event: (e, b) => b.respond(e, { wait: true }).then(() => b.finish(e, { text: "Taken." })) });
  const { room } = await bot.makeRoom({ name: "p" }), ref = await bot.post(room, task());
  d.refuse(/POST .*messages$/, { retry_after: 0.3, global: true });
  const slow = bot.say(ref, { text: "later" });
  await until(() => d.hits429);
  const t = Date.now(), a = await d.press(d.messages(ref.thread)[0], "Take it");
  assert.ok(Date.now() - t < 250); assert.equal(a.type, 5); assert.equal(a.data.flags, 64);
  const said = a.later[0] ?? await a.next();
  assert.equal(said.content, "Taken."); assert.ok(said.flags & 64);
  await slow;
});

test("a click, a form, a command and the shortcut come in as our events", async () => {
  const { d, server, app } = await world(), reply = (e) => (e.kind === "press" ? { form: { action: "ask", task: "abc234", extra: "q", title: "T".repeat(80), fields: [{ id: "text", label: "L".repeat(80), long: true, value: "old" }] } } : { text: "ok" });
  const { bot, events } = await online(d, app, server, { event: (e, b) => b.respond(e, reply(e)) });
  const { room } = await bot.makeRoom({ name: "p" }), ref = await bot.post(room, task());
  const form = await d.press(d.messages(ref.thread)[0], "Take it");
  assert.equal(form.type, 9);
  const { raw, ...e } = events[0];
  assert.deepEqual(e, { id: e.id, kind: "press", chat: "discord", server, room, thread: ref.thread, message: ref.message, user: { id: "900", name: "Ann" }, bot: false, action: "take", task: "abc234", extra: "5f", fields: {}, text: "", title: "Fix the door (abc234)" });
  assert.equal((await d.submit(form, { text: "why?" })).data.content, "ok");
  assert.deepEqual([events[1].kind, events[1].action, events[1].extra, events[1].fields], ["form", "ask", "q", { text: "why?" }]);
  await d.command(app, d.channels.get(ref.thread), { what: "take", text: "abc234 now" });
  assert.deepEqual([events[2].kind, events[2].action, events[2].fields.text, events[2].thread], ["command", "take", "abc234 now", ref.thread]);
  const chat = d.channel(server, { name: "talk" }), m = d.write(chat.id, "the door squeaks");
  await d.shortcut(app, chat, m);
  assert.deepEqual([events[3].kind, events[3].action, events[3].text, events[3].thread, events[3].room], ["message", "task", "the door squeaks", null, chat.id]);
  assert.deepEqual((await until(() => app.commands.length === 2 && app.commands)).map((c) => c.name), ["mnm", "Give to MnM"]);
});

test("a click is only for the bot that made the button, and what isn't ours is nothing", async () => {
  const { d, server, app } = await world(), ben = d.app({ name: "Ben" }); d.join(ben, server);
  const a = await online(d, app, server, { event: (e, b) => b.respond(e, null) }), b = await online(d, ben, server);
  const { room } = await b.bot.makeRoom({ name: "p" }), ref = await b.bot.post(room, task());
  assert.equal(await d.press(d.messages(ref.thread)[0], "Take it"), null, "Ben's bot said nothing in time");
  assert.deepEqual([a.events.length, b.events.length], [0, 1]);
  const p = { id: "1", type: 3, guild_id: "2", channel_id: "3", member: { user: { id: "4", username: "x", bot: true } }, data: { component_type: 2, custom_id: encode("take", "abc234") }, token: "t", application_id: "5" };
  assert.equal(toEvent(p).bot, true);
  for (const no of [{ ...p, data: { component_type: 2, custom_id: "buy:now" } }, { ...p, guild_id: undefined }, { ...p, type: 1 }, { ...p, type: 2, data: { type: 1, name: "ban" } }, null]) assert.equal(toEvent(no), null);
});

test("what is sent back fits what Discord takes", () => {
  const e = { kind: "command", message: null };
  assert.equal(replyBody(e, null).type, 4); assert.equal(replyBody({ kind: "press", message: "1" }, null).type, 6);
  assert.throws(() => replyBody({ kind: "form" }, { form: { fields: [] } }), code("bad"));
  assert.throws(() => replyBody(e, { text: "x", buttons: [{ label: "a", action: "a".repeat(40), task: "b".repeat(40), extra: "c".repeat(40) }] }), code("bad"));
  const twice = replyBody(e, { text: "x", buttons: [{ label: "a", action: "a" }, { label: "b", action: "a" }] });
  assert.equal(twice.data.components[0].components.length, 1);
  assert.equal(commands.length, 2);
});

test("a mention is heard, one in a post of others isn't read, and the answer pings nobody", async () => {
  const { d, server, app } = await world(), ben = d.app({ name: "Ben" }); d.join(ben, server);
  const { bot, events } = await online(d, app, server, { event: (e, b) => b.finish(e, { text: "on it @everyone" }) });
  const { room } = await bot.makeRoom({ name: "p" }), ref = await bot.post(room, task());
  d.write(ref.thread, "nobody in particular"); d.write(ref.thread, `${d.at(ben)} take`);
  const m = d.write(ref.thread, `${d.at(app)} Take abc234 please`);
  await until(() => d.messages(ref.thread).length === 5);
  assert.equal(events.length, 1);
  const { raw, ...e } = events[0];
  assert.deepEqual(e, { id: m.id, kind: "mention", chat: "discord", server, room, thread: ref.thread, message: m.id, at: m.timestamp, user: { id: "900", name: "Ann" }, bot: false, action: "take", task: "", extra: "", fields: { text: "abc234 please" }, text: "Take abc234 please", title: "Fix the door (abc234)" });
  const sent = d.log.findLast((x) => x.method === "POST" && x.path.endsWith("/messages")).body;
  assert.deepEqual([sent.message_reference.message_id, sent.allowed_mentions], [m.id, { parse: [], replied_user: false }]);
  await bot.finish(events[0], { text: "again" }); assert.equal(d.messages(ref.thread).length, 5, "answered once");
  d.write(ref.thread, `${d.at(app)} take abc234`, { user: ben.bot }); d.write(ref.thread, `${d.at(app)} stop`, { webhook_id: "5" });
  await until(() => events.length === 3); assert.deepEqual(events.slice(1).map((x) => x.bot), [true, true]);
  const reply = { ...m, content: "thanks", mentions: [app.bot] };
  assert.equal(toMention(reply, app.bot.id, server, {}), null, "a reply that only pings is no order");
});

test("picking the bot's role instead of the bot is heard too, with the words when Discord gives them", async () => {
  const { d, server, app } = await world(), ben = d.app({ name: "Ben" }); d.join(ben, server);
  const { bot, events } = await online(d, app, server), { room } = await bot.makeRoom({ name: "p" }), ref = await bot.post(room, task());
  d.write(ref.thread, `${d.atRole(ben)} take`);
  d.write(ref.thread, `${d.atRole(app)} take abc234`);
  await until(() => events.length);
  assert.deepEqual([events[0].kind, events[0].role, events[0].text, events[0].action], ["mention", true, "", ""]);
  d.roleWords = true;
  d.write(ref.thread, `${d.atRole(app)} take abc234`);
  await until(() => events.length === 2);
  assert.deepEqual([events[1].role, events[1].text, events[1].action, events[1].fields.text], [true, "take abc234", "take", "abc234"]);
  assert.deepEqual((await bot.missed({ room })).map((e) => e.text), ["take abc234", "take abc234"]);
  d.roleWords = false; assert.deepEqual((await bot.missed({ room })).map((e) => [e.role, e.text]), [[true, ""], [true, ""]]);
});

test("what was said while the computer was off is found, a day back, oldest first", async () => {
  const { d, server, app, rest } = await world(), { room } = await rest.makeRoom(server, { name: "p" }), ref = await rest.post(room, task()), two = await rest.post(room, task({ title: "Two (abc235)" }));
  const H = 3600000, at = (h) => Date.now() - h * H;
  d.write(two.thread, `${d.at(app)} too old`, { at: at(25) });
  d.write(ref.thread, `${d.at(app)} status`, { at: at(3) });
  const mid = d.write(two.thread, `${d.at(app)} stop`, { at: at(2) });
  for (let i = 0; i < 150; i++) d.write(ref.thread, `talk ${i}`, { at: at(1) });
  d.write(ref.thread, `${d.at(app)} take`);
  assert.deepEqual((await rest.missed(server, { room })).map((e) => e.text), ["status", "stop", "take"]);
  assert.deepEqual((await rest.missed(server, { room, after: mid.id })).map((e) => e.text), ["take"]);
  assert.deepEqual((await rest.missed(server, { room, after: new Date(at(2.5)).toISOString() })).map((e) => e.text), ["stop", "take"]);
  assert.deepEqual((await rest.missed(server, { room, threads: [two.thread, "123"] })).map((e) => e.text), ["stop"]);
});

test("a message that was edited is no order", async () => {
  const { d, server, app, rest } = await world(), { room } = await rest.makeRoom(server, { name: "p" }), ref = await rest.post(room, task());
  d.write(ref.thread, `${d.at(app)} stop`, { edited_timestamp: new Date().toISOString() }); d.write(ref.thread, `${d.at(app)} status`);
  assert.deepEqual((await rest.missed(server, { room })).map((e) => e.text), ["status"]);
});

test("a mention that can't be looked up is tried again, and then the bot is told to catch up", async () => {
  const { d, server, app, rest } = await world(), { room } = await rest.makeRoom(server, { name: "p" }), ref = await rest.post(room, task()), two = await rest.post(room, task()), again = [], events = [];
  let up = false;
  const bot = discordBot({ token: app.token, server, base: d.base, pause });
  ends.push(bot.connect({ event: (e) => { events.push(e); }, state: (s) => { up = s === "up"; }, again: (x) => again.push(x) }));
  await until(() => up);
  const where = new RegExp(`GET /channels/(${ref.thread}|${two.thread})$`);
  d.fail(where, 502, 3); d.write(ref.thread, `${d.at(app)} status`);
  await until(() => events.length === 1); assert.equal(again.length, 0);
  d.fail(where, 502, 9); const m = d.write(two.thread, `${d.at(app)} stop`);
  await until(() => again.length); assert.deepEqual(again, [{ id: m.id, thread: two.thread }]);
  d.failures.length = 0;
  assert.ok((await bot.missed({ room })).some((e) => e.id === m.id)); assert.equal(up, true);
});

test("a line that breaks is taken up again, and a click from in between arrives once", async () => {
  const { d, server, app } = await world(), { bot, events, states } = await online(d, app, server, { event: (e, b) => b.respond(e, { text: "ok" }) });
  const { room } = await bot.makeRoom({ name: "p" }), ref = await bot.post(room, task());
  d.hangUp(4000);
  assert.equal(d.online(app), false);
  const a = await d.press(d.messages(ref.thread)[0], "Take it");
  assert.equal(a.data.content, "ok");
  assert.deepEqual([d.identifies.length, d.resumes.length, events.length], [1, 1, 1]);
  assert.match(d.resumes[0].path, /^\/resume\?v=10&encoding=json$/);
  for (const [i, f] of [() => d.reconnect(), () => d.hangUp(), () => d.invalid(true)].entries()) { f(); await until(() => d.resumes.length === i + 2 && states.at(-1)[0] === "up"); }
  assert.equal(d.identifies.length, 1); assert.equal(d.sockets.length, 1);
});

test("a session that is over is begun anew, also when taking it up fails", async () => {
  const { d, server, app } = await world(), { states } = await online(d, app, server), up = (n) => until(() => d.identifies.length === n && states.at(-1)[0] === "up");
  d.invalid(); await up(2);
  assert.equal(d.resumes.length, 0);
  d.resumable = false; d.hangUp(4000); await up(3); assert.equal(d.resumes.length, 1);
  d.hangUp(4009); await up(4); assert.equal(d.resumes.length, 1);
  assert.equal(d.identifies[0].intents, 512);
});

test("a dead line that looks open is noticed by its silence", async () => {
  const { d, server, app } = await world({ heartbeat: 15 }), { states } = await online(d, app, server);
  await until(() => d.beats > 2); assert.equal(d.resumes.length, 0);
  d.deaf = true; await until(() => d.resumes.length > 0); d.deaf = false;
  await until(() => states.at(-1)[0] === "up");
});

test("a wrong token, a server without the bot or a used-up day is said once, without a loop or the token", async () => {
  const { d, server, app } = await world(), quiet = () => new Promise((ok) => setTimeout(ok, 60)), old = { ...app, token: "abc.def.ghi" };
  const a = await online(d, old, server, { wait: false, gatewayUrl: d.gateway });
  await until(() => a.states.length); await quiet();
  assert.equal(d.identifies.length, 1); assert.deepEqual(a.states.map((s) => s[0]), ["refused"]); assert.match(a.states[0][1], /token/);
  const b = await online(d, old, server, { wait: false });
  await until(() => b.states.length); await quiet();
  assert.deepEqual(b.states.map((s) => s[0]), ["refused"]); assert.equal(d.log.length, 1, "a dead token is asked with once");
  await assert.rejects(b.bot.whoami(), (e) => code("refused")(e) && !e.message.includes(old.token)); assert.equal(d.log.length, 1);
  const c = await online(d, app, d.server(), { wait: false });
  await until(() => c.states.length); assert.match(c.states[0].join(), /^refused,.*Invite it again: https:\/\/discord\.com\/oauth2/);
  const n = d.identifies.length; d.sessionsLeft = 5;
  const e = await online(d, app, server, { wait: false });
  await until(() => e.states.length); await quiet();
  assert.equal(e.states[0][0], "down"); assert.equal(d.identifies.length, n);
});

test("closing ends it for good", async () => {
  const { d, server, app } = await world(), { close } = await online(d, app, server);
  close(); await until(() => !d.online(app)); await new Promise((ok) => setTimeout(ok, 40));
  assert.equal(d.identifies.length, 1); assert.equal(d.sessions.size, 0);
});

test("no error shows the bot's token or a click's", async () => {
  const token = "aaa.bbb.secret", event = { kind: "press", raw: { id: "1", app: "2", token: "clicksecret" } }, seen = [];
  const answers = [() => { throw new TypeError(`Failed to parse https://x/${"clicksecret"} Bot ${token}`); }, ...[400, 401, 403, 404].map((status) => () => new Response(JSON.stringify({ message: `bad clicksecret ${token}`, code: 1, errors: { a: { _errors: [{ message: "clicksecret" }] } } }), { status }))];
  for (const f of answers) {
    const rest = api({ token, fetch: async () => f(), pause: 1 });
    for (const go of [() => rest.finish(event, { text: "x" }), () => rest.respond(event, { text: "x" }), () => rest.whoami().catch((e) => { e.message = e.message.replace(/clicksecret/g, ""); e.stack = ""; throw e; })]) await go().then(() => assert.fail("no error"), (e) => seen.push(`${e.stack} ${JSON.stringify(e)} ${e.cause}`));
  }
  assert.equal(seen.length, 15); assert.ok(!seen.join().match(/clicksecret|bbb\.secret/));
});

test("a second answer, a late one, and places that are gone have their own words", async () => {
  const { d, server, app, rest } = await world({ late: 1000 }), { bot, events } = await online(d, app, server), { room } = await bot.makeRoom({ name: "p" }), ref = await bot.post(room, task());
  assert.equal(await d.press(d.messages(ref.thread)[0], "Stop"), null);
  await assert.rejects(bot.respond(events[0], { text: "late" }), (e) => code("gone")(e) && /too old/.test(e.message));
  const p = d.press(d.messages(ref.thread)[0], "Stop"); await until(() => events.length === 2);
  await bot.respond(events[1], { text: "a" }); await p;
  await assert.rejects(bot.respond(events[1], { text: "b" }), code("gone"));
  d.channels.delete(ref.thread); await assert.rejects(rest.edit(ref, task()), code("gone"));
  await assert.rejects(rest.edit({ ...ref, thread: "a.b" }, task()), code("gone"));
});

test("whoami tells the owner, also of a team's app, and register leaves other commands alone", async () => {
  const { d, app, server, rest } = await world();
  assert.deepEqual(await rest.whoami(), { bot: { id: app.bot.id, name: "MnM" }, app: app.id, owner: { id: "900", name: "Ann" }, servers: [{ id: server, name: "Club" }], endpoint: false });
  const t = d.app({ team: { id: "7", owner_user_id: "901", members: [{ user: { id: "901", username: "bo" } }] } });
  assert.deepEqual((await api({ token: t.token, base: d.base }).whoami()).owner, { id: "901", name: "bo" });
  app.commands = [{ id: "1", type: 1, name: "other" }];
  await rest.register(app.id); await rest.register(app.id);
  assert.deepEqual(app.commands.map((c) => c.name), ["other", "mnm", "Give to MnM"]);
  assert.equal(d.log.filter((x) => x.method === "POST").length, 2, "nothing is written twice");
});

test("wire: pieces, pings, a dead line, a hook that throws, and never two lines", async () => {
  const server = http.createServer(), got = [], heard = [], lines = [];
  let mute = false;
  const ws = wsServer(server, (s) => { lines.push(s); s.on("message", (t) => { heard.push(t); if (!mute && t === "ping") s.send("pong"); }); s.send({ big: "é".repeat(70000) }, { pieces: 3 }); s.ping("x"); s.on("pong", () => heard.push("ws pong")); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  ends.push(() => { ws.close(); server.close(); });
  let fail = 2;
  const w = wire({ url: async () => { if (fail-- > 0) throw new Error("not yet"); return `ws://127.0.0.1:${server.address().port}`; }, message: (m) => { got.push(m); throw new Error("a bug"); }, ping: { every: 15, send: "ping" }, pause });
  ends.push(() => w.close());
  await until(() => heard.filter((x) => x === "ping").length > 2 && got.includes("pong"));
  assert.equal(got[0].big.length, 70000); assert.ok(heard.includes("ws pong")); assert.equal(lines.length, 1);
  w.send({ a: "ü".repeat(200) }); await until(() => heard.includes(JSON.stringify({ a: "ü".repeat(200) })));
  mute = true; await until(() => lines.length > 1); mute = false;
  await until(() => ws.sockets.size === 1);
});
