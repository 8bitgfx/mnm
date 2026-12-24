// Connecting a person's own bot in Discord or Slack: `mnm swarm chat ...`, what the panel's card does, and running the bots next to the panel's server.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { home, MNM } from "../mnm/basics/config.mjs";
import { readJson } from "../mnm/basics/files.mjs";
import * as A from "../mnm/chat/account.mjs";
import * as bot from "../mnm/chat/bot.mjs";
import { fitIn } from "../mnm/chat/fitin.mjs";
import * as discord from "../mnm/chat/discord.mjs";
import * as slack from "../mnm/chat/slack.mjs";
import { homeOf } from "../mnm/run/repo.mjs";
import * as auto from "../mnm/tasks/auto.mjs";
import * as handin from "../mnm/tasks/handin.mjs";
import * as refs from "../mnm/tasks/refs.mjs";
import * as worker from "../mnm/tasks/worker.mjs";
import { git } from "../mnm/basics/shell.mjs";
import { t3Async } from "../mnm/basics/t3.mjs";
import { github } from "./update.mjs";

const tasks = { refs, handin, worker }; // always the same object: the bots share one look at the work by it
const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status, advice: true }); };
const known = (chat) => (Object.hasOwn(A.CHATS, chat) ? chat : refuse("Say which: discord or slack"));

/** What only the person can do, in as few steps as each platform allows. `page` opens by itself. */
export const STEPS = {
  discord: { page: "https://discord.com/developers/applications?new_application=true", key: "Bot token", steps: ["Give the bot a name, such as \"Ben's MnM\", and create it.", "On its page Bot, click Reset Token. Discord may ask for your password or a 2FA code.", "Copy it.", "Paste it here."] },
  slack: { page: slack.TOKENS_PAGE, key: "App configuration token", steps: ["Under Your App Configuration Tokens, click Generate Token.", "Pick the workspace.", "Copy the access token.", "Paste it here."] },
};

/** Opens a page in the user's browser. Only https, and as one argument, so nothing in it is read as a command. */
export function openBrowser(url) {
  if (!/^https:\/\/[^\s"]+$/.test(url)) return;
  const [cmd, ...args] = process.platform === "win32" ? ["rundll32.exe", "url.dll,FileProtocolHandler", url] : [process.platform === "darwin" ? "open" : "xdg-open", url];
  execFile(cmd, args, { windowsHide: true }, () => {});
}

// ---- setting up

/** What the tests replace: the browser, the two platforms, and how a chat is opened. */
const WORLD = { browse: openBrowser, fetch: undefined, base: {}, openChat: A.openChat, fit: fitIn, github, port: 47821, now: Date.now };
const rest = (w, token) => discord.api({ token, fetch: w.fetch, base: w.base.discord });
const back = (w) => `http://127.0.0.1:${w.port}/api/chat/slack`;

/** Whether this computer was in that very room for the project. Slack can't tell a deleted channel from a private one, so only then may it count as deleted. */
const knewRoom = (root, room) => { const p = A.load().projects[root]; return !!room?.room && !!p && ["chat", "server", "room"].every((k) => p[k] === room[k]); };
/** Whether the project's room is gone for sure, as our bot there says. Without one, or when it can't tell, it counts as there. */
async function isGone(w, root, room) {
  const e = room.room && A.entry(A.idOf(room.chat, room.server));
  if (!e) return false;
  try { return await (await w.openChat(e)).roomThere(room.room, { knew: knewRoom(root, room) }) === false; } catch { return false; }
}
/** { room, move }: the project's room, or null when it goes to another place, and the one that may be given up: because it is gone, or because the person said so, also within the same place. */
async function roomOf(w, root, chat, server, move) {
  const room = await refs.room(root), other = room && (room.chat !== chat || (server && ![room.server, room.serverName].includes(server)));
  const old = room && { chat: room.chat, server: room.server, room: room.room };
  if (!other) return { room, move: move ? old : null };
  if (move || await isGone(w, root, room)) return { room: null, move: old };
  return refuse(`This project's tasks are in ${A.CHATS[room.chat]} already, in ${room.serverName || "a server"}. Connect ${A.CHATS[room.chat]} there instead. To move them for everybody: ${MNM} chat setup ${chat} --move`, 409);
}
/** Whether a key of ours still opens the door. Gives null when it doesn't, otherwise the servers the bot is in, as far as the platform says. Trouble with the line isn't the key's fault, so that is thrown. */
async function tryKeys(w, e) {
  let keys;
  try { keys = A.secretOf(e); } catch { return null; }
  try {
    if (e.chat === "discord") return { keys, servers: (await rest(w, keys.token).whoami()).servers.map((s) => s.id) };
    const at = (token) => slack.api({ token, fetch: w.fetch, base: w.base.slack });
    await at(keys.botToken).whoami(); await at(keys.appToken).open();
    return { keys, servers: [e.server] };
  } catch (x) { if (x.code === "refused") return null; throw x; }
}

/** The address of a remote on GitHub as "owner/name", or "". */
const onGithub = (url) => /github\.com[/:]([^/]+\/[^/#]+?)(?:\.git)?\/?$/i.exec(url)?.[1] ?? "";
/** Of several remotes the only private one shares the tasks, when the others are surely public: the fewest people read it there. Gives [] when that is settled, or else the ones to choose from. */
async function settleRemote(w, root) {
  const all = await refs.remoteOf(root).then(() => [], (e) => (e.code === "remote" ? refs.remotes(root) : Promise.reject(e)));
  if (all.length < 2) return [];
  const open = await Promise.all(all.map(async (r) => { const repo = onGithub(r.url); return repo ? w.github("", { repo }).then((x) => x.private, () => null) : null; }));
  if (open.filter((x) => x === true).length !== 1 || open.includes(null)) return all.map(({ name, url }) => ({ name, url }));
  await refs.useRemote(root, all[open.indexOf(true)].name);
  return [];
}

/**
 * Connects this project. A person makes a bot once: with one there already nothing is asked, or only that it is let into the server the project talks in.
 * `key`: the token, when this is the first time. `server`: which one, by id or name, when the bot is in several. `me`: only with a Slack bot's token by hand.
 * `remote`: which remote shares the tasks. With `choose`, { need: "remote", remotes: [{ name, url }] } asks for it; otherwise that is an error that says how.
 * `move`: the person wants the tasks in this chat or server from now on, for everybody. Gives { need: "key" } when there is no bot yet or its key is dead, or else how far it is.
 */
export async function connect({ chat, project, key, server, me, move: wants, remote, choose = false }, world = {}) {
  const w = { ...WORLD, ...world }, root = await homeOf(project).catch(() => refuse("This folder isn't a git project. Choose another one."));
  await going.get(known(chat)); // an earlier step ends first
  if (remote) await refs.useRemote(root, remote);
  const remotes = await settleRemote(w, root);
  if (remotes.length && choose) return { need: "remote", remotes };
  const { room, move } = await roomOf(w, root, chat, server, wants), mine = A.entries().filter((e) => e.chat === chat), wanted = room?.server ?? server;
  const waits = A.load().setups[chat];
  if (key) {
    if (chat === "slack") return key.startsWith("xoxb-") ? pasted(w, key, me) : slackApp(w, root, room, key, server, move);
    return discordBot(w, root, room, key, server, move);
  }
  const need = { need: "key", place: room ? room.serverName : "" };
  const fit = mine.find((e) => [e.server, e.serverName].includes(wanted)) ?? (!wanted && mine.length === 1 ? mine[0] : null);
  if (fit) {
    const still = await tryKeys(w, fit);
    if (!still) return need;
    if (!still.servers.includes(fit.server)) return discordBot(w, root, room ?? { server: fit.server }, still.keys.token, server, move); // somebody took the bot out
    if (Object.hasOwn(A.projectsOf(fit), root)) A.touch(fit.id); // connecting what is connected: something was wrong with it
    A.setup(chat, { ...fresh(root), step: "room", server: fit.server, move });
    return advance(chat, w);
  }
  const right = !room || !waits?.server || [room.server, room.serverName].includes(waits.server); // the project may have moved since
  if (waits?.root === root && right && !waits.refused && (waits.step !== "choose" || server)) { if (server) A.setup(chat, { server, error: "" }); return advance(chat, w); }
  // The same bot goes to one more server. What it does in the others stays.
  if (chat === "discord") for (const e of mine) { const other = await tryKeys(w, e); if (other) return discordBot(w, root, room, other.keys.token, server, move); }
  return need;
}
const fresh = (root) => ({ root, at: new Date().toISOString(), error: "", url: "", servers: [], server: "", refused: false, me: null, bot: null, move: null });

async function discordBot(w, root, room, token, server, move = null) {
  const who = await rest(w, token).whoami();
  if (!who.owner) refuse("Discord didn't say whose bot this is. Make one under your own account.");
  if (who.endpoint) refuse("This bot sends its clicks to a web address. Empty Interactions Endpoint URL on its page General Information, or make a new bot.");
  if (!refs.hasName(refs.me()) && who.owner.name) refs.setMe(who.owner.name);
  A.setup("discord", { ...fresh(root), step: "server", server: room?.server ?? server ?? "", url: discord.invite(who.app, room?.server), me: who.owner, bot: { ...who.bot, app: who.app }, move }, { token });
  const now = await advance("discord", w, who);
  if (now.step === "server") w.browse(now.url);
  return now;
}

// The app that waits for Allow, with its secret and the one link that counts. Only in memory: after a restart the bot's token is pasted instead.
let allow = null;
const FRESH = 10 * 60000;
function newLink(w) {
  Object.assign(allow, { state: crypto.randomBytes(24).toString("base64url"), at: w.now(), redirect: back(w) });
  const s = A.load().setups.slack, url = slack.authorizeUrl({ clientId: allow.clientId, redirect: allow.redirect, state: allow.state, team: s?.server, base: w.base.slack });
  A.setup("slack", { url });
  return url;
}
async function slackApp(w, root, room, key, server = "", move = null) {
  const { id, name } = refs.me(), right = room?.server ?? (/^T[A-Z0-9]+$/.test(server) ? server : "");
  const { app, clientId, clientSecret, appToken, me, ...at } = await slack.createOwnApp({ configToken: key, name: `${name}'s MnM`, id, server: right, serverName: room?.serverName, fetch: w.fetch, base: w.base.slack });
  allow = { clientId, clientSecret, me };
  A.setup("slack", { ...fresh(root), step: "install", server: right || at.server || "", serverName: room?.serverName || at.serverName || "", bot: { app }, move }, { appToken });
  w.browse(newLink(w));
  return status("slack");
}

/** What came of installing the app. Its other key is in the vault already. */
function slackBot(got, room = A.load().setups.slack.server) {
  const { appToken } = A.setupSecret("slack") ?? refuse("The setup is gone. Start again in MnM."), { name } = refs.me();
  if (room && got.server !== room) {
    // An app that isn't in Slack's directory can only be installed where it was made, so the same link can't help.
    allow = null;
    const { serverName } = A.load().setups.slack;
    refuse(`This app belongs to the workspace ${got.serverName}, but the project's tasks are in ${serverName || "another one"}. Start again with a token of ${serverName || "that workspace"}.`, 409);
  }
  A.add({ chat: "slack", server: got.server, serverName: got.serverName, me: { id: got.me.id, name: got.me.name || name }, bot: { id: got.bot.id, name: `${name}'s MnM`, app: got.app }, url: "", guessed: !!got.guessed }, { botToken: got.botToken, appToken });
  A.setup("slack", { step: "room", server: got.server, error: "" });
}

/** The browser comes back from Slack with a code. Only through the last link that this process made, once, and for 10 minutes. */
export async function installed({ state, code, error }, world = {}) {
  const w = { ...WORLD, ...world }, given = Buffer.from(String(state ?? "")), ours = Buffer.from(allow?.state ?? ""), waits = A.load().setups.slack?.step === "install";
  if (!waits || !ours.length || given.length !== ours.length || !crypto.timingSafeEqual(given, ours) || w.now() - allow.at > FRESH) refuse("This link isn't one that MnM on this computer is waiting for, or it is too old. Open the one in MnM again.", 403);
  const { clientId, clientSecret, redirect, me } = allow;
  newLink(w); // this one is used up, whatever comes of it
  if (error || !code) {
    const message = slack.notInstalled(error, A.load().setups.slack.serverName || undefined);
    if (error === "invalid_team_for_non_distributed_app") { allow = null; A.setup("slack", { error: message, refused: true }); }
    refuse(message);
  }
  try { slackBot({ ...await slack.exchange({ clientId, clientSecret, code, redirect, me, fetch: w.fetch, base: w.base.slack }), guessed: !me }); } catch (e) { A.setup("slack", { error: bot.sentence(e), refused: !allow }); throw e; }
  allow = null;
  return advance("slack", w);
}

/** When Slack doesn't send the browser back: the bot's token by hand. It doesn't say whose app it is, so the person adds their own id. */
async function pasted(w, token, me) {
  const s = A.load().setups.slack;
  if (s?.step !== "install") refuse("That is a bot token. MnM first needs an app configuration token, which starts with xoxe.xoxp-.");
  if (!A.isPerson("slack", me)) refuse("Add your own Slack member ID, such as U012AB3CD: in Slack, open your profile, then the three dots, Copy member ID.");
  try { slackBot({ ...await slack.api({ token, fetch: w.fetch, base: w.base.slack }).whoami(), botToken: token, app: s.bot?.app, me: { id: me, name: "" } }); } catch (e) { if (e.status === 409) A.setup("slack", { error: e.message, refused: true }); throw e; }
  allow = null;
  return advance("slack", w);
}

const going = new Map(); // one step at a time for each chat
/** Goes on with a setup as far as it can by itself. Called again and again while it waits for somebody. */
export function advance(chat, world = {}, who) {
  if (!going.has(chat)) going.set(chat, step(chat, { ...WORLD, ...world }, who).finally(() => going.delete(chat)));
  return going.get(chat);
}
async function step(chat, w, who) {
  const s = A.load().setups[chat], ours = () => A.load().setups[chat]?.at === s.at; // it may be cancelled, or started anew, while this waits for somebody
  if (!s) return status(chat);
  if (chat === "slack" && s.step === "install" && allow && w.now() - allow.at > FRESH * 0.8) newLink(w);
  try {
    if (s.step === "server" || s.step === "choose") {
      const { token } = A.setupSecret(chat) ?? refuse("The bot's token is gone. Connect it again.");
      const { servers } = who ?? await rest(w, token).whoami(), hit = s.server ? servers.find((x) => [x.id, x.name].includes(s.server)) : servers.length === 1 ? servers[0] : null;
      if (!ours()) return status(chat);
      if (!hit) { A.setup(chat, !s.server && servers.length ? { step: "choose", servers, error: "" } : { step: "server", servers: [], error: "" }); return status(chat); }
      A.add({ chat, server: hit.id, serverName: hit.name, me: s.me, bot: s.bot, url: s.url }, { token });
      A.setup(chat, { step: "room", server: hit.id, error: "" });
    }
    if (A.load().setups[chat].step === "room") {
      const { root, server, move } = A.load().setups[chat], entry = A.entry(A.idOf(chat, server)) ?? refuse("The bot isn't connected any more. Connect it again.");
      // Only that very room is given up: if somebody moved the project meanwhile, theirs counts.
      const now = await refs.room(root), same = !!move && !!now && ["chat", "server", "room"].every((k) => now[k] === move[k]);
      const made = await bot.ensureRoom(root, refs.me(), await w.openChat(entry), { refs, serverName: entry.serverName, move: same, ...(w.fit && { fit: (c) => w.fit(c, { root }) }), ...(knewRoom(root, now) && { knew: now.room }) });
      if (!ours()) return status(chat);
      A.connectProject(root, { chat, server, serverName: entry.serverName, ...made });
      A.endSetup(chat);
      notes.set(root, made.note ?? "");
    }
  } catch (e) { if (ours()) A.setup(chat, { error: bot.sentence(e, s.root), refused: e.code === "refused" && s.step !== "room" }); }
  return status(chat);
}

const mains = new Map(); // the panel asks every few seconds
const mainOf = async (project) => { if (!mains.has(project)) mains.set(project, await homeOf(project).catch(() => null)); return mains.get(project); };
const notes = new Map(); // what works less well than it could, by project: said once it is connected
const moved = new Map(); // project -> { chat, server, serverName }: where its room is, when that isn't where it is connected
const bots = new Map(); // bot id -> what startBot() gave, where they run
let nudge = async () => {}; // has the bots looked at now, where they run
const live = new Map(); // bot id -> { state, why }, as its connection says
const shown = (chat, s) => ({ chat, name: A.CHATS[chat], project: s.root, step: s.step, url: s.step === "install" && !allow ? "" : s.url ?? "", ...(s.step === "install" && { byHand: `${slack.TOKENS_PAGE}/${s.bot?.app}/oauth` }), servers: s.servers ?? [], error: s.error ?? "", refused: !!s.refused });
const movedTo = (root, p) => { const m = moved.get(root); return m && (m.chat !== p.chat || m.server !== p.server) ? { chat: m.chat, name: A.CHATS[m.chat], serverName: m.serverName ?? "" } : null; };
/** What the panel and the command line show. Never a key. */
export async function overview(project) {
  const all = A.load(), root = project ? await mainOf(project) : null;
  return {
    here: (root && Object.hasOwn(all.projects, root) && A.idOf(all.projects[root].chat, all.projects[root].server)) || null, // the bot of the project asked about
    bots: A.entries(all).map((e) => ({ id: e.id, chat: e.chat, name: A.CHATS[e.chat], serverName: e.serverName, me: e.me, guessed: e.guessed, bot: e.bot, people: e.people, invite: e.url, ...(live.get(e.id) ?? { state: "off", why: "" }),
      projects: Object.entries(A.projectsOf(e, all)).map(([project, p]) => ({ project, url: p.url, note: notes.get(project) ?? "", trouble: String(bots.get(e.id)?.troubles?.()[project] ?? ""), moved: movedTo(project, p) })) })),
    setups: Object.entries(all.setups).map(([chat, s]) => shown(chat, s)),
    chats: Object.entries(STEPS).map(([chat, s]) => ({ chat, name: A.CHATS[chat], ...s })),
  };
}
const status = (chat) => { const s = A.load().setups[chat]; return s ? shown(chat, s) : { chat, name: A.CHATS[chat], step: "done" }; };

/** Ends a setup that waits, and nothing else. */
export function cancel(chat) {
  known(chat);
  if (chat === "slack") allow = null;
  A.endSetup(chat);
}

/** Forgets a bot of this person, with its key, and says in the repo that it is gone. Offline too: then the others only find out that it is silent. */
export async function off(which) {
  const list = A.entries().filter((e) => !which || e.chat === which || e.id === which), all = A.load();
  for (const e of list) A.remove(e.id);
  await nudge(); // first it stops: a running bot would write itself in again
  const mine = refs.me().id, roots = list.flatMap((e) => Object.keys(A.projectsOf(e, all)));
  const said = Promise.all(roots.map((root) => refs.changeRoom(root, (room) => (room?.bots?.includes(mine) ? { ...room, bots: room.bots.filter((x) => x !== mine) } : room)).catch(() => {})));
  await Promise.race([said, new Promise((r) => setTimeout(r, 15000).unref())]);
  const ended = Object.keys(all.setups).filter((chat) => !which || chat === which);
  ended.forEach((chat) => A.endSetup(chat));
  return list.length + ended.length;
}

const PAGE = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>MnM</title><h1>${title}</h1><p>${String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}</p></html>`;
/** Answers the browser that comes back from Slack. The only GET that changes something: it needs the state of a setup started here. */
export async function backPage(url, res, world) {
  const q = url.searchParams;
  let status = 200, html;
  try {
    const s = await installed({ state: q.get("state"), code: q.get("code"), error: q.get("error") }, world);
    html = PAGE("Done, you can close this tab", s.error ? `One thing is left: ${s.error}` : "MnM does the rest by itself.");
  } catch (e) { status = e.status ?? 500; html = PAGE("That didn't work", e.advice || e.code ? e.message : "Start again in MnM."); }
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'" });
  res.end(html);
}

// ---- running the bots

/** One bot must never run twice, or it would answer twice. Whoever holds the file says so again and again; a holder that stopped doing that is gone. */
export function lock(file, { now = Date.now, stale = 30000 } = {}) {
  const mine = crypto.randomBytes(8).toString("hex");
  return {
    hold() {
      const there = readJson(file);
      if (there && there.by !== mine && Math.abs(now() - there.at) < stale) return false;
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        if (there?.by !== mine) { fs.rmSync(file, { force: true }); fs.writeFileSync(file, JSON.stringify({ by: mine, at: now() }), { flag: "wx" }); } else fs.writeFileSync(file, JSON.stringify({ by: mine, at: now() }));
        return true;
      } catch { return false; }
    },
    leave() { if (readJson(file)?.by === mine) fs.rmSync(file, { force: true }); },
  };
}

const LATER = 60000, SOON = 5000, LONG = 15 * 60000; // a line that was refused is tried again after LONG: somebody may have let the bot in again
/** Keeps the bots of chat.json running, goes on with unfinished setups, and looks after given work when there is no bot. Gives what stops it all. */
/** Why only a person may put work into this branch, or "". The user may be allowed to go around the rules of GitHub; an MnM by itself never does that. */
export async function guarded(root, branch, get = github) {
  const repo = onGithub(await git(root, "remote", "get-url", "--push", await refs.remoteOf(root)));
  if (!repo) return ""; // elsewhere the remote itself says no
  const at = encodeURIComponent(branch);
  try {
    const [b, rules] = await Promise.all([get(`branches/${at}`, { repo }), get(`rules/branches/${at}`, { repo })]);
    return b.protected || rules.some((r) => ["pull_request", "required_status_checks", "merge_queue", "required_signatures", "required_deployments"].includes(r.type)) ? `${branch} is protected on GitHub.` : "";
  } catch (e) {
    if ([401, 403, 404].includes(e.status)) return `GitHub doesn't tell this computer whether ${branch} is protected. Sign in once with "gh auth login", and MnM does the next ones by itself.`;
    throw e;
  }
}
export function watchChats({ t3 = t3Async, every = 3000, startBot = bot.startBot, world = {}, work = worker, mates = auto.round, follow = LATER / 2, now = Date.now } = {}) {
  const w = { ...WORLD, ...world }, running = new Map(), tries = new Map(), only = lock(path.join(home(), "chat.lock"), { now });
  let busy = false, over = false, worked = 0;
  const stopOne = async (id) => { const b = running.get(id); running.delete(id); live.delete(id); bots.delete(id); try { await (await b?.bot)?.stop(); } catch { /* it is gone either way */ } };
  async function start(entry) {
    const id = entry.id, chat = await w.openChat(entry);
    // The bot hears how its line is, and so does the panel.
    const heard = Object.create(chat, { connect: { value: (h) => chat.connect({ ...h, state: (state, why = "") => { if (running.has(id)) live.set(id, { state, why }); h.state?.(state, why); } }) } });
    return startBot({ entry: () => A.entry(id) ?? entry, projects: () => A.projectsOf(entry), chat: heard, tasks, t3, fit: w.fit && ((c, o) => w.fit(c, { ...o, t3 })) });
  }
  const due = (key, ms) => { if (now() - (tries.get(key) ?? 0) < ms) return false; tries.set(key, now()); return true; };
  async function look() {
    if (busy || over) return;
    busy = true;
    try {
      if (!only.hold()) { await Promise.all([...running.keys()].map(stopOne)); return; }
      const all = A.load(), wanted = new Map(A.entries(all).filter((e) => Object.keys(A.projectsOf(e, all)).length).map((e) => [e.id, e]));
      for (const [id, b] of running) {
        b.refused = live.get(id)?.state === "refused" ? b.refused ?? now() : null;
        if (wanted.get(id)?.at !== b.at || (b.refused && now() - b.refused >= LONG)) { await stopOne(id); tries.delete(id); }
      }
      for (const [id, e] of wanted) if (!running.has(id) && !over && due(id, LATER)) {
        live.set(id, { state: "down", why: "" });
        const b = { at: e.at, bot: null };
        running.set(id, b);
        b.bot = start(e);
        await b.bot.then((x) => { if (running.get(id) === b) bots.set(id, x); }).catch((error) => { running.delete(id); live.set(id, { state: "refused", why: error.message }); });
      }
      // The running bot follows a room that was made anew, here or by somebody else. What the panel links to goes along.
      for (const [root, p] of Object.entries(all.projects)) if (due(`room ${root}`, follow)) {
        const r = await refs.room(root, { fetch: false }).catch(() => null);
        if (r?.room && Object.hasOwn(A.CHATS, r.chat) && (r.chat !== p.chat || r.server !== p.server)) moved.set(root, { chat: r.chat, server: r.server, serverName: r.serverName }); else if (r) moved.delete(root);
        if (r?.room && r.chat === p.chat && r.server === p.server && (r.room !== p.room || (r.url && r.url !== p.url)) && A.load().projects[root]?.room === p.room) A.connectProject(root, { ...p, room: r.room, url: r.url });
      }
      for (const [chat, s] of Object.entries(all.setups)) {
        if (s.step === "choose" || (s.step === "install" && !allow) || s.refused) continue; // the person has to do something here first
        if (due(`setup ${chat}`, now() - Date.parse(s.at) < LONG && !s.error ? SOON : LATER)) await advance(chat, w);
      }
      // Not waited for: an answer of an AI takes its time.
      if (due("together", LATER)) void mates({ projects: auto.joined(Object.keys(all.projects)), t3, guarded, now: now() }).catch(() => {});
      // The bots look after the work themselves. Without one, somebody still has to renew claims and hand in.
      if (!running.size && now() - worked >= 30000 && fs.existsSync(path.join(home(), "tasks"))) { worked = now(); await work.tick({ t3, now: now() }); }
    } catch { /* the next look tries again */ } finally { busy = false; }
  }
  const timer = setInterval(look, every);
  timer.unref();
  nudge = look;
  void look();
  return Object.assign(async () => { over = true; clearInterval(timer); await Promise.all([...running.keys()].map(stopOne)); only.leave(); }, { look });
}

// ---- the command line

/** A key typed where nobody sees it, or from what another program passes in. Never an argument: those are in the list of running programs. */
async function askKey(question) {
  if (!process.stdin.isTTY) return fs.readFileSync(0, "utf8").trim();
  process.stdout.write(`${question} (it stays hidden): `);
  return new Promise((ok, no) => {
    let typed = "";
    const { stdin } = process, end = (f) => { stdin.setRawMode(false); stdin.pause(); stdin.off("data", hear); process.stdout.write("\n"); f(); };
    const hear = (b) => { for (const c of String(b)) { if (c === "\r" || c === "\n") return end(() => ok(typed.trim())); if (c === "\u0003") return end(() => no(new Error("Nothing was connected."))); typed = c === "\u007f" || c === "\b" ? typed.slice(0, -1) : c >= " " ? typed + c : typed; } };
    stdin.setRawMode(true); stdin.resume(); stdin.on("data", hear);
  });
}

/** How it is where the bots run: only that server knows what they say. */
/** How the bots are, from the server that runs them. Null when it serves another MnM folder than this one, which has other bots. */
async function fromServer() {
  const ours = A.entries().map((e) => e.id).sort().join();
  try { const r = await fetch(`http://127.0.0.1:${WORLD.port}/api/chat`, { signal: AbortSignal.timeout(5000) }), o = await r.json(); return r.ok && Array.isArray(o.bots) && o.bots.map((b) => b.id).sort().join() === ours ? o : null; } catch { return null; }
}
/** Slack sends the browser back to the panel's server, so that one has to make the link. */
async function viaServer(body) {
  const r = await fetch(`http://127.0.0.1:${WORLD.port}/api/chat/key`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify(body) }), said = await r.json();
  return r.ok ? said : refuse(said.error);
}

const say = (s) => {
  if (s.refused) return s.error;
  if (s.step === "server") return `Now let the bot into the server: ${s.url}\nIf you may not add bots there, send this link to whoever runs the server. MnM waits and does the rest by itself.`;
  if (s.step === "install") return `${s.url ? `Now click Allow in Slack: ${s.url}\nIf an admin has to agree first, open the link again after that. ` : ""}If Slack doesn't lead back to MnM: copy the Bot User OAuth Token from ${s.byHand} and paste it in the MnM panel, under Settings, Work with others.`;
  if (s.step === "choose") return `The bot is in several servers. Say which: ${MNM} chat setup ${s.chat} --server <id>\n${s.servers.map((x) => `${x.id}  ${x.name}`).join("\n")}`;
  return s.error || "Making the room…";
};
const lines = (o) => [
  ...o.bots.flatMap((b) => [`${b.name}, ${b.serverName}: ${b.bot.name ?? "MnM"} of ${b.me.name}${b.guessed ? `\n  Connected for ${b.me.id}, who clicked Allow. Not you? ${MNM} chat off ${b.chat}` : ""}${b.state === "refused" ? `\n  Not connected: ${b.why} Then: ${MNM} chat setup ${b.chat}` : ""}`, ...b.projects.map((p, i) => `  ${p.project}${p.url ? `  ${p.url}` : ""}${[b.projects.findIndex((x) => x.note === p.note) === i && p.note, p.trouble, p.moved && `Its tasks are in ${p.moved.name} now${p.moved.serverName ? `, in ${p.moved.serverName}` : ""}. To go along: ${MNM} chat setup ${p.moved.chat}, in its folder`].filter(Boolean).map((x) => `\n  ${x}`).join("")}`), `  May give it work: only you${b.people.map((p) => `, ${p.name} (${p.id})`).join("")}`]),
  ...o.setups.map((s) => `${s.name}, not ready yet, for ${s.project}. ${[s.error, s.step !== "room" && say({ ...s, error: "" })].filter(Boolean).join("\n")}`),
];

/** mnm swarm chat ... `byUser`: a person sits at this terminal. `serve`: starts the panel's server, where the bots run. `running`: whether it does. */
export async function chat([what, ...args], { byUser, serve, running }) {
  const take = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const [, v] = args.splice(i, 2); if (!v) throw new Error(`${name} needs a value`); return v; };
  const project = take("--project") ?? ".", server = take("--server"), at = args.indexOf("--move"), move = at >= 0 && !!args.splice(at, 1);
  if (move && !byUser) throw new Error("Only the user moves the tasks to another place, since it counts for everybody in the project: in a terminal of their own");
  const pick = (id) => { const fit = A.entries().filter((e) => (!server || [e.server, e.serverName].includes(server)) && (e.chat === "discord") === /^\d+$/.test(id)); if (fit.length !== 1) throw new Error(fit.length ? "Say in which server: --server <name>" : "No bot of yours is connected there"); return fit[0]; };
  if (!what) { const l = lines((await running() && await fromServer()) || await overview()); return console.log(l.length ? l.join("\n") : `No chat is connected. Connect one: ${MNM} chat setup discord|slack [--project <folder>]`); }
  if (what === "allow" || what === "deny") {
    if (!byUser) throw new Error("Only the user says who may give their MnM work: in the MnM panel under Settings, or in a terminal of their own");
    const [id, ...name] = args;
    if (!id) throw new Error(`${MNM} chat ${what} <user id>${what === "allow" ? " [name]" : ""}`);
    const e = pick(id);
    if (what === "allow") { A.allow(e.id, { id, name: name.join(" ") }); return console.log(`${name.join(" ") || id} MAY GIVE YOUR MNM WORK in ${e.serverName}`); }
    A.deny(e.id, id);
    return console.log(`${id} MAY NOT GIVE YOUR MNM WORK ANY MORE`);
  }
  if (what === "off") {
    if (args[0]) known(args[0]);
    return console.log(await off(args[0]) ? "DISCONNECTED. The key is gone from this computer. Tasks and posts stay where they are, and the bot itself stays yours: delete it on its page if you want." : "Nothing was connected.");
  }
  if (what !== "setup") throw new Error(`${MNM} chat [setup discord|slack [--project <folder>] [--server <id>] [--move] | allow <user id> [name] | deny <user id> | off [discord|slack]]`);
  const which = known(args.shift());
  if (args.length) throw new Error("Nothing was connected. A key never goes into the command, where others can see it: MnM asks for it."); // what it was isn't repeated here
  if (!byUser && !A.load().projects[await homeOf(path.resolve(project)).catch(() => "")]) throw new Error("Only the user opens a project to others: in the MnM panel under Settings > Work with others > Connect, or in a terminal of their own");
  await serve();
  const own = !(await running());
  // Somebody has to be there when Slack sends the browser back.
  const door = own && http.createServer((req, res) => { const url = new URL(req.url, "http://127.0.0.1"); if (req.method === "GET" && url.pathname === "/api/chat/slack" && req.headers.host === `127.0.0.1:${WORLD.port}`) void backPage(url, res); else { res.writeHead(404); res.end(); } });
  if (door) await new Promise((ok, no) => door.once("error", no).listen(WORLD.port, "127.0.0.1", ok));
  try {
    let s = await connect({ chat: which, project: path.resolve(project), server, move });
    if (s.need) {
      const { page, steps, key } = STEPS[which];
      if (s.place) console.log(`This project's tasks are in ${s.place}.${which === "slack" ? " Pick that workspace." : ""}`);
      if (process.stdin.isTTY) { console.log(`${page}\n${steps.map((x, i) => `${i + 1}. ${x}`).join("\n")}`); openBrowser(page); }
      const given = { chat: which, project: path.resolve(project), server, move, key: (await askKey(key)) || refuse("Nothing was connected: no key came in.") };
      s = which === "slack" && !own ? await viaServer(given) : await connect(given);
    }
    for (let told = ""; s.step !== "done"; s = own && s.step !== "install" ? await advance(which) : status(which)) {
      if (say(s) !== told) console.log(told = say(s));
      if (s.step === "choose") return;
      if (s.refused) { process.exitCode = 1; return; }
      if (!own && s.step === "server") return console.log("You can close this: the panel's server goes on.");
      await new Promise((r) => setTimeout(r, s.error ? 15000 : 4000));
    }
  } finally { door?.closeAllConnections(); door?.close(); }
  console.log(`CONNECTED. ${lines(await overview()).join("\n")}${own ? `\nThe bot runs while MnM's panel server does: ${MNM} ui --background` : ""}`);
}
