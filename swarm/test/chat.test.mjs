// Connecting one's own bot: from a token to a running bot, waiting for somebody else over a restart, Slack's way back from the browser, who may, and that no key gets out.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { advance, cancel, connect, installed, lock, off, overview, watchChats } from "../app/chat.mjs";
import { startServer } from "../app/server.mjs";
import * as A from "../mnm/chat/account.mjs";
import { discordBot } from "../mnm/chat/gateway.mjs";
import * as refs from "../mnm/tasks/refs.mjs";
import { ALL, fakeDiscord } from "./fake-discord.mjs";
import { git, repo, tmp } from "./repos.mjs";

const ANN = "900000000000000001", BEN = "900000000000000002";
let n = 0, d, opened, world, home;
before(async () => { d = await fakeDiscord(); });
after(async () => { await d.close(); });
beforeEach(() => {
  process.env.MNM_HOME = home = path.join(tmp, `home${++n}`);
  opened = [];
  const pause = { first: 2, most: 20, steady: 60000, patience: 2000 };
  world = { fit: null, github: async () => { throw new Error("not in a test"); }, browse: (url) => opened.push(url), base: { discord: d.base }, openChat: async (e) => discordBot({ token: A.secretOf(e).token, server: e.server, me: e.me, base: d.base, pause }) };
});
const until = async (f, what) => { for (let i = 0; i < 400; i++) { const v = await f(); if (v) return v; await new Promise((ok) => setTimeout(ok, 10)); } throw new Error(`${what} never happened`); };
const project = (from = repo({ "a.js": "1" })) => {
  const hub = path.join(tmp, `hub${++n}`), root = path.join(tmp, `shop${n}`);
  git(tmp, "clone", "-q", "--bare", from, hub);
  git(tmp, "clone", "-q", hub, root);
  return git(root, "rev-parse", "--show-toplevel");
};
const app = (more) => d.app({ name: "Ann's MnM", owner: { id: ANN, username: "ann", global_name: "Ann" }, ...more });
const everything = () => (fs.existsSync(home) ? fs.readdirSync(home, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => fs.readFileSync(path.join(f.parentPath, f.name), "latin1")).join("\n") : "");

test("a token is all it takes: the server, the owner, the room and the project are found, and the key is only in the vault", async () => {
  const root = project(), a = app(), server = d.server({ name: "Workshop" });
  d.join(a, server);
  assert.deepEqual(await connect({ chat: "discord", project: root }, world), { need: "key", place: "" });
  const now = await connect({ chat: "discord", project: root, key: a.token }, world);
  assert.equal(now.step, "done", now.error);
  assert.deepEqual(opened, [], "it was in the server already, so there is nothing to click");
  const s = A.load(), id = A.idOf("discord", server);
  assert.deepEqual([s.bots[id].me, s.bots[id].bot.app, s.setups], [{ id: ANN, name: "Ann" }, a.id, {}]);
  const room = await refs.room(root);
  assert.deepEqual([room.server, room.room, s.projects[root].room], [server, d.channels.get(room.room).id, room.room]);
  assert.ok(!everything().includes(a.token), "the token is in no file as it is");
  assert.ok(!JSON.stringify(await overview(root)).includes(a.token));
  assert.equal((await overview(root)).here, id);
});

test("a second project needs nothing at all", async () => {
  const a = app(), server = d.server();
  d.join(a, server);
  await connect({ chat: "discord", project: project(), key: a.token }, world);
  const second = project(repo({ "b.js": "2" }));
  assert.equal((await connect({ chat: "discord", project: second }, world)).step, "done");
  assert.equal(A.load().projects[second].server, server);
});

test("who joins a project is sent to its server, waits there for somebody who may add bots, and a restart loses nothing", async () => {
  const root = project(), a = app(), server = d.server(), other = d.server();
  d.join(a, server);
  await connect({ chat: "discord", project: root, key: a.token }, world);
  const room = (await refs.room(root)).room, forums = () => [...d.channels.values()].filter((c) => c.guild_id === server && c.type === 15).length;
  // Ben, on his own computer, with a bot that is only somewhere else yet.
  process.env.MNM_HOME = path.join(tmp, `ben${n}`);
  const mine = path.join(tmp, `ben-shop${n}`), b = app({ name: "Ben's MnM", owner: { id: BEN, username: "ben" } });
  git(tmp, "clone", "-q", git(root, "remote", "get-url", "origin"), mine);
  d.join(b, other);
  const now = await connect({ chat: "discord", project: mine, key: b.token }, world);
  assert.equal(now.step, "server");
  assert.match(now.url, new RegExp(`guild_id=${server}&disable_guild_select=true`));
  assert.deepEqual(opened, [now.url]);
  assert.equal((await advance("discord", world)).step, "server", "nobody let it in yet");
  assert.equal(A.load().setups.discord.step, "server", "written down, so another process can go on");
  const stop = watchChats({ world, every: 20, t3: async () => "[]" });
  try {
    d.join(b, server);
    await until(() => A.load().bots[A.idOf("discord", server)] && !A.load().setups.discord, "going on by itself");
    await until(() => d.online(b), "Ben's bot");
    assert.deepEqual([Object.values(A.load().projects)[0].room, forums()], [room, 1], "the same room, not a second one");
  } finally { await stop(); }
  await until(() => !d.online(b), "stopping");
});

test("of several servers one has to be chosen, and what can't work is said before anything is kept", async () => {
  const root = project(), a = app(), one = d.server({ name: "One" }), two = d.server({ name: "Two" });
  d.join(a, one); d.join(a, two);
  const now = await connect({ chat: "discord", project: root, key: a.token }, world);
  assert.deepEqual([now.step, now.servers.map((s) => s.name)], ["choose", ["One", "Two"]]);
  assert.equal((await connect({ chat: "discord", project: root, server: two }, world)).step, "done");
  assert.equal((await refs.room(root)).server, two);
  await assert.rejects(connect({ chat: "slack", project: root }, world), /in Discord already, in Two/);
  const web = app(); web.endpoint = "https://example.com";
  await assert.rejects(connect({ chat: "discord", project: root, key: web.token }, world), /Interactions Endpoint URL/);
  const wrong = "not.a.token-that-works-anywhere";
  await assert.rejects(connect({ chat: "discord", project: root, key: wrong }, world), (e) => /doesn't accept this bot token/.test(e.message) && !e.message.includes(wrong));
  await assert.rejects(connect({ chat: "discord", project: repo({ "c.js": "3" }), key: a.token }, world), /no remote/);
});

test("a permission that is missing is said, and once it is there the rest goes by itself", async () => {
  const root = project(), a = app(), server = d.server();
  d.join(a, server, ALL & ~(1n << 4n));
  const now = await connect({ chat: "discord", project: root, key: a.token }, world);
  assert.deepEqual([now.step, /Manage Channels/.test(now.error)], ["room", true]);
  d.join(a, server);
  assert.equal((await advance("discord", world)).step, "done");
});

const slackWorld = () => {
  const asked = [], answers = {
    "apps.manifest.create": { ok: true, app_id: "A1", app_token: "xapp-1-secretapp", credentials: { client_id: "1.2", client_secret: "secretclient" } },
    "oauth.v2.access": { ok: true, token_type: "bot", access_token: "xoxb-secretbot", app_id: "A1", bot_user_id: "UBOT1234", team: { id: "T0123", name: "Workshop" }, authed_user: { id: "UANN1234" } },
  };
  return { asked, answers, w: { ...world, fetch: async (url, o) => { const m = String(url).split("/api/")[1]; asked.push([m, String(o.body)]); return new Response(JSON.stringify(answers[m] ?? { ok: false, error: "not_allowed_token_type" })); }, base: {}, openChat: async (e) => ({ chat: "slack", server: e.server, makeRoom: async () => ({ room: "C0123", url: "https://workshop.slack.com/archives/C0123" }) }) } };
};
const CONFIG = "xoxe.xoxp-1-secretconfig";

test("Slack: one key and one click. The way back takes only the link of a setup that was started here, once", async () => {
  const root = project(), { asked, w } = slackWorld();
  await assert.rejects(installed({ state: "x".repeat(32), code: "c" }, w), { status: 403 }, "nothing was started here");
  const now = await connect({ chat: "slack", project: root, key: CONFIG }, w), state = new URL(now.url).searchParams.get("state");
  assert.deepEqual([now.step, opened], ["install", [now.url]]);
  assert.match(new URL(now.url).searchParams.get("redirect_uri"), /^http:\/\/127\.0\.0\.1:47821\//);
  for (const bad of [undefined, "", state.slice(1), `${state}x`, "y".repeat(state.length)]) await assert.rejects(installed({ state: bad, code: "c" }, w), { status: 403 });
  await assert.rejects(installed({ state, error: "access_denied" }, w), /didn't add the app/);
  assert.ok(!asked.some(([m]) => m === "oauth.v2.access"), "no code was used so far");
  await assert.rejects(installed({ state, code: "c" }, w), { status: 403 }, "a link works once, also after a no");
  const link = () => new URL(A.load().setups.slack.url).searchParams.get("state"), first = link();
  await assert.rejects(installed({ state: first, code: "c" }, { ...w, now: () => Date.now() + 11 * 60000 }), { status: 403 }, "and for 10 minutes");
  await advance("slack", { ...w, now: () => Date.now() + 9 * 60000 });
  assert.notEqual(link(), first, "MnM shows a new one in time");
  assert.equal((await installed({ state: link(), code: "c" }, w)).step, "done");
  assert.deepEqual([A.load().bots["slack:T0123"].me.id, A.load().projects[root].room], ["UANN1234", "C0123"]);
  assert.deepEqual(A.secretOf({ id: "slack:T0123", chat: "slack" }), { botToken: "xoxb-secretbot", appToken: "xapp-1-secretapp" });
  for (const x of ["secretconfig", "secretbot", "secretapp", "secretclient"]) assert.ok(!everything().includes(x), x);
});

test("Slack: a token or an installation in the wrong workspace means a new token, and the right workspace is named", async () => {
  const root = project(), { asked, answers, w } = slackWorld(), link = () => new URL(A.load().setups.slack.url).searchParams.get("state");
  await refs.changeRoom(root, () => ({ v: 1, chat: "slack", server: "T9999", serverName: "Theirs", room: "C9", url: "", making: null }));
  assert.deepEqual(await connect({ chat: "slack", project: root }, w), { need: "key", place: "Theirs" });
  answers["auth.test"] = { ok: true, user_id: "UANN1234", user: "ann", team_id: "T0123", team: "Workshop" };
  await assert.rejects(connect({ chat: "slack", project: root, key: CONFIG }, w), /token of "Theirs"/);
  assert.ok(!asked.some(([m]) => m === "apps.manifest.create"), "nothing was made");
  delete answers["auth.test"]; // Slack doesn't say whose token it is
  for (const back of [() => ({ code: "c" }), () => ({ error: "invalid_team_for_non_distributed_app" })]) {
    await connect({ chat: "slack", project: root, key: CONFIG }, w);
    await assert.rejects(installed({ state: link(), ...back() }, w), /[Ss]tart again with a token of "?Theirs/);
    assert.equal((await overview()).setups[0].refused, true);
    assert.deepEqual(await connect({ chat: "slack", project: root }, w), { need: "key", place: "Theirs" }, "so a new one is asked for");
  }
  assert.deepEqual(A.load().bots, {});
});

test("Slack: whoever made the token is the owner, also when an admin clicks Allow. When nobody can know, it is said", async () => {
  const { answers, w } = slackWorld(), link = () => new URL(A.load().setups.slack.url).searchParams.get("state");
  answers["auth.test"] = { ok: true, user_id: "UANN1234", user: "ann", team_id: "T0123", team: "Workshop" };
  answers["oauth.v2.access"].authed_user.id = "UADMIN12";
  await connect({ chat: "slack", project: project(), key: CONFIG }, w);
  await installed({ state: link(), code: "c" }, w);
  assert.deepEqual([(await overview()).bots[0].me.id, (await overview()).bots[0].guessed], ["UANN1234", false]);
  delete answers["auth.test"];
  await off();
  await connect({ chat: "slack", project: project(), key: CONFIG }, w);
  await installed({ state: link(), code: "c" }, w);
  assert.deepEqual([(await overview()).bots[0].me.id, (await overview()).bots[0].guessed], ["UADMIN12", true]);
});

test("cancelling a setup leaves the bots that work alone, also in the middle of a step", async () => {
  const a = app(), server = d.server(), id = A.idOf("discord", server), root = project();
  d.join(a, server);
  await connect({ chat: "discord", project: root, key: a.token }, world);
  A.setup("discord", { root: project(), at: "now", step: "server", server: "900000000000000077", me: { id: ANN, name: "Ann" } }, { token: a.token });
  const step = advance("discord", world);
  cancel("discord");
  await step;
  const s = A.load();
  assert.deepEqual([Object.keys(s.bots), Object.keys(s.projects), s.setups], [[id], [root], {}]);
  assert.equal(A.secretOf({ id, chat: "discord" }).token, a.token);
});

test("a dead key is asked for again, and the approved people stay", async () => {
  const a = app(), server = d.server(), id = A.idOf("discord", server), root = project();
  d.join(a, server);
  await connect({ chat: "discord", project: root, key: a.token }, world);
  A.allow(id, { id: BEN, name: "Ben" });
  const old = a.token, before_ = A.load().bots[id].at;
  a.token = `${old.slice(0, -6)}newone`;
  assert.equal((await connect({ chat: "discord", project: root }, world)).need, "key");
  assert.equal((await connect({ chat: "discord", project: root, key: a.token }, world)).step, "done");
  assert.deepEqual([A.load().bots[id].people.map((p) => p.id), A.secretOf({ id, chat: "discord" }).token, A.load().bots[id].at !== before_], [[BEN], a.token, true]);
  d.servers.get(server).bots.delete(a.id);
  const out = await connect({ chat: "discord", project: root }, world);
  assert.deepEqual([out.step, out.url.includes(`guild_id=${server}`)], ["server", true], "thrown out of the server: the invitation again");
});

test("a deleted forum is made again, and a project moves only when its place is gone or the person says so", async () => {
  const a = app(), one = d.server({ name: "One" }), two = d.server({ name: "Two" }), root = project(), room = async () => (await refs.room(root)).room;
  d.join(a, one);
  await connect({ chat: "discord", project: root, key: a.token }, world);
  const first = await room();
  assert.equal((await connect({ chat: "discord", project: root }, world)).step, "done");
  assert.equal(await room(), first, "it is still there");
  d.channels.delete(first);
  assert.equal((await connect({ chat: "discord", project: root }, world)).step, "done");
  const second = await room();
  assert.notEqual(second, first);
  assert.ok(d.channels.has(second));
  const { w } = slackWorld(), both = { ...w, base: world.base, openChat: async (e) => (e.chat === "slack" ? w : world).openChat(e) };
  await assert.rejects(connect({ chat: "slack", project: root }, both), /in Discord already[^]*--move/);
  d.join(a, two);
  await assert.rejects(connect({ chat: "discord", project: root, server: "Two" }, world), /in One/);
  assert.equal((await connect({ chat: "discord", project: root, server: "Two", move: true }, world)).step, "done");
  assert.deepEqual([(await refs.room(root)).server, A.load().projects[root].server], [two, two]);
  d.channels.delete(await room());
  assert.deepEqual(await connect({ chat: "slack", project: root }, both), { need: "key", place: "" }, "its forum is gone, so another chat is fine");
});

test("Slack can't tell deleted from private: only who was in the channel calls it gone, and --move leaves it within the same workspace", async () => {
  const { w, answers } = slackWorld(), root = project(), was = [];
  let gone = false, made = 0;
  Object.assign(answers, { "auth.test": { ok: true, team_id: "T0123", team: "Workshop", user_id: "UBOT1234", bot_id: "B1" }, "apps.connections.open": { ok: true, url: "wss://x" } });
  const all = { ...w, base: world.base, openChat: async (e) => ({ chat: "slack", server: e.server, makeRoom: async () => ({ room: `C${++made}`, url: "", note: "Something small." }),
    roomThere: async (room, { knew = false } = {}) => { was.push(knew); if (!gone) return true; if (knew) return false; throw Object.assign(new Error("deleted or private"), { code: "refused", room: true, unclear: true }); } }) };
  const now = await connect({ chat: "slack", project: root, key: CONFIG }, all);
  assert.equal((await installed({ state: new URL(now.url).searchParams.get("state"), code: "c" }, all)).step, "done");
  assert.equal((await refs.room(root)).room, "C1");
  assert.equal((await overview(root)).bots[0].projects[0].note, "Something small.");
  const elsewhere = (room) => { const s = A.load(); s.projects[root].room = room; fs.writeFileSync(path.join(home, "chat.json"), JSON.stringify(s)); };
  gone = true;
  assert.deepEqual(await connect({ chat: "discord", project: root }, { ...all, fetch: undefined }), { need: "key", place: "" }, "it was in there, so it is gone");
  assert.equal(was.at(-1), true);
  elsewhere("C99");
  await assert.rejects(connect({ chat: "discord", project: root }, { ...all, fetch: undefined }), /in Slack already/);
  assert.equal(was.at(-1), false);
  assert.match((await connect({ chat: "slack", project: root }, all)).error, /deleted or private/);
  assert.equal((await connect({ chat: "slack", project: root, move: true }, all)).step, "done");
  assert.equal((await refs.room(root)).room, "C2");
});

test("a room that somebody else made anew gets into the panel's link", async () => {
  const a = app(), server = d.server(), root = project();
  d.join(a, server);
  await connect({ chat: "discord", project: root, key: a.token }, world);
  const stop = watchChats({ world, every: 20, follow: 50, startBot: async () => ({ stop() {} }) }), url = `https://discord.com/channels/${server}/900000000000000088`;
  try {
    await refs.changeRoom(root, (r) => ({ ...r, room: "900000000000000088", url }));
    await until(() => A.load().projects[root].url === url && A.load().projects[root].room === "900000000000000088", "the new link");
  } finally { await stop(); }
});

test("somebody moved a project to another server: the same bot is let in there, and its other projects stay", async () => {
  const a = app(), one = d.server({ name: "One" }), two = d.server({ name: "Two" }), root = project(), stays = project(repo({ "c.js": "3" }));
  d.join(a, one);
  await connect({ chat: "discord", project: root, key: a.token }, world);
  await connect({ chat: "discord", project: stays }, world);
  const of = async (x) => (await overview(root)).bots.flatMap((b) => b.projects).find((p) => p.project === x), kept = A.load().projects[stays];
  const stop = watchChats({ world, every: 100, follow: 400, startBot: async () => ({ stop() {} }) }), old = await refs.room(root);
  try {
    // A room like the one that somebody else's MnM makes there.
    const b = app({ name: "Ben's MnM", owner: { id: BEN, username: "ben" } });
    d.join(b, two);
    const { ensureRoom } = await import("../mnm/chat/bot.mjs");
    await ensureRoom(root, { id: "be4be4be4be4", name: "Ben" }, discordBot({ token: b.token, server: two, me: { id: BEN, name: "Ben" }, base: d.base }), { refs, serverName: "Two", move: true });
    assert.notEqual((await refs.room(root)).room, old.room);
    await until(async () => (await of(root)).moved, "seeing that it moved");
    assert.deepEqual([(await of(root)).moved, (await of(stays)).moved], [{ chat: "discord", name: "Discord", serverName: "Two" }, null]);
    const now = await connect({ chat: "discord", project: root }, world);
    assert.equal(now.step, "server", "no new key");
    assert.match(now.url, new RegExp(`client_id=${a.id}&.*guild_id=${two}`));
    assert.deepEqual(opened, [now.url]);
    d.join(a, two);
    assert.equal((await advance("discord", world)).step, "done");
    assert.equal(A.load().projects[root].server, two);
    assert.equal((await of(root)).moved, null);
    assert.deepEqual(A.load().projects[stays], kept);
    assert.ok(A.entry(A.idOf("discord", one)));
    // From Discord to Slack it needs a key, and nothing that works is lost by asking.
    await refs.changeRoom(stays, (r) => ({ ...r, chat: "slack", server: "T0CLUB", serverName: "The club", room: "C1" }));
    await until(async () => (await of(stays)).moved?.chat === "slack", "seeing the move to Slack");
    assert.deepEqual(await connect({ chat: "slack", project: stays }, world), { need: "key", place: "The club" });
    assert.deepEqual(A.load().projects[stays], kept);
  } finally { await stop(); }
});

test("what stops one project is shown with it", async () => {
  const a = app(), server = d.server(), root = project();
  d.join(a, server);
  await connect({ chat: "discord", project: root, key: a.token }, world);
  const stop = watchChats({ world, every: 20, startBot: async () => ({ stop() {}, troubles: () => ({ [root]: "The forum can't be written in." }) }) });
  try { await until(async () => (await overview()).bots[0].projects[0].trouble === "The forum can't be written in.", "the reason"); } finally { await stop(); }
});

test("Slack doesn't lead back: the bot's token by hand, with the owner's own id", async () => {
  const root = project(), { answers, w } = slackWorld(), by = (more) => connect({ chat: "slack", project: root, key: "xoxb-secretbot", ...more }, w);
  await assert.rejects(by({ me: "UANN1234" }), /first needs an app configuration token/);
  await connect({ chat: "slack", project: root, key: CONFIG }, w);
  assert.match((await overview()).setups[0].byHand, /apps\/A1\/oauth$/);
  await assert.rejects(by(), /member ID/);
  answers["auth.test"] = { ok: true, user_id: "UBOT1234", user: "mnm", team_id: "T0123", team: "Workshop", url: "https://workshop.slack.com/" };
  assert.equal((await by({ me: "UANN1234" })).step, "done");
  assert.equal(A.load().bots["slack:T0123"].me.id, "UANN1234");
});

test("only a person's id is approved, and the people stay when the same owner connects again", () => {
  const who = { chat: "discord", server: "900000000000000009", serverName: "Club", me: { id: ANN, name: "Ann" }, bot: { id: "900000000000000005", name: "b", app: "1" } }, { id } = A.add(who, { token: "a" });
  for (const bad of ["ben", "@ben", "U012AB3CD", "", undefined, who.bot.id]) assert.throws(() => A.allow(id, { id: bad, name: "Ben" }));
  A.allow(id, { id: BEN, name: "Ben\u202e" });
  assert.deepEqual(A.load().bots[id].people, [{ id: BEN, name: "Ben" }]);
  assert.equal(A.add(who, { token: "b" }).people.length, 1);
  assert.equal(A.add({ ...who, me: { id: BEN, name: "Ben" } }, { token: "c" }).people.length, 0, "another owner approves people anew");
  assert.throws(() => A.allow("discord:1", { id: BEN }), { status: 404 });
});

test("off takes the bot away, its key, and its id out of the repo, also when the remote is gone", async () => {
  const root = project(), a = app(), server = d.server(), id = A.idOf("discord", server);
  d.join(a, server);
  await connect({ chat: "discord", project: root, key: a.token }, world);
  const mine = refs.me().id, stop = watchChats({ world, every: 20, t3: async () => "[]" });
  try {
    await until(async () => d.online(a) && (await refs.room(root)).bots.includes(mine), "the bot writing itself in");
    assert.equal((await overview()).bots[0].state, "up");
    assert.equal(await off("discord"), 1);
    await until(() => !d.online(a), "stopping");
    assert.deepEqual([(await refs.room(root)).bots, A.load().bots, A.load().projects], [[], {}, {}]);
    assert.throws(() => A.secretOf({ id, chat: "discord" }), /gone/);
  } finally { await stop(); }
  await connect({ chat: "discord", project: root, key: a.token }, world);
  git(root, "remote", "set-url", "origin", path.join(tmp, "nowhere"));
  assert.equal(await off("discord"), 1);
  assert.deepEqual(A.load().bots, {});
});

test("two servers never run one bot, and one that died makes way", () => {
  let t = 1000;
  const file = path.join(home, "chat.lock"), a = lock(file, { now: () => t }), b = lock(file, { now: () => t });
  assert.deepEqual([a.hold(), b.hold(), a.hold()], [true, false, true]);
  t += 31000;
  assert.deepEqual([b.hold(), a.hold()], [true, false]);
  a.leave();
  assert.equal(a.hold(), false, "leaving only gives up what is one's own");
  b.leave();
  assert.equal(a.hold(), true);
});

test("without a bot, given work is still looked after", async () => {
  let ticks = 0;
  fs.mkdirSync(path.join(home, "tasks"), { recursive: true });
  const stop = watchChats({ world, every: 20, work: { tick: async () => { ticks++; } } });
  await until(() => ticks, "a look");
  await stop();
});

test("the server's routes: guards, the page after Slack, tasks, and no key comes back", async (t) => {
  const root = project(), a = app(), club = d.server(), { w } = slackWorld();
  d.join(a, club);
  const server = await startServer(0, { world }), { port } = server.address();
  t.after(() => { server.closeAllConnections(); server.close(); });
  const call = (method, url, body, headers = { "X-MnM": "1" }) => new Promise((ok, no) => {
    const req = http.request({ host: "127.0.0.1", port, method, path: url, headers }, (res) => { let text = ""; res.on("data", (c) => (text += c)); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, text, json: res.headers["content-type"].includes("json") ? JSON.parse(text) : null })); });
    req.on("error", no); req.end(body && JSON.stringify(body));
  });
  for (const at of ["start", "key", "people", "off"]) {
    assert.equal((await call("POST", `/api/chat/${at}`, {}, {})).status, 403, `${at} without X-MnM`);
    assert.equal((await call("POST", `/api/chat/${at}`, {}, { "X-MnM": "1", Origin: "http://localhost:3000" })).status, 403, `${at} from another page`);
    assert.equal((await call("POST", `/api/chat/${at}`, {})).status, 400, `${at} with nothing`);
  }
  assert.equal((await call("GET", "/api/chat", null, { Host: "evil.example" })).status, 403);
  assert.deepEqual((await call("POST", "/api/chat/start", { chat: "discord", project: root })).json, { need: "key", place: "" });
  assert.deepEqual(opened, ["https://discord.com/developers/applications?new_application=true"], "the page opens by itself");
  const done = await call("POST", "/api/chat/key", { chat: "discord", project: root, key: a.token }), id = A.idOf("discord", club);
  assert.equal(done.json.step, "done");
  const people = await call("POST", "/api/chat/people", { id, user: BEN, name: "Ben", allow: true });
  assert.deepEqual(people.json.bots[0].people, [{ id: BEN, name: "Ben" }]);
  assert.deepEqual((await call("POST", "/api/chat/people", { id, user: BEN, allow: false })).json.bots[0].people, []);
  await refs.create(root, { title: "Fix the door" });
  const tasks = (await call("GET", `/api/tasks?project=${encodeURIComponent(root)}`)).json.tasks;
  assert.deepEqual(tasks.map((x) => [x.title, x.waitingOn]), [["Fix the door", "whoever takes it"]]);
  const seen = await call("GET", `/api/chat?project=${encodeURIComponent(root)}`);
  assert.equal(seen.json.here, id);
  for (const r of [done, people, seen]) assert.ok(!r.text.includes(a.token));
  // Any website can have a browser ask for these with a picture or a link. T3 Code's own fetches are cross-site too, but in mode cors.
  const from = (site, mode) => ({ "Sec-Fetch-Site": site, "Sec-Fetch-Mode": mode });
  for (const url of ["/api/chat", `/api/tasks?project=${encodeURIComponent(root)}`, "/api/rules?project=x", "/api/share?project=x"]) {
    for (const [site, mode] of [["cross-site", "no-cors"], ["same-site", "no-cors"], ["cross-site", "navigate"]]) assert.equal((await call("GET", url, null, from(site, mode))).status, 403, `${url} ${site} ${mode}`);
  }
  for (const [site, mode] of [["cross-site", "cors"], ["same-origin", "no-cors"], ["none", "navigate"]]) assert.equal((await call("GET", "/api/chat", null, from(site, mode))).status, 200, `${site} ${mode}`);
  assert.equal((await call("GET", "/", null, from("cross-site", "navigate")).catch(() => ({ status: 200 }))).status, 200);
  assert.equal((await call("POST", "/api/chat/off", { id: "discord" })).status, 400, "never all bots of a chat by its name");
  assert.equal((await call("POST", "/api/chat/cancel", { chat: "discord" })).json.bots.length, 1);
  assert.deepEqual((await call("POST", "/api/chat/off", { id })).json.bots, []);

  const page = await call("GET", "/api/chat/slack?state=%3Cscript%3E&code=x", null, {});
  assert.equal(page.status, 403);
  assert.match(page.headers["content-security-policy"], /default-src 'none'; frame-ancestors 'none'/);
  assert.equal(page.headers["referrer-policy"], "no-referrer");
  assert.doesNotMatch(page.text, /<script/);
  assert.equal((await call("GET", "/api/chat/slack?state=x", null, { Host: "evil.example" })).status, 403);
  const other = project(repo({ "d.js": "4" })), now = await connect({ chat: "slack", project: other, key: CONFIG }, w);
  Object.assign(world, w); // the server asks the stand-in too
  const good = await call("GET", `/api/chat/slack?code=c&state=${new URL(now.url).searchParams.get("state")}`, null, from("cross-site", "navigate"));
  assert.deepEqual([good.status, /Done, you can close this tab/.test(good.text)], [200, true]);
});

test("the command line: no key as an argument, and an agent can't approve anybody", () => {
  const mnm = (...args) => spawnSync(process.execPath, [path.resolve(import.meta.dirname, "../cli.mjs"), "chat", ...args], { encoding: "utf8", input: "", env: { ...process.env, MNM_HOME: home } });
  assert.match(mnm().stdout, /No chat is connected/);
  const r = mnm("setup", "discord", "a-secret-token");
  assert.match(r.stderr, /never goes into the command/);
  assert.ok(!(r.stderr + r.stdout).includes("a-secret-token"));
  assert.match(mnm("allow", BEN, "Ben").stderr, /Only the user/);
  assert.match(mnm("setup", "slack", "--move").stderr, /Only the user moves/);
  assert.match(mnm("off").stdout, /Nothing was connected/);
});

test("several remotes: the only private one is taken, and otherwise the person picks one with a click", async () => {
  const root = project(), a = app(), server = d.server();
  d.join(a, server);
  git(root, "remote", "add", "other", root);
  const asks = await connect({ chat: "discord", project: root, key: a.token, choose: true }, world);
  assert.equal(asks.need, "remote"); assert.deepEqual(asks.remotes.map((r) => r.name).sort(), ["origin", "other"]);
  await assert.rejects(connect({ chat: "discord", project: root, key: a.token }, world), /tasks use/, "in a terminal it says how");
  assert.equal((await connect({ chat: "discord", project: root, key: a.token, remote: "origin", choose: true }, world)).step, "done");
  assert.equal(git(root, "config", "mnm.remote"), "origin");
  // On GitHub it can see for itself. What it can't see counts as public.
  const two = project(repo({ "c.js": "3" })), hides = {}, github = async (what, { repo: name }) => { if (hides[name] === undefined) throw new Error("404"); return { private: hides[name] }; };
  git(two, "remote", "set-url", "origin", "https://github.com/o/open.git"); git(two, "remote", "add", "team", "git@github.com:o/team.git");
  const go = () => connect({ chat: "discord", project: two, choose: true }, { ...world, github }).catch((e) => e);
  hides["o/team"] = true; assert.equal((await go()).need, "remote", "the other one may be private too");
  hides["o/open"] = false; hides["o/team"] = false; assert.equal((await go()).need, "remote");
  hides["o/team"] = true; git(two, "config", "url.file:///nowhere/.insteadOf", "git@github.com:"); await go();
  assert.equal(git(two, "config", "mnm.remote"), "team");
});
