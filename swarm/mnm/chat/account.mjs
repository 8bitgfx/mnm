// Which bots of this person are connected, for which projects, and who may give them work: home()/chat.json. The keys are in the vault, never in that file.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { deleteKey, setKey, vaultKey } from "../basics/keys.mjs";
import { me as myself } from "../tasks/refs.mjs";
import { line } from "../tasks/task.mjs";

export const CHATS = { discord: "Discord", slack: "Slack" };
export const chatFile = () => path.join(home(), "chat.json");
const part = (v) => typeof v === "string" && /^[A-Za-z0-9][\w.-]{0,63}$/.test(v);
/** What a person's id looks like in each chat. A name is none: anybody can call themselves that. */
const PERSON = { discord: /^\d{15,22}$/, slack: /^[UW][A-Z0-9]{5,30}$/ };
export const isPerson = (chat, id) => typeof id === "string" && PERSON[chat].test(id);
const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status, advice: true }); };
const somebody = (p) => (part(p?.id) ? { id: p.id, name: line(p.name, 40) || p.id } : null);
const link = (v) => (typeof v === "string" && /^https:\/\/[^\s"<>]+$/.test(v) ? v : "");
const object = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const each = (o, f) => Object.fromEntries(Object.entries(object(o)).flatMap(([k, v]) => { const x = f(v, k); return x ? [[k, x]] : []; }));

/** A bot is one person's in one server. */
export const idOf = (chat, server) => `${chat}:${server}`;
/** What a key is called in the vault. `new`: that of a bot whose setup isn't over, so its server isn't known yet. */
const nameOf = (id) => `MNM_CHAT_${id.replace(/\W/g, "_")}`.slice(0, 64);

function botOf(b, id) {
  const [chat, server] = id.split(":"), me = somebody(b?.me);
  return me && Object.hasOwn(CHATS, chat) && part(server) ? { me, bot: { ...somebody(b.bot), app: part(b.bot?.app) ? b.bot.app : "" }, people: (Array.isArray(b.people) ? b.people : []).map(somebody).filter(Boolean), serverName: line(b.serverName, 100) || server, url: link(b.url), at: line(b.at, 40), guessed: b.guessed === true } : null;
}
const projectOf = (p) => (Object.hasOwn(CHATS, p?.chat) && part(p.server) && part(p.room) ? { chat: p.chat, server: p.server, serverName: line(p.serverName, 100) || p.server, room: p.room, url: link(p.url) } : null);

/**
 * { projects: { "<main folder>": { chat, server, serverName, room, url } }, bots: { "<chat>:<server>": { me, bot, people, serverName, url, at } }, setups: { "<chat>": … } }.
 * `me` is the owner's own account there; `at`: since when it has this key; `guessed`: Slack only said who clicked Allow, which may be an admin. A setup that waits for something, such as somebody who may add the bot, is written down, so a restart costs nothing (app/chat.mjs).
 */
export function load() {
  const s = readJson(chatFile());
  return { projects: each(s?.projects, projectOf), bots: each(s?.bots, botOf), setups: each(s?.setups, (x, chat) => (Object.hasOwn(CHATS, chat) && typeof x?.root === "string" ? x : null)) };
}

/** `change` gets what is there and gives what is new in it. Written in one go, so nobody reads half of it. */
export function save(change) {
  const now = load(), next = { ...now, ...change(now) }, tmp = `${chatFile()}.${process.pid}.tmp`;
  fs.mkdirSync(home(), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, chatFile());
  return load();
}
const without = (o, k) => { const { [k]: gone, ...rest } = o; return rest; };

/** What bot.mjs and openChat() take for a bot. Null when there is none. */
export const entry = (id, s = load()) => { const b = s.bots[id], [chat, server] = id.split(":"); return b ? { id, chat, server, ...b } : null; };
export const entries = (s = load()) => Object.keys(s.bots).map((id) => entry(id, s));
export const projectsOf = ({ chat, server }, s = load()) => each(s.projects, (p) => (p.chat === chat && p.server === server ? p : null));

/** `secret`: { token } of a Discord bot, { botToken, appToken } of a Slack app. Connecting again keeps the people who were allowed, for the same owner. */
export function add({ chat, server, serverName, me, bot, url, guessed = false }, secret) {
  const id = idOf(chat, server);
  if (!botOf({ me }, id)) refuse("This server or the bot's owner can't be written down");
  setKey(nameOf(id), JSON.stringify(secret));
  return entry(id, save((s) => ({ bots: { ...s.bots, [id]: { me, bot, serverName, url, guessed, at: new Date().toISOString(), people: s.bots[id]?.me.id === me.id ? s.bots[id].people : [] } } })));
}

/** Forgets a bot, its key and its projects. What is in the repository and in the chat stays: others use it. */
export function remove(id) {
  const [chat, server] = id.split(":");
  save((s) => ({ bots: without(s.bots, id), projects: each(s.projects, (p) => (p.chat === chat && p.server === server ? null : p)) }));
  deleteKey(nameOf(id));
}

const read = (name) => { try { return JSON.parse(vaultKey(name)); } catch { return null; } };
export const secretOf = ({ id, chat }) => read(nameOf(id)) ?? refuse(`MnM's key for ${CHATS[chat]} is gone. Connect it again.`, 409);

const change = (id, people) => { const b = entry(id) ?? refuse("That bot isn't connected", 404); return entry(id, save((s) => ({ bots: { ...s.bots, [id]: { ...s.bots[id], people: people(b) } } }))); };
/** Lets somebody give this MnM work. Whoever calls this makes sure that the owner said so. */
export const allow = (id, person) => change(id, (b) => {
  if (!isPerson(b.chat, person?.id)) refuse(b.chat === "discord" ? "That is no Discord user id: it has 17 to 20 digits. In Discord's settings under Advanced, turn on Developer Mode. Then right-click the person and choose Copy User ID." : "That is no Slack member ID, such as U012AB3CD. In Slack, open the person's profile, then the three dots, Copy member ID.");
  if (person.id === b.bot.id) refuse("That is a bot. Only people can give your MnM work.");
  return person.id === b.me.id ? b.people : [...b.people.filter((p) => p.id !== person.id), somebody(person)];
});
export const deny = (id, userId) => change(id, (b) => b.people.filter((p) => p.id !== userId));

/** `root`: the project's main folder. `room`: what refs.room() says. */
export const connectProject = (root, { chat, server, serverName, room, url }) => save((s) => ({ projects: { ...s.projects, [root]: { chat, server, serverName, room, url } } }));

/** Has a bot start anew: something about it was put right. */
export const touch = (id) => save((s) => (s.bots[id] ? { bots: { ...s.bots, [id]: { ...s.bots[id], at: new Date().toISOString() } } } : {}));

/** A setup that isn't over. With `secret` its key is kept too. */
export function setup(chat, what, secret) {
  if (secret) setKey(nameOf(`${chat}:new`), JSON.stringify(secret));
  return save((s) => ({ setups: { ...s.setups, [chat]: { ...s.setups[chat], ...what } } })).setups[chat];
}
export const setupSecret = (chat) => read(nameOf(`${chat}:new`));
export function endSetup(chat) {
  save((s) => ({ setups: without(s.setups, chat) }));
  deleteKey(nameOf(`${chat}:new`));
}

/** The chat itself, ready to connect. */
export async function openChat(e, keys = secretOf(e)) {
  if (e.chat === "discord") return (await import("./gateway.mjs")).discordBot({ token: keys.token, server: e.server, me: e.me });
  const app = (await import("./socket.mjs")).slackApp({ botToken: keys.botToken, appToken: keys.appToken, server: e.server, me: e.me });
  return Object.assign(app, { command: (await import("./slack.mjs")).commandOf(e.bot.name, myself().id) }); // everybody's own there, and the same as in createOwnApp()
}
