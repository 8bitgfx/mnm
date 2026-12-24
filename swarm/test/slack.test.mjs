// Slack: a person's own app from its making to a talk between three of them, against a stand-in that is as strict as Slack.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { authorizeUrl, commandOf, createOwnApp, exchange, manifest, notInstalled, replyBody, safe, toEvent, toMessage, words } from "../mnm/chat/slack.mjs";
import { slackApp } from "../mnm/chat/socket.mjs";
import { controls, fakeSlack } from "./fake-slack.mjs";

const over = [];
after(async () => { for (const f of over.reverse()) await f(); });
const until = async (f, what = "it") => { for (let i = 0; i < 300; i++) { const v = await f(); if (v) return v; await new Promise((r) => { setTimeout(r, 10); }); } assert.fail(`${what} never came`); };
const quick = { first: 20, most: 60, steady: 30000, patience: 2000 };
const workspace = async (o) => { const s = await fakeSlack(o); over.push(() => s.close()); return s; };
/** Somebody with an app of their own that is connected. */
async function member(slack, name, more = {}) {
  const who = slack.person(name), app = slack.app(who, manifest({ name: `${name}'s MnM` })), events = [], states = [];
  const chat = slackApp({ botToken: app.botToken, appToken: app.appToken, me: who, base: slack.base, pause: quick, patience: 3000, ...more });
  const on = () => { const close = chat.connect({ event: (e) => { events.push(e); return more.event?.(e, chat); }, state: (s, why) => states.push([s, why]) }); over.push(close); return close; };
  const close = more.off ? null : on();
  if (close) await until(() => states.at(-1)?.[0] === "up", "the line");
  return { who, app, chat, events, states, close, on };
}
const task = { title: "Fix the door (ab23cd)", text: "It creaks.", state: "open", buttons: [{ label: "Take it", action: "take", task: "ab23cd", extra: "h1", style: "good" }] };

test("one copied key and one click on Allow: the app is made, installed, and says whose it is", async () => {
  const slack = await workspace(), ben = slack.person("Ben");
  const own = await createOwnApp({ configToken: ` ${ben.configToken}\n`, name: "Ben's MnM", base: slack.base });
  assert.deepEqual(Object.keys(own).sort(), ["app", "appToken", "clientId", "clientSecret", "me", "server", "serverName"]);
  const redirect = "http://127.0.0.1:43123/api/chat/slack";
  const back = await fetch(authorizeUrl({ clientId: own.clientId, redirect, state: "s1", base: slack.base }), { redirect: "manual" }), to = new URL(back.headers.get("location"));
  assert.equal(to.origin + to.pathname, redirect);
  assert.equal(to.searchParams.get("state"), "s1");
  const code = to.searchParams.get("code"), got = await exchange({ ...own, code, redirect, base: slack.base });
  assert.deepEqual([got.server, got.serverName, got.me.id, got.bot.id], [slack.team, "The Team", ben.id, slack.apps[0].user]);
  await assert.rejects(exchange({ ...own, code, redirect, base: slack.base }), { code: "bad", slack: "invalid_code" });
  const chat = slackApp({ botToken: got.botToken, appToken: own.appToken, me: got.me, server: got.server, base: slack.base });
  assert.ok((await chat.makeRoom({ name: "Door" })).room);
});

test("a wrong configuration token is told apart, and never shown", async () => {
  const slack = await workspace();
  await assert.rejects(createOwnApp({ configToken: "xoxe-1-refreshsecret", base: slack.base }), (e) => e.code === "refused" && /refresh token/.test(e.message) && !e.message.includes("refreshsecret"));
  await assert.rejects(createOwnApp({ configToken: "xoxb-other", base: slack.base }), { code: "refused" });
  await assert.rejects(createOwnApp({ configToken: "xoxe.xoxp-1-oldsecret", base: slack.base }), (e) => e.code === "refused" && /12 hours/.test(e.message) && !e.message.includes("oldsecret"));
});

test("everybody has a command of their own, because Slack gives a shared one to the last app only", async () => {
  assert.deepEqual(["Ben's MnM", "José Ö’s MnM", "MnM", "x".repeat(60)].map((n) => commandOf(n)), ["/mnm-ben", "/mnm-jose-o", "/mnm-me", `/mnm-${"x".repeat(26)}`]);
  const slack = await workspace(), ben = await member(slack, "Ben"), ann = await member(slack, "Ann"), { room } = await ben.chat.makeRoom({ name: "Door" });
  assert.equal(await slack.command(ben.who, room, "/mnm-ben take ab23cd &amp; go"), true);
  const e = await until(() => ben.events[0]);
  assert.deepEqual([e.kind, e.action, e.text, e.room, e.user, e.bot], ["command", "take", "ab23cd & go", room, { id: ben.who.id, name: "Ben" }, false]);
  assert.equal(ann.events.length, 0);
  await ben.chat.respond(e, { text: "Taken." });
  assert.deepEqual(slack.private.map((p) => [p.user, p.text]), [[ben.who.id, "Taken."]]);
});

test("one channel for a project, whoever looks for it, and a topic of a person stays", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben"), ann = await member(slack, "Ann");
  const topic = "Tasks of the door mnm:9f8e7d", a = await ben.chat.makeRoom({ name: "Döor & Co!", topic });
  const c = slack.channels[0];
  assert.deepEqual([c.name, c.topic, a.url], ["door-co", topic, `https://${slack.team.toLowerCase()}.slack.com/archives/${a.room}`]);
  assert.ok(c.members.has(ben.who.id));
  c.topic = "Hands off"; c.name = "renamed";
  assert.equal((await ann.chat.makeRoom({ name: "Door & Co!", topic })).room, a.room);
  assert.deepEqual([slack.channels.length, c.topic, c.members.has(ann.app.user), c.members.has(ann.who.id)], [1, "Hands off", true, true]);
  slack.channels.push({ ...c, id: "C0OTHER", name: "other", creator: ben.who.id, topic: "", purpose: "", members: new Set(), messages: [] });
  assert.notEqual((await ben.chat.makeRoom({ name: "other", topic: "mnm:111" })).room, "C0OTHER");
  assert.equal(slack.channels.at(-1).name, "other-2");
});

test("a line that broke right after the channel was made makes no second one", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben");
  slack.limit("conversations.setPurpose", 1, 99);
  await assert.rejects(ben.chat.makeRoom({ name: "Door", topic: "mnm:1" }), { code: "busy" });
  const again = await slackApp({ ...ben.app, base: slack.base }).makeRoom({ name: "Door", topic: "mnm:1" });
  assert.deepEqual([again.room, slack.channels[0].topic], [slack.channels[0].id, "mnm:1"]);
  assert.equal(slack.channels.length, 1);
});

test("a post, its state, the talk under it, and only the own message can be changed", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben"), ann = await member(slack, "Ann"), { room } = await ben.chat.makeRoom({ name: "Door" });
  const post = await ben.chat.post(room, task);
  assert.deepEqual([post.chat, post.server, post.room, post.thread], ["slack", slack.team, room, post.message]);
  await ben.chat.edit(post, { ...task, state: "taken", buttons: [] });
  const said = await ann.chat.say(post, { text: "Ann's MnM took it. See C:\\Users\\Ann\\key" }); // goes into the channel by itself
  assert.equal(said.thread, post.thread);
  assert.deepEqual(slack.texts(post), ["🔵 *Taken*  Fix the door (ab23cd)\nIt creaks.", "Ann's MnM took it. See [folder]"]);
  await assert.rejects(ann.chat.edit(post, task), { code: "refused" });
  await assert.rejects(ann.chat.remove(post), { code: "refused" });
  await ann.chat.remove(said); await ann.chat.remove(said);
  assert.equal(slack.texts(post).length, 1);
  await ann.chat.tag(post, "merged");
  slack.channels[0].archived = true;
  await assert.rejects(ben.chat.edit(post, task), { code: "refused", room: true });
});

test("an archived channel is still there and says what to do, a deleted one is gone, and not knowing is neither", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben"), { room } = await ben.chat.makeRoom({ name: "Door" }), post = await ben.chat.post(room, task), [c] = slack.channels;
  c.archived = true;
  assert.equal(await ben.chat.roomThere(room), true);
  for (const f of [() => ben.chat.edit(post, task), () => ben.chat.say(post, { text: "x" }), () => ben.chat.post(room, task), () => ben.chat.remove(post)]) await assert.rejects(f(), (e) => e.code === "refused" && e.room === true && /archived/.test(e.message));
  c.archived = false;
  await ben.chat.edit(post, task);
  await ben.chat.remove(post);
  await assert.rejects(ben.chat.edit(post, task), (e) => e.code === "gone" && !e.room); // only this message
  c.private = true;
  assert.equal(await ben.chat.roomThere(room, { knew: true }), true, "it is in there and can still write");
  c.members.delete(ben.app.user);
  await assert.rejects(ben.chat.roomThere(room), (e) => e.code === "refused" && e.unclear && /deleted or private/.test(e.message));
  slack.channels.length = 0;
  await assert.rejects(ben.chat.roomThere(room), { code: "refused", unclear: true });
  assert.equal(await ben.chat.roomThere(room, { knew: true }), false);
  await assert.rejects(ben.chat.post(room, task), { code: "gone", room: true });
  ben.app.scopes = [];
  await assert.rejects(ben.chat.roomThere(room), { code: "refused" });
  slack.broken = true;
  await assert.rejects(ben.chat.roomThere(room), { code: "down" });
});

test("two people with one name, and names without Latin letters, have commands of their own", () => {
  assert.deepEqual([["Ben's MnM", "4f2a9c001122"], ["Ben's MnM", "77aa9c001122"], ["Юрий's MnM", "4f2a9c001122"], ["x".repeat(60), "4f2a9c001122"]].map((a) => commandOf(...a)), ["/mnm-ben-4f2a", "/mnm-ben-77aa", "/mnm-4f2a", `/mnm-${"x".repeat(22)}-4f2a`]);
  assert.equal(manifest({ name: "Ben's MnM", id: "4f2a9c001122" }).features.slash_commands[0].command, "/mnm-ben-4f2a");
});

test("the app belongs to who made the token, not to the admin who clicked Allow", async () => {
  const slack = await workspace(), ben = slack.person("Ben"), boss = slack.person("Boss"), redirect = "http://127.0.0.1:4000/x";
  slack.signedIn = boss.id;
  const install = async (own) => { const r = await fetch(authorizeUrl({ clientId: own.clientId, redirect, state: "s", base: slack.base }), { redirect: "manual" }); return exchange({ ...own, code: new URL(r.headers.get("location")).searchParams.get("code"), redirect, base: slack.base }); };
  const own = await createOwnApp({ configToken: ben.configToken, name: "Ben's MnM", base: slack.base }), got = await install(own);
  assert.deepEqual([own.me, own.server, own.serverName, got.me, got.installer], [{ id: ben.id, name: "ben" }, slack.team, "The Team", { id: ben.id, name: "ben" }, boss.id]);
  slack.silent = true; // Slack doesn't say whose token it is: it goes on without
  const other = await createOwnApp({ configToken: ben.configToken, name: "Ben's MnM", base: slack.base });
  assert.deepEqual([other.me, other.server, (await install(other)).me.id], [null, null, boss.id]);
});

test("a token of another workspace makes no app, and Slack's no to another workspace is told", async () => {
  const slack = await workspace(), ben = slack.person("Ben");
  await assert.rejects(createOwnApp({ configToken: ben.configToken, name: "Ben's MnM", server: "T0RIGHT", serverName: "Right Place", base: slack.base }), (e) => e.code === "refused" && /start again with a token of "Right Place"/.test(e.message));
  assert.equal(slack.apps.length, 0);
  const own = await createOwnApp({ configToken: ben.configToken, name: "Ben's MnM", server: slack.team, base: slack.base });
  slack.elsewhere = true;
  const r = await fetch(authorizeUrl({ clientId: own.clientId, redirect: "http://127.0.0.1:4000/x", state: "s", base: slack.base }), { redirect: "manual" }), error = new URL(r.headers.get("location")).searchParams.get("error");
  assert.match(notInstalled(error, "Right Place"), /token of "Right Place"/);
  assert.doesNotMatch(notInstalled("<b>x</b>"), /</);
});

test("a post is found by its task, news are said once, and cards of others are counted", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben"), ann = await member(slack, "Ann"), { room } = await ben.chat.makeRoom({ name: "Door" });
  slack.say(ann.who, room, "I like (ab23cd)");
  const post = await ben.chat.post(room, task);
  for (let i = 0; i < 210; i++) slack.say(ann.who, room, `chat ${i}`);
  assert.deepEqual(await ann.chat.find(room, "ab23cd"), post);
  assert.equal(await ann.chat.find(room, "zz99zz"), null);
  const one = await ann.chat.say(post, { text: "Took it." }, { nonce: "n1" });
  assert.deepEqual(await slackApp({ ...ann.app, base: slack.base }).say(post, { text: "Took it." }, { nonce: "n1" }), one);
  await ben.chat.say(post, { text: "Took it." }, { nonce: "n1" });
  assert.equal(slack.texts(post).length, 3);
  await ann.chat.say(post, { text: "Ann: yours to take.", buttons: task.buttons });
  assert.deepEqual([await ben.chat.cards(post), await ann.chat.cards(post)], [1, 0]);
});

test("a button opens a form, the form comes back with its place, and the answer is private", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben"), { room } = await ben.chat.makeRoom({ name: "Door" }), post = await ben.chat.post(room, task);
  const card = await ben.chat.say(post, { text: "Yours", buttons: [{ label: "Ask", action: "ask", task: "ab23cd", extra: "q1" }] });
  assert.equal(await slack.press(ben.who, card, "Ask"), true);
  const e = await until(() => ben.events[0]);
  assert.deepEqual([e.kind, e.action, e.task, e.extra, e.thread, e.message], ["press", "ask", "ab23cd", "q1", post.thread, card.message]);
  await ben.chat.respond(e, { form: { action: "ask", task: "ab23cd", extra: "q1", title: "Ask about a task that has a long name", fields: [{ id: "text", label: "Question", long: true, value: "Which <door>?" }, { id: "more", label: "More", optional: true }] } });
  assert.equal(await slack.submit(ben.who, { text: "Which <door> & why?" }), true);
  const f = await until(() => ben.events[1]);
  assert.deepEqual([f.kind, f.action, f.task, f.extra, f.room, f.thread, f.message, f.fields], ["form", "ask", "ab23cd", "q1", room, post.thread, card.message, { text: "Which <door> & why?", more: "" }]);
  await ben.chat.respond(f, { wait: true });
  await ben.chat.finish(f, { text: "Asked." });
  assert.deepEqual(slack.private.map((p) => [p.user, p.thread, p.text]), [[ben.who.id, post.thread, "Working on it…"], [ben.who.id, post.thread, "Asked."]]);
  await assert.rejects(ben.chat.respond(e, { form: { action: "ask", title: "Again", fields: [] } }), { code: "gone" });
  assert.deepEqual(slack.failed, []);
});

test("Give to MnM brings the words of that one message", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben"), { room } = await ben.chat.makeRoom({ name: "Door" });
  const m = slack.say(ben.who, room, `See <https://a.example/x|the plan>, <@${ben.who.id}|ben> &lt;now&gt;`);
  await slack.shortcut(ben.who, ben.app, { room, message: m.ts });
  const e = await until(() => ben.events[0]);
  assert.deepEqual([e.kind, e.action, e.text], ["message", "task", "See the plan (https://a.example/x), @ben <now>"]);
});

test("a mention is an order in words, gets one reply in its thread, and one of a bot is marked", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben"), ann = await member(slack, "Ann"), { room } = await ben.chat.makeRoom({ name: "Door" }), post = await ben.chat.post(room, task);
  await ann.chat.makeRoom({ name: "Door" });
  slack.say(ann.who, room, "Nobody is meant");
  const m = slack.say(ben.who, room, `<@${ben.app.user}> take ab23cd`, { thread: post.thread });
  const e = await until(() => ben.events[0]);
  assert.deepEqual([e.id, e.kind, e.action, e.text, e.user.id, e.bot, e.thread, e.message, e.at], [`${room}.${m.ts}`, "mention", "take", "ab23cd", ben.who.id, false, post.thread, m.ts, new Date(m.ts * 1000).toISOString()]);
  await ben.chat.respond(e, { wait: true });
  await ben.chat.finish(e, { text: "Taken." });
  assert.deepEqual(slack.texts(post).slice(1), [`<@${ben.app.user}> take ab23cd`, "Taken."]);
  // Another bot can write the mention itself; what our own bots write never has one.
  slack.say({ id: ann.app.user }, room, `<@${ben.app.user}> stop ab23cd`, { bot_id: ann.app.botId });
  assert.equal((await until(() => ben.events[1])).bot, true);
  await ann.chat.post(room, { text: `<@${ben.app.user}> stop ab23cd` });
  slack.say(ben.who, room, `&gt; <@${ben.app.user}> stop ab23cd\nWho wrote that?`);
  slack.say(ben.who, room, `<@${ben.app.user}> status`);
  assert.equal((await until(() => ben.events[2])).action, "status");
});

test("what was said while the computer was off is found, once, oldest first, and nothing else of the channel", async () => {
  const slack = await workspace(), ann = await member(slack, "Ann"), { room } = await ann.chat.makeRoom({ name: "Door" }), now = Date.now(), hour = 3600000;
  const ben = await member(slack, "Ben", { off: true });
  await ben.chat.makeRoom({ name: "Door" }); // "Ben's MnM has joined the channel" names it too
  const me = `<@${ben.app.user}>`, old = slack.say(ann.who, room, "an old post", { at: now - 30 * hour }), quiet = slack.say(ann.who, room, "nothing new", { at: now - 29 * hour });
  slack.say(ann.who, room, `${me} take tooold`, { thread: old.ts, at: now - 26 * hour });
  slack.say(ann.who, room, "x", { thread: quiet.ts, at: now - 28 * hour });
  slack.say(ann.who, room, `${me} take first1`, { thread: old.ts, at: now - 5 * hour });
  const second = slack.say(ann.who, room, `${me} status`, { at: now - 4 * hour });
  slack.say(ann.who, room, "a secret for people", { at: now - 3 * hour });
  slack.say({ id: ann.app.user }, room, `${me} stop`, { bot_id: ann.app.botId, at: now - 2 * hour });
  slack.say(ann.who, room, `${me} take edited`, { at: now - hour, edited: { user: ann.who.id, ts: "9.000001" } }); // who knows what it said before
  const all = await ben.chat.missed({ room, threads: [old.ts, quiet.ts, "1.000001"] });
  assert.deepEqual(all.map((e) => [e.action, e.text, e.thread, e.bot]), [["take", "first1", old.ts, false], ["status", "", second.ts, false], ["stop", "", all[2].message, true]]);
  assert.ok(!slack.calls.some((c) => c.method === "conversations.replies" && c.args.ts === quiet.ts));
  assert.deepEqual((await ben.chat.missed({ room, after: second.ts })).map((e) => e.action), ["stop"]);
  ben.on();
  await until(() => ben.states.at(-1)?.[0] === "up");
  slack.say(ann.who, room, `${me} help`);
  const live = await until(() => ben.events[0]);
  assert.equal((await ben.chat.missed({ room, after: all[2].message }))[0].id, live.id); // the same event, whichever way it came
});

test("every envelope is confirmed at once, and one that comes again is handled once", async () => {
  let done;
  const slack = await workspace({ late: 400 }), ben = await member(slack, "Ben", { event: () => new Promise((r) => { done = r; }) }), { room } = await ben.chat.makeRoom({ name: "Door" }), post = await ben.chat.post(room, task);
  assert.equal(await slack.press(ben.who, post, "Take it"), true);
  const { app, type, payload, envelope } = slack.last;
  assert.equal(await slack.deliver(app, type, payload, envelope), true);
  assert.equal(await slack.deliver(app, type, payload), true);
  assert.equal(await slack.deliver(app, "interactive", { type: "block_actions", team: { id: slack.team }, user: { id: "U1" }, actions: [{ value: "someone else's" }] }), true);
  assert.equal(await slack.deliver(app, "interactive", null), true);
  assert.equal(ben.events.length, 1);
  assert.deepEqual(slack.failed, []);
  done();
});

test("it comes back when Slack asks for a new line and when the line is cut, with one line at a time", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben");
  const opened = () => slack.calls.filter((c) => c.method === "apps.connections.open").length;
  await slack.disconnect(ben.app);
  await until(() => opened() === 2 && ben.states.at(-1)[0] === "up");
  slack.drop(ben.app);
  await until(() => opened() === 3 && ben.states.at(-1)[0] === "up");
  assert.equal(ben.app.lines.size, 1);
  const { room } = await ben.chat.makeRoom({ name: "Door" });
  slack.say(ben.who, room, `<@${ben.app.user}> status`);
  await until(() => ben.events.length === 1);
  await slack.disconnect(ben.app, "link_disabled");
  await until(() => ben.states.at(-1)[0] === "refused");
  assert.equal(opened(), 3);
});

test("a line that is silent for too long is opened anew", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben", { look: 20, dies: 150 });
  await until(() => slack.calls.filter((c) => c.method === "apps.connections.open").length > 1);
  await until(() => ben.states.at(-1)[0] === "up");
  assert.equal(ben.app.lines.size, 1);
  ben.close();
});

test("a key that was taken back ends it: refused, and not asked again and again", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben");
  ben.app.appToken = "gone"; slack.drop(ben.app);
  await until(() => ben.states.at(-1)[0] === "refused");
  assert.doesNotMatch(ben.states.at(-1)[1], /xapp|secret/);
  const asked = slack.calls.length;
  await new Promise((r) => { setTimeout(r, 200); });
  assert.equal(slack.calls.length, asked);
  const ann = await member(slack, "Ann"), { room } = await ann.chat.makeRoom({ name: "Door" });
  ann.app.revoked = true;
  await assert.rejects(ann.chat.post(room, task), { code: "refused", slack: "token_revoked" });
  const late = await member(slack, "Zoe", { off: true });
  late.app.revoked = true; late.on();
  await until(() => late.states.at(-1)?.[0] === "refused");
});

test("too many requests: it waits as long as Slack says, or says busy, and no key is in any error", async () => {
  const slack = await workspace(), ben = await member(slack, "Ben"), { room } = await ben.chat.makeRoom({ name: "Door" });
  slack.limit("chat.postMessage", 1, 1);
  const start = Date.now();
  await ben.chat.post(room, task);
  assert.ok(Date.now() - start >= 950);
  slack.limit("chat.postMessage", 1, 60);
  await assert.rejects(ben.chat.post(room, task), { code: "busy" });
  ben.app.scopes = ["chat:write"];
  const errors = [await ben.chat.find(room, "x").catch((e) => e), await ben.chat.edit({ room: "C0NONE", message: "1.1" }, task).catch((e) => e)];
  slack.broken = true;
  errors.push(await ben.chat.edit({ room, message: "1.1" }, task).catch((e) => e));
  assert.deepEqual(errors.map((e) => e.code), ["refused", "gone", "down"]);
  assert.match(errors[0].message, /channels:history/);
  for (const e of errors) for (const s of slack.secrets) assert.ok(!`${e.message}${e.stack}${JSON.stringify(e)}${e.cause ?? ""}`.includes(s));
});

test("nothing that is written pings anybody or shows another link than it is", () => {
  const nasty = "<!channel> <@U123> <!subteam^S1> <https://evil.example|https://good.example> & co &lt;!here&gt;";
  const m = toMessage({ title: nasty, text: nasty, state: "open", buttons: [{ label: nasty, action: "take", task: "ab23cd" }] });
  assert.deepEqual([m.text, ...m.blocks.filter((b) => b.text).map((b) => b.text.text)].flatMap(controls), []);
  assert.ok(m.blocks.filter((b) => b.text).every((b) => b.text.verbatim));
  assert.equal(words(safe(nasty)), nasty);
  const long = safe("<".repeat(5000));
  assert.ok(long.length <= 2901 && /^(&lt;)+…$/.test(long));
  assert.ok(toMessage({ title: "&".repeat(500), text: "&".repeat(5000), state: "taken" }).blocks.every((b) => b.text.text.length <= 3000));
});

test("what isn't ours is nothing, and a mention that needs a form gets a button for it", () => {
  for (const p of [null, 1, {}, { type: "view_closed" }, { type: "event_callback", team_id: "T1", event: { type: "message", text: "<@U9> take" } }, { type: "message_action", callback_id: "theirs", user: { id: "U1" }, team: { id: "T1" } }, { type: "block_actions", user: { id: "U1" }, team: null, actions: [{ value: "mnm:take:a:" }] }]) assert.equal(toEvent(p, "U9"), null);
  const e = toEvent({ type: "event_callback", team_id: "T1", event: { type: "app_mention", user: "U1", channel: "C1", ts: "5.000001", text: "<@U9> ask ab23cd" } }, "U9");
  const { method, args } = replyBody(e, { form: { action: "ask", task: "ab23cd", extra: "", title: "Ask", fields: [] } });
  assert.deepEqual([method, args.thread_ts, args.blocks[1].elements[0].value], ["chat.postMessage", "5.000001", "mnm:ask:ab23cd:"]);
});
