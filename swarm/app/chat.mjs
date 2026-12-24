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
import * as discord from "../mnm/chat/discord.mjs";
import * as slack from "../mnm/chat/slack.mjs";
import { homeOf } from "../mnm/run/repo.mjs";
import * as handin from "../mnm/tasks/handin.mjs";
import * as refs from "../mnm/tasks/refs.mjs";
import * as worker from "../mnm/tasks/worker.mjs";
import { t3Async } from "../mnm/basics/t3.mjs";

const tasks = { refs, handin, worker }; // always the same object: the bots share one look at the work by it
const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status, advice: true }); };
const known = (chat) => (Object.hasOwn(A.CHATS, chat) ? chat : refuse("Say which: discord or slack"));

/** What only the person can do, in as few steps as each platform allows. `page` opens by itself. */
export const STEPS = {
  discord: { page: "https://discord.com/developers/applications?new_application=true", key: "Bot token", steps: ["Give the bot a name, such as \"Ben's MnM\", and create it.", "On its page Bot, click Reset Token.", "Copy it.", "Paste it here."] },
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
const WORLD = { browse: openBrowser, fetch: undefined, base: {}, openChat: A.openChat, port: 47821, now: Date.now };
const rest = (w, token) => discord.api({ token, fetch: w.fetch, base: w.base.discord });
const back = (w) => `http://127.0.0.1:${w.port}/api/chat/slack`;

/** The project's room, or null. Says so when it is in the other chat. */
async function roomOf(root, chat) {
  const room = await refs.room(root);
  if (room && room.chat !== chat) refuse(`This project's tasks are in ${A.CHATS[room.chat]} already, in ${room.serverName || "a server"}. Connect ${A.CHATS[room.chat]} instead.`, 409);
  return room;
}

/**
 * Connects this project. A person makes a bot once: with one there already nothing is asked, or only that it is let into the server the project talks in.
 * `key`: the token, when this is the first time. `server`: which one, by id or name, when the bot is in several. `me`: only with a Slack bot's token by hand. Gives { need: "key" } or how far it is.
 */
export async function connect({ chat, project, key, server, me }, world = {}) {
  const w = { ...WORLD, ...world }, root = await homeOf(project).catch(() => refuse("This folder isn't a git project. Choose another one."));
  const room = await roomOf(root, known(chat)), mine = A.entries().filter((e) => e.chat === chat), wanted = room?.server ?? server;
  const waits = A.load().setups[chat];
  if (key) {
    if (chat === "slack") return key.startsWith("xoxb-") ? pasted(w, key, me) : slackApp(w, root, room, key);
    return discordBot(w, root, room, key, server);
  }
  const fit = mine.find((e) => [e.server, e.serverName].includes(wanted)) ?? (!wanted && mine.length === 1 ? mine[0] : null);
  if (fit) { A.setup(chat, { ...fresh(root), step: "room", server: fit.server }); return advance(chat, w); }
  if (waits?.root === root && !waits.refused && (waits.step !== "choose" || server)) { if (server) A.setup(chat, { server, error: "" }); return advance(chat, w); }
  if (chat === "discord" && mine.length) return discordBot(w, root, room, A.secretOf(mine[0]).token, server);
  return { need: "key" };
}
const fresh = (root) => ({ root, at: new Date().toISOString(), error: "", url: "", servers: [], server: "", refused: false, me: null, bot: null });

async function discordBot(w, root, room, token, server) {
  const who = await rest(w, token).whoami();
  if (!who.owner) refuse("Discord didn't say whose bot this is. Make one under your own account.");
  if (who.endpoint) refuse("This bot sends its clicks to a web address. Empty Interactions Endpoint URL on its page General Information, or make a new bot.");
  if (!refs.hasName(refs.me()) && who.owner.name) refs.setMe(who.owner.name);
  A.setup("discord", { ...fresh(root), step: "server", server: room?.server ?? server ?? "", url: discord.invite(who.app, room?.server), me: who.owner, bot: { ...who.bot, app: who.app } }, { token });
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
async function slackApp(w, root, room, key) {
  const { app, clientId, clientSecret, appToken } = await slack.createOwnApp({ configToken: key, name: `${refs.me().name}'s MnM`, fetch: w.fetch, base: w.base.slack });
  allow = { clientId, clientSecret };
  A.setup("slack", { ...fresh(root), step: "install", server: room?.server ?? "", bot: { app } }, { appToken });
  w.browse(newLink(w));
  return status("slack");
}

/** What came of installing the app. Its other key is in the vault already. */
function slackBot(got, room = A.load().setups.slack.server) {
  const { appToken } = A.setupSecret("slack") ?? refuse("The setup is gone. Start again in MnM."), { name } = refs.me();
  if (room && got.server !== room) refuse("That is another workspace than the one this project talks in. Open the link in MnM again and pick the right one.");
  A.add({ chat: "slack", server: got.server, serverName: got.serverName, me: { id: got.me.id, name: got.me.name || name }, bot: { id: got.bot.id, name: `${name}'s MnM`, app: got.app }, url: "" }, { botToken: got.botToken, appToken });
  A.setup("slack", { step: "room", server: got.server, error: "" });
}

/** The browser comes back from Slack with a code. Only through the last link that this process made, once, and for 10 minutes. */
export async function installed({ state, code, error }, world = {}) {
  const w = { ...WORLD, ...world }, given = Buffer.from(String(state ?? "")), ours = Buffer.from(allow?.state ?? ""), waits = A.load().setups.slack?.step === "install";
  if (!waits || !ours.length || given.length !== ours.length || !crypto.timingSafeEqual(given, ours) || w.now() - allow.at > FRESH) refuse("This link isn't one that MnM on this computer is waiting for, or it is too old. Open the one in MnM again.", 403);
  const { clientId, clientSecret, redirect } = allow;
  newLink(w); // this one is used up, whatever comes of it
  if (error || !code) refuse("Slack didn't add the app. Open the link in MnM again when you want to.");
  try { slackBot(await slack.exchange({ clientId, clientSecret, code, redirect, fetch: w.fetch, base: w.base.slack })); } catch (e) { A.setup("slack", { error: bot.sentence(e) }); throw e; }
  allow = null;
  return advance("slack", w);
}

/** When Slack doesn't send the browser back: the bot's token by hand. It doesn't say whose app it is, so the person adds their own id. */
async function pasted(w, token, me) {
  const s = A.load().setups.slack;
  if (s?.step !== "install") refuse("That is a bot token. MnM first needs an app configuration token, which starts with xoxe.xoxp-.");
  if (!A.isPerson("slack", me)) refuse("Add your own Slack member ID, such as U012AB3CD: in Slack, open your profile, then the three dots, Copy member ID.");
  slackBot({ ...await slack.api({ token, fetch: w.fetch, base: w.base.slack }).whoami(), botToken: token, app: s.bot?.app, me: { id: me, name: "" } });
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
  const s = A.load().setups[chat];
  if (!s) return status(chat);
  if (chat === "slack" && s.step === "install" && allow && w.now() - allow.at > FRESH * 0.8) newLink(w);
  try {
    if (s.step === "server" || s.step === "choose") {
      const { token } = A.setupSecret(chat) ?? refuse("The bot's token is gone. Connect it again.");
      const { servers } = who ?? await rest(w, token).whoami(), hit = s.server ? servers.find((x) => [x.id, x.name].includes(s.server)) : servers.length === 1 ? servers[0] : null;
      if (!hit) { A.setup(chat, !s.server && servers.length ? { step: "choose", servers, error: "" } : { step: "server", servers: [], error: "" }); return status(chat); }
      A.add({ chat, server: hit.id, serverName: hit.name, me: s.me, bot: s.bot, url: s.url }, { token });
      A.setup(chat, { step: "room", server: hit.id, error: "" });
    }
    if (A.load().setups[chat].step === "room") {
      const { root, server } = A.load().setups[chat], entry = A.entry(A.idOf(chat, server)) ?? refuse("The bot isn't connected any more. Connect it again.");
      const made = await bot.ensureRoom(root, refs.me(), await w.openChat(entry), { refs, serverName: entry.serverName });
      A.connectProject(root, { chat, server, serverName: entry.serverName, ...made });
      A.endSetup(chat);
      notes.set(root, made.note ?? "");
    }
  } catch (e) { if (A.load().setups[chat]) A.setup(chat, { error: bot.sentence(e, s.root), refused: e.code === "refused" && s.step !== "room" }); }
  return status(chat);
}

const mains = new Map(); // the panel asks every few seconds
const mainOf = async (project) => { if (!mains.has(project)) mains.set(project, await homeOf(project).catch(() => null)); return mains.get(project); };
const notes = new Map(); // what works less well than it could, by project: said once it is connected
let nudge = async () => {}; // has the bots looked at now, where they run
const live = new Map(); // bot id -> { state, why }, as its connection says
const shown = (chat, s) => ({ chat, name: A.CHATS[chat], project: s.root, step: s.step, url: s.step === "install" && !allow ? "" : s.url ?? "", ...(s.step === "install" && { byHand: `${slack.TOKENS_PAGE}/${s.bot?.app}/oauth` }), servers: s.servers ?? [], error: s.error ?? "" });
/** What the panel and the command line show. Never a key. */
export async function overview(project) {
  const all = A.load(), root = project ? await mainOf(project) : null;
  return {
    here: (root && Object.hasOwn(all.projects, root) && A.idOf(all.projects[root].chat, all.projects[root].server)) || null, // the bot of the project asked about
    bots: A.entries(all).map((e) => ({ id: e.id, chat: e.chat, name: A.CHATS[e.chat], serverName: e.serverName, me: e.me, bot: e.bot, people: e.people, invite: e.url, ...(live.get(e.id) ?? { state: "off", why: "" }),
      projects: Object.entries(A.projectsOf(e, all)).map(([project, p]) => ({ project, url: p.url, note: notes.get(project) ?? "" })) })),
    setups: Object.entries(all.setups).map(([chat, s]) => shown(chat, s)),
    chats: Object.entries(STEPS).map(([chat, s]) => ({ chat, name: A.CHATS[chat], ...s })),
  };
}
const status = (chat) => { const s = A.load().setups[chat]; return s ? shown(chat, s) : { chat, name: A.CHATS[chat], step: "done" }; };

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
export function watchChats({ t3 = t3Async, every = 3000, startBot = bot.startBot, world = {}, work = worker, now = Date.now } = {}) {
  const w = { ...WORLD, ...world }, running = new Map(), tries = new Map(), only = lock(path.join(home(), "chat.lock"), { now });
  let busy = false, over = false, worked = 0;
  const stopOne = async (id) => { const b = running.get(id); running.delete(id); live.delete(id); try { await (await b?.bot)?.stop(); } catch { /* it is gone either way */ } };
  async function start(entry) {
    const id = entry.id, chat = await w.openChat(entry);
    // The bot hears how its line is, and so does the panel.
    const heard = Object.create(chat, { connect: { value: (h) => chat.connect({ ...h, state: (state, why = "") => { if (running.has(id)) live.set(id, { state, why }); h.state?.(state, why); } }) } });
    return startBot({ entry: () => A.entry(id) ?? entry, projects: () => A.projectsOf(entry), chat: heard, tasks, t3 });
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
        await b.bot.catch((error) => { running.delete(id); live.set(id, { state: "refused", why: error.message }); });
      }
      for (const [chat, s] of Object.entries(all.setups)) {
        if (s.step === "choose" || (s.step === "install" && !allow) || s.refused) continue; // the person has to do something here first
        if (due(`setup ${chat}`, now() - Date.parse(s.at) < LONG && !s.error ? SOON : LATER)) await advance(chat, w);
      }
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

/** Slack sends the browser back to the panel's server, so that one has to make the link. */
async function viaServer(body) {
  const r = await fetch(`http://127.0.0.1:${WORLD.port}/api/chat/key`, { method: "POST", headers: { "X-MnM": "1" }, body: JSON.stringify(body) }), said = await r.json();
  return r.ok ? said : refuse(said.error);
}

const say = (s) => {
  if (s.step === "server") return `Now let the bot into the server: ${s.url}\nIf you may not add bots there, send this link to whoever runs the server. MnM waits and does the rest by itself.`;
  if (s.step === "install") return `${s.url ? `Now click Allow in Slack: ${s.url}\nIf an admin has to agree first, open the link again after that. ` : ""}If Slack doesn't lead back to MnM: copy the Bot User OAuth Token from ${s.byHand} and paste it in the MnM panel, under Settings, Work with others.`;
  if (s.step === "choose") return `The bot is in several servers. Say which: ${MNM} chat setup ${s.chat} --server <id>\n${s.servers.map((x) => `${x.id}  ${x.name}`).join("\n")}`;
  return s.error || "Making the room…";
};
const lines = (o) => [
  ...o.bots.flatMap((b) => [`${b.name}, ${b.serverName}: ${b.bot.name ?? "MnM"} of ${b.me.name}`, ...b.projects.map((p) => `  ${p.project}${p.url ? `  ${p.url}` : ""}${p.note ? `\n  ${p.note}` : ""}`), `  May give it work: only you${b.people.map((p) => `, ${p.name} (${p.id})`).join("")}`]),
  ...o.setups.map((s) => `${s.name}, not ready yet, for ${s.project}. ${[s.error, s.step !== "room" && say({ ...s, error: "" })].filter(Boolean).join("\n")}`),
];

/** mnm swarm chat ... `byUser`: a person sits at this terminal. `serve`: starts the panel's server, where the bots run. `running`: whether it does. */
export async function chat([what, ...args], { byUser, serve, running }) {
  const take = (name) => { const i = args.indexOf(name); if (i < 0) return undefined; const [, v] = args.splice(i, 2); if (!v) throw new Error(`${name} needs a value`); return v; };
  const project = take("--project") ?? ".", server = take("--server");
  const pick = (id) => { const fit = A.entries().filter((e) => (!server || [e.server, e.serverName].includes(server)) && (e.chat === "discord") === /^\d+$/.test(id)); if (fit.length !== 1) throw new Error(fit.length ? "Say in which server: --server <name>" : "No bot of yours is connected there"); return fit[0]; };
  if (!what) { const l = lines(await overview()); return console.log(l.length ? l.join("\n") : `No chat is connected. Connect one: ${MNM} chat setup discord|slack [--project <folder>]`); }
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
  if (what !== "setup") throw new Error(`${MNM} chat [setup discord|slack [--project <folder>] [--server <id>] | allow <user id> [name] | deny <user id> | off [discord|slack]]`);
  const which = known(args.shift());
  if (args.length) throw new Error("Nothing was connected. A key never goes into the command, where others can see it: MnM asks for it."); // what it was isn't repeated here
  await serve();
  const own = !(await running());
  // Somebody has to be there when Slack sends the browser back.
  const door = own && http.createServer((req, res) => { const url = new URL(req.url, "http://127.0.0.1"); if (req.method === "GET" && url.pathname === "/api/chat/slack" && req.headers.host === `127.0.0.1:${WORLD.port}`) void backPage(url, res); else { res.writeHead(404); res.end(); } });
  if (door) await new Promise((ok, no) => door.once("error", no).listen(WORLD.port, "127.0.0.1", ok));
  try {
    let s = await connect({ chat: which, project: path.resolve(project), server });
    if (s.need) {
      const { page, steps, key } = STEPS[which];
      if (process.stdin.isTTY) { console.log(`${page}\n${steps.map((x, i) => `${i + 1}. ${x}`).join("\n")}`); openBrowser(page); }
      const given = { chat: which, project: path.resolve(project), server, key: (await askKey(key)) || refuse("Nothing was connected: no key came in.") };
      s = which === "slack" && !own ? await viaServer(given) : await connect(given);
    }
    for (let told = ""; s.step !== "done"; s = own && s.step !== "install" ? await advance(which) : status(which)) {
      if (say(s) !== told) console.log(told = say(s));
      if (s.step === "choose") return;
      if (!own && s.step === "server") return console.log("You can close this: the panel's server goes on.");
      await new Promise((r) => setTimeout(r, s.error ? 15000 : 4000));
    }
  } finally { door?.closeAllConnections(); door?.close(); }
  console.log(`CONNECTED. ${lines(await overview()).join("\n")}${own ? `\nThe bot runs while MnM's panel server does: ${MNM} ui --background` : ""}`);
}
