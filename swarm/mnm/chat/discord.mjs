// Discord: what a task looks like there, its clicks and mentions as our events, and its REST API with the waiting it asks for.
import crypto from "node:crypto";
import { cut, decode, encode, plain } from "./post.mjs";

const API = "https://discord.com/api/v10", AGENT = "DiscordBot (https://github.com/8bitgfx/mnm, 1)";
const FORUM = 15, TEXT = 0, HAS_THREAD = 32, THREADS = [10, 11, 12], PRIVATE = 64, NO_PREVIEWS = 4, SILENT = 4096, WEEK = 10080, DAY = 86400000;
const WORDS = { open: "Open", taken: "Taken", handed: "Handed in", merged: "Merged", stopped: "Stopped" };
const over = (state) => state === "merged" || state === "stopped";

/** Every permission the bot asks for, and nothing more. Manage Channels only makes the forum and its tags: a forum made by hand works without it. */
export const PERMISSIONS = {
  "View Channels": 1n << 10n, "Send Messages": 1n << 11n, // in a forum this makes posts
  "Send Messages in Threads": 1n << 38n, "Manage Threads": 1n << 34n, // tags, and putting finished posts away
  "Read Message History": 1n << 16n, // mentions from while this computer was off, and answering them
  "Create Public Threads": 1n << 35n, // only where there are no forums: a forum doesn't ask for it
  "Manage Channels": 1n << 4n,
};
export const permissions = String(Object.values(PERMISSIONS).reduce((a, b) => a | b));
/** The page on which somebody lets the bot into their server. */
export const invite = (appId, server) => `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: appId, scope: "bot applications.commands", permissions, integration_type: "0", ...(server && { guild_id: server, disable_guild_select: "true" }) })}`;

const SHORTCUT = "Give to MnM";
const WHAT = { tasks: "Show the shared tasks", task: "Post a new task", take: "Take a task", stop: "Stop a task", ask: "Ask about a task", answer: "Answer a question", approve: "Approve finished work", status: "What MnM is doing", help: "How this works" };
/** What /mnm and the message menu offer. Only in servers (contexts 0) where the bot was invited (integration type 0). */
export const commands = [
  { type: 1, name: "mnm", description: "Tasks that several people's MnM share", contexts: [0], integration_types: [0], options: [
    { type: 3, name: "what", description: "What to do", required: true, choices: Object.entries(WHAT).map(([value, name]) => ({ name, value })) },
    { type: 3, name: "text", description: "Which task, or what to say", max_length: 4000 },
  ] },
  { type: 3, name: SHORTCUT, contexts: [0], integration_types: [0] },
];

/** `code`: gone, refused, busy, down, or bad: Discord didn't take what we sent. */
const oops = (code, message, more) => Object.assign(new Error(message), { code, ...more });
const oneLine = (s, n) => cut(String(s ?? "").replace(/\s+/g, " ").trim(), n);
/** Ids go into addresses, and some come from the repository, where anybody may have written them. */
const id = (v) => (/^\d{1,20}$/.test(v) ? String(v) : (() => { throw oops("gone", "That isn't a place in Discord."); })());

// ---- what comes in

/** One interaction as our event, or null when it isn't ours. `raw` answers it: it holds a secret for 15 minutes, so it is never logged. */
export function toEvent(p) {
  const d = p?.data, who = p?.member?.user ?? p?.user, c = p?.channel, inside = THREADS.includes(c?.type) ? c : null;
  // Without a forum the first message of a task is in the channel, and its thread has the same id.
  const thread = inside?.id ?? (p?.message && (p.message.thread || (p.message.flags ?? 0) & HAS_THREAD) ? p.message.id : null);
  if (!p?.guild_id || !who?.id || !d || ![2, 3, 5].includes(p.type)) return null;
  const event = {
    id: p.id, kind: "press", chat: "discord", server: p.guild_id, room: inside?.parent_id || p.channel_id || c?.id, thread, message: p.message?.id ?? null,
    user: { id: who.id, name: oneLine(p.member?.nick || who.global_name || who.username, 80) }, bot: who.bot === true,
    action: "", task: "", extra: "", fields: {}, text: "", title: oneLine((inside ?? p.message?.thread)?.name, 100), raw: { id: p.id, token: p.token, app: p.application_id },
  };
  if (p.type === 2 && d.type === 3) {
    if (d.name !== SHORTCUT) return null;
    const text = String(d.resolved?.messages?.[d.target_id]?.content ?? "");
    return { ...event, kind: "message", action: "task", message: d.target_id ?? null, text, fields: { text } };
  }
  if (p.type === 2) {
    if (d.name !== "mnm") return null;
    const said = (name) => String(d.options?.find((o) => o.name === name)?.value ?? ""), action = said("what") || "help", text = said("text");
    return Object.hasOwn(WHAT, action) ? { ...event, kind: "command", action, text, fields: { text } } : null;
  }
  const code = decode(d.custom_id), what = code && { action: code.action, task: code.task, extra: code.extra };
  if (!what) return null;
  if (p.type === 3) return d.component_type === 2 ? { ...event, ...what } : null;
  const inputs = (d.components ?? []).flatMap((x) => x.component ?? x.components ?? []).filter((x) => x.type === 4);
  const fields = Object.fromEntries(inputs.map((x) => [x.custom_id, String(x.value ?? "")]));
  return { ...event, ...what, kind: "form", fields, text: fields.text ?? "" };
}

/**
 * A message that mentions this bot by name, as the same words /mnm takes, or null for any other: what people say to each other is thrown away here, unread.
 * `at`: { room, thread, title } of where it is. `text`: all but the mention. `action` and `fields.text`: the first word, when it is one of ours, and the rest.
 * `role`: the role Discord made for the bot, which has the bot's name, so people pick it by mistake. That counts too (role: true on the event), but its text may be
 * empty. An edited message is no order: who reads it can't know what it said before. Discord promises the words only to a bot that is mentioned itself, and says nothing about its role.
 */
export function toMention(m, bot, server, at, role = null) {
  const call = new RegExp(`<@!?${bot}>${role ? `|<@&${role}>` : ""}`, "g"), text = String(m?.content ?? ""), byRole = !!role && !!m?.mention_roles?.includes(role);
  if (!m?.author?.id || m.author.id === bot || m.edited_timestamp || ![0, 19].includes(m.type ?? 0) || !(byRole || m.mentions?.some((u) => u.id === bot)) || !(text.match(call) || (byRole && !text))) return null; // a reply mentions without saying so: that is no order
  const said = text.replace(call, " ").trim(), [first = ""] = said.split(/\s+/), action = Object.hasOwn(WHAT, first.toLowerCase()) ? first.toLowerCase() : "";
  return {
    id: m.id, kind: "mention", chat: "discord", server, room: at.room, thread: at.thread, message: m.id, at: new Date(m.timestamp).toISOString(),
    user: { id: m.author.id, name: oneLine(m.member?.nick || m.author.global_name || m.author.username, 80) }, bot: m.author.bot === true || !!m.webhook_id,
    action, task: "", extra: "", fields: { text: action ? said.slice(first.length).trim() : said }, text: said, title: at.title, ...(byRole && { role: true }), raw: { channel: m.channel_id },
  };
}

// ---- what goes out

const code = (x) => { const s = encode(x.action, x.task, x.extra); if (s.length > 100) throw oops("bad", "That is too long for a button."); return s; };
function buttons(list = []) {
  const all = new Map(list.map((b) => [code(b), b])); // Discord refuses a message with the same code twice
  if (!all.size) return [];
  return [{ type: 1, components: [...all].slice(0, 5).map(([custom_id, b]) => ({ type: 2, style: { good: 3, bad: 4 }[b.style] ?? 2, label: oneLine(b.label, 80) || "…", custom_id })) }];
}
/** A nonce as 16 signs nobody sees, in the message itself. Discord forgets nonces within minutes, and a message found later has to say which one it is. */
const marks = (nonce) => (nonce ? Array.from(crypto.createHash("sha256").update(nonce).digest().subarray(0, 4), (b) => [6, 4, 2, 0].map((s) => "\u200b\u200c\u2060\u2063"[(b >> s) & 3]).join("")).join("") : "");
/** The text of a message. The state and whose MnM speaks are small print under it, and are never cut off. */
function body(msg, { by, title = false, nonce } = {}) {
  const small = [WORDS[msg.state], by && `${plain(by, 80)}'s MnM`].filter(Boolean).join(" · "), sign = marks(nonce), foot = small ? `\n-# ${sign}${small}` : sign;
  const text = [title && msg.title && `**${plain(msg.title, 200)}**`, String(msg.text ?? "").trim()].filter(Boolean).join("\n");
  return { content: `${cut(text, 2000 - foot.length)}${foot}`.trim() || "…", components: buttons(msg.buttons), allowed_mentions: { parse: [], replied_user: false } };
}

/** What goes back as the immediate answer to an event. Private, always. */
export function replyBody(event, reply) {
  if (reply?.form) {
    if (event.kind === "form") throw oops("bad", "Discord can't open a form from a form.");
    const f = reply.form;
    return { type: 9, data: { custom_id: code(f), title: oneLine(f.title, 45) || "MnM", components: f.fields.slice(0, 5).map((x) => ({
      type: 18, label: oneLine(x.label, 45) || "…",
      component: { type: 4, custom_id: cut(x.id, 100), style: x.long ? 2 : 1, required: !x.optional, max_length: x.long ? 4000 : 200, ...(x.value && { value: cut(x.value, x.long ? 4000 : 200) }) },
    })) } };
  }
  if (reply?.wait) return { type: 5, data: { flags: PRIVATE } };
  if (!reply) return event.message && event.kind !== "message" ? { type: 6 } : { type: 4, data: { ...body({ text: "Done." }), flags: PRIVATE } };
  return { type: 4, data: { ...body(reply, { title: true }), flags: PRIVATE | NO_PREVIEWS } };
}

// ---- the API

const slug = (s) => oneLine(s, 100).toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "mnm";
const MARK = /(?<![\w.-])mnm:[\w.-]+/;
// Discord's numbers: no such channel, no way into it, not allowed there, "this thread is put away", locked, a message that has its thread already, and not for this kind of channel.
const NO_CHANNEL = 10003, NO_ACCESS = 50001, NO_PERMISSION = 50013, ARCHIVED = 50083, LOCKED = 160005, HAS_ONE = 160004, WRONG_TYPE = 50024;
/** The smallest id a message of that time can have. */
const idAt = (ms) => BigInt(Math.max(0, Math.floor(ms) - 1420070400000)) << 22n;
/**
 * The tag for each state: { open: "<id>"... }. By the ids that were written down when the forum was made, so people may name and style them as they like, or else by their
 * names. When none fits, the first ones only a bot may set are ours, in the order they were made in.
 */
export function ourTags(tags, ids = {}) {
  const states = Object.keys(WORDS), named = (s) => tags.find((t) => t.name.trim().toLowerCase() === WORDS[s].toLowerCase())?.id;
  const found = states.map((s) => [s, tags.some((t) => t.id === ids?.[s]) ? ids[s] : named(s)]).filter(([, id]) => id), only = tags.filter((t) => t.moderated);
  return Object.fromEntries(found.length || only.length < states.length ? found : states.map((s, i) => [s, only[i].id]));
}
/** Whether what Discord has says all that ours says. It adds fields of its own. */
const covers = (theirs, ours) => (Array.isArray(ours) ? Array.isArray(theirs) && theirs.length === ours.length && ours.every((x, i) => covers(theirs[i], x))
  : ours && typeof ours === "object" ? !!theirs && Object.entries(ours).every(([k, v]) => covers(theirs[k], v)) : theirs === ours);

/** `most`: how long a call may wait for its turn, in ms, before it says "busy". `pause`: between tries when Discord is down. */
export function api({ token = "", fetch = (...a) => globalThis.fetch(...a), base = API, most = 30000, pause = 500 } = {}) {
  token = String(token).trim();
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const lanes = new Map(), buckets = new Map(), until = new Map(), rooms = new Map(), known = new Map(), places = new Map(), roles = new Map();
  let everything = 0, dead = false, self;

  // Discord counts per kind of call and per channel or server: the first id of an address is that, the rest doesn't count.
  const laneOf = (method, path) => `${method} ${path.split("?")[0].split("/").map((x, i) => (i > 2 && /^\d+$/.test(x) ? ":" : x)).join("/")}`;
  const bucketOf = (lane) => (buckets.has(lane) ? `${buckets.get(lane)} ${lane.match(/\/\d+/)?.[0] ?? ""}` : lane);
  function inTurn(lane, run) {
    const mine = (lanes.get(lane) ?? Promise.resolve()).then(run), quiet = mine.catch(() => {}).then(() => {
      if (lanes.get(lane) === quiet) lanes.delete(lane);
      if (until.size > 500) for (const [k, t] of until) if (t < Date.now()) until.delete(k);
      if (buckets.size > 500) for (const k of buckets.keys()) if (!lanes.has(k)) buckets.delete(k);
    });
    lanes.set(lane, quiet);
    return mine;
  }

  /** `quick`: answers to a click. They have their own limits, so they neither wait behind other calls nor hold them up. `again`: doing it twice does no harm. */
  function call(method, path, data, { quick = false, again = method !== "POST", wait = most, secret } = {}) {
    const lane = laneOf(method, path);
    const run = async () => {
      const end = Date.now() + wait;
      for (let fails = 0, limits = 0; ;) {
        if (!quick) {
          if (dead || !/^[\w.-]+$/.test(token)) throw oops("refused", "Discord doesn't accept this bot token. Make a new one on the bot's page at discord.com/developers and connect it again.");
          const hold = Math.max(until.get(bucketOf(lane)) ?? 0, everything) - Date.now();
          if (hold > 0) {
            if (Date.now() + hold > end) throw oops("busy", "Discord wants MnM to slow down.", { wait: hold });
            await sleep(hold); continue;
          }
        }
        let r, d = null;
        try {
          r = await fetch(`${base}${path}`, { method, signal: AbortSignal.timeout(Math.min(15000, wait)), headers: { "user-agent": AGENT, ...(!quick && { authorization: `Bot ${token}` }), ...(data && { "content-type": "application/json" }) }, ...(data && { body: JSON.stringify(data) }) });
          const text = await r.text();
          try { d = JSON.parse(text); } catch { /* nothing, or a page of their front door */ }
        } catch { r = null; } // the reason isn't passed on: its words can hold the address or the token
        if (!r || r.status >= 500) {
          if (!again || ++fails > 2 || Date.now() + pause * fails > end) throw oops("down", "Discord can't be reached.");
          await sleep(pause * fails); continue;
        }
        const h = (k) => r.headers.get(`x-ratelimit-${k}`);
        if (!quick) {
          if (h("bucket")) buckets.set(lane, h("bucket"));
          if (h("remaining") === "0" && Number(h("reset-after")) > 0) until.set(bucketOf(lane), Date.now() + Number(h("reset-after")) * 1000);
        }
        if (r.status === 429) {
          const ms = Math.max(1, Math.ceil((Number(d?.retry_after ?? r.headers.get("retry-after")) || 1) * 1000)), then = Date.now() + ms;
          if (!quick) { if (d?.global || h("global")) everything = then; else until.set(bucketOf(lane), then); }
          if (then > end || ++limits > 5) throw oops("busy", "Discord wants MnM to slow down.", { wait: ms });
          if (quick) await sleep(ms);
          continue;
        }
        if (r.ok) return d;
        if (r.status === 401 && !quick) dead = true; // asking on with a dead token gets the whole address banned
        throw explain(r.status, d, secret);
      }
    };
    return quick ? run() : inTurn(lane, run);
  }

  function explain(status, d, secret) {
    const at = d?.code, more = { status, at };
    if (status === 401 && !secret) return oops("refused", "Discord doesn't accept this bot token. Make a new one on the bot's page at discord.com/developers and connect it again.", more);
    if (at === 40060) return oops("gone", "That click was answered already.", more);
    if (secret && (status === 401 || status === 404)) return oops("gone", "That click is too old to answer.", more);
    if (at === 50005) return oops("refused", "Another bot wrote that message, so only that bot can change it.", more);
    if (at === LOCKED) return oops("refused", `That post is locked, and MnM's bot may only write there with "Manage Threads".`, more);
    if (at === 160006) return oops("refused", "This server has as many open threads as Discord allows. Close some, then try again.", more);
    if (status === 404) return oops("gone", "That place or message isn't in Discord any more.", more);
    if (status === 403) return at && at !== 40333 ? oops("refused", `Discord doesn't allow that. MnM's bot needs these permissions there: ${Object.keys(PERMISSIONS).join(", ")}.`, more) : oops("down", "Discord's front door turned MnM away for now.", more);
    let why = String(d?.message ?? status), e = d?.errors, where = "";
    while (e && typeof e === "object" && !Array.isArray(e._errors)) { const k = Object.keys(e)[0]; where = where ? `${where}.${k}` : k; e = e[k]; }
    if (e?._errors?.[0]) why += ` ${where}: ${e._errors[0].message}`;
    for (const x of [token, secret]) if (x) why = why.replaceAll(x, "[removed]");
    return oops("bad", `Discord didn't take it: ${cut(why, 200)}`, more);
  }

  /** Whether a room is there. False only when Discord says that it doesn't exist; not seeing it, or not reaching Discord, throws. */
  async function roomThere(room) {
    try { await call("GET", `/channels/${id(room)}`); return true; } catch (e) { if (e.at === NO_CHANNEL) return false; throw e; }
  }
  /** Marks an error `room: true` when the trouble is the forum and not one post in it: the forum was deleted, or the bot isn't let in. `direct`: the call was about the forum itself. */
  async function inRoom(room, direct, f) {
    try { return await f(); } catch (e) {
      if (e.code === "refused" && [NO_ACCESS, NO_PERMISSION].includes(e.at)) e.room = true;
      else if (e.code === "gone" && (direct || await roomThere(room).catch(() => true) === false)) e.room = true;
      throw e;
    }
  }
  const link = (server, room) => `https://discord.com/channels/${server}/${room}`;
  /** What a room is, asked of Discord itself: a forum with its tags, or (`text`) a normal channel, where each task is a message with a thread. */
  const keepRoom = (c) => { const r = { text: c.type === TEXT, tags: c.available_tags ?? [], server: c.guild_id }; rooms.set(c.id, r); return r; };
  const roomOf = async (room, fresh) => (!fresh && rooms.get(room)) || keepRoom(await call("GET", `/channels/${id(room)}`));
  const tagsOf = async (room, fresh) => ourTags((await roomOf(room, fresh)).tags, known.get(room));
  /** The tags of a room, as the repository has them. */
  const know = (room, ids) => { if (ids) known.set(room, ids); };
  /** Those of a room that was made before the ids were written down. */
  const idsOf = async (room) => ((await roomOf(room)).text ? null : tagsOf(room));
  const isFirst = (ref) => ref.message === ref.thread;
  /** The channel a message is in. */
  const holderOf = async (ref) => id(isFirst(ref) && (await roomOf(ref.room)).text ? ref.room : ref.thread);
  const myself = async () => (self ??= await call("GET", "/users/@me"));

  /**
   * The forum of a project. Found again by the mnm:<marker> in its topic; without `marker` it is the one in `topic`, else made from the name. Tags that are missing are added, the
   * user's stay. One made by hand, with the same name, is taken when the bot can't make one. Forums are for Community servers and a few others; any other server gets a normal channel. `note`: what doesn't work as well as it could.
   */
  async function makeRoom(server, { name, topic = "", marker, style }) {
    server = id(server); name = slug(name);
    const mark = marker ? `mnm:${marker}` : topic.match(MARK)?.[0] ?? `mnm:${name}`.slice(0, 80), signed = (text) => `${cut(text.replace(mark, "").trim(), 900)}\n${mark}`.trim();
    const tag = (state) => { const t = style?.tags?.[state]; return { name: t?.name || WORDS[state], moderated: true, ...(t?.emoji && { emoji_name: t.emoji }) }; }; // moderated: nobody sets "Merged" by hand
    const made = { name: style?.name ?? name, topic: signed(topic), ...(style?.group && { parent_id: id(style.group) }) }, make = (more) => call("POST", `/guilds/${server}/channels`, { ...made, ...more }).catch((e) => { // the group may be gone or full by now
      if (e.code !== "bad" || !made.parent_id || e.at === WRONG_TYPE) throw e;
      delete made.parent_id;
      return call("POST", `/guilds/${server}/channels`, { ...made, ...more });
    }), forums = (await call("GET", `/guilds/${server}/channels`)).filter((c) => c.type === FORUM || c.type === TEXT).sort((a, b) => b.type - a.type);
    let c = forums.find((x) => x.topic?.match(MARK)?.[0] === mark), note;
    if (!c) {
      try { c = await make({ type: FORUM, available_tags: Object.keys(WORDS).map(tag) }); } catch (no) {
        let e = no;
        if (e.code !== "refused" && e.code !== "bad") throw e;
        c = forums.find((x) => slug(x.name) === name && !MARK.test(x.topic ?? ""));
        // Which words Discord has for "no forums here" isn't written anywhere. So a normal channel is just tried where forums aren't promised; without the permission that is refused as well.
        if (!c && e.status !== 401 && (e.at === WRONG_TYPE || await noForums(server))) try { c = await make({ type: TEXT }); } catch (x) { if (x.code !== "refused" && x.code !== "bad") throw x; e = x; }
        if (!c && (e.status === 401 || e.at === NO_ACCESS)) throw e;
        if (!c && e.code === "refused") throw oops("refused", `MnM's bot may not make channels in this server. Give its role "Manage Channels", or make a forum channel named "${name}" yourself that the bot can see (a text channel where there are no forums). Then try again.`, { at: e.at });
        if (!c) throw oops("refused", `This server didn't let MnM make a channel. Make a forum channel named "${name}" yourself (a text channel where there are no forums). Then try again. (${e.message})`, { at: e.at });
      }
    }
    const text = c.type === TEXT, tags = c.available_tags ?? [], named = (s) => tags.find((t) => t.name.toLowerCase() === tag(s).name.toLowerCase())?.id,
      // A forum of ours may be there though its tags' ids were never written down: the program ended in between, or another one made it. Their names say which they are.
      have = ourTags(tags, { ...Object.fromEntries(Object.keys(WORDS).map((s) => [s, named(s)]).filter(([, x]) => x)), ...known.get(c.id) }), missing = text ? [] : Object.keys(WORDS).filter((s) => !have[s]).slice(0, Math.max(0, 20 - tags.length));
    const unsigned = c.topic?.match(MARK)?.[0] !== mark;
    if (missing.length || unsigned) {
      try { c = await call("PATCH", `/channels/${c.id}`, { ...(!text && { available_tags: [...tags, ...missing.map(tag)] }), ...(unsigned && { topic: signed(c.topic ?? "") }) }); } catch (e) {
        if (e.code !== "refused") throw e;
        note = `The posts have no tags for their state, because MnM's bot lacks "Manage Channels" in #${c.name}. The state is still written in each post.`;
      }
    }
    if (text) note = "This server has no forums, so tasks are threads in a normal channel.";
    keepRoom(c);
    const ids = text ? null : ourTags(c.available_tags ?? [], have);
    know(c.id, ids);
    const has = BigInt((await call("GET", `/channels/${c.id}/permissions/member/${(await myself()).id}`))?.permissions ?? 0);
    const lacks = Object.entries(PERMISSIONS).filter(([k, bit]) => k !== "Manage Channels" && (text || k !== "Create Public Threads") && !(has & bit) && !(has & 8n)).map(([k]) => `"${k}"`); // 8: administrator
    if (lacks.length) throw oops("refused", `MnM's bot may not do enough in #${c.name}. In that channel's settings, under Permissions, give the bot's role ${lacks.join(" and ")}. Then try again.`);
    return { room: c.id, url: link(server, c.id), ...(ids && { tags: ids }), ...(note && { note }) };
  }
  /** How the server is laid out: its groups that everybody can see and write in, with room for one more, and the channels everybody sees. No messages. */
  async function layout(server) {
    const all = (await call("GET", `/guilds/${id(server)}/channels`)).sort((a, b) => a.position - b.position), HIDDEN = 1n << 10n, SILENCED = 1n << 11n | 1n << 38n;
    const denied = (c, bits) => (c.permission_overwrites ?? []).some((o) => o.id === server && BigInt(o.deny ?? 0) & bits), kinds = { 0: "text", 2: "voice", 5: "news", 13: "stage", 15: "forum", 16: "media" };
    return {
      groups: all.filter((c) => c.type === 4 && !denied(c, HIDDEN | SILENCED) && all.filter((x) => x.parent_id === c.id).length < 50).map((c) => ({ id: c.id, name: oneLine(c.name, 100) })),
      channels: all.filter((c) => kinds[c.type] && !denied(c, HIDDEN)).map((c) => ({ name: oneLine(c.name, 100), kind: kinds[c.type], group: c.parent_id ?? null, topic: oneLine(c.topic, 100) })),
    };
  }

  /** Whether the server isn't a Community, so that it probably has no forums. */
  const noForums = async (server) => { const s = (await call("GET", "/users/@me/guilds")).find((x) => x.id === server); return !!s?.features && !s.features.includes("COMMUNITY"); };

  /** Starts the thread of a message in a normal channel. Null when it had one that is gone. */
  async function start(room, message, title) {
    try { await call("POST", `/channels/${room}/messages/${message}/threads`, { name: oneLine(title, 100) || "Task", auto_archive_duration: WEEK }, { again: true }); } catch (e) {
      if (e.at !== HAS_ONE || !await call("GET", `/channels/${message}`).catch(gone)) { if (e.at === HAS_ONE) return null; throw e; }
    }
    return { chat: "discord", server: (await roomOf(room)).server, room, thread: message, message };
  }
  /** A post is a thread, and its first message has the thread's own id: in a forum it is in the thread, in a normal channel the thread hangs on it. */
  const post = (room, msg, { by } = {}) => inRoom(room, true, async () => {
    room = id(room);
    if ((await roomOf(room)).text) {
      const m = await send(room, { ...body(msg, { by, title: true }), flags: NO_PREVIEWS, nonce: crypto.randomBytes(12).toString("hex") });
      return start(room, m.id, msg.title); // ended before this, find() does it
    }
    const open = async (tags) => {
      const tag = tags[msg.state];
      return call("POST", `/channels/${room}/threads`, { name: oneLine(msg.title, 100) || "Task", auto_archive_duration: WEEK, ...(tag && { applied_tags: [tag] }), message: { ...body(msg, { by }), flags: NO_PREVIEWS } });
    };
    let t;
    try { t = await open(await tagsOf(room)); } catch (e) { if (e.code !== "bad") throw e; t = await open(await tagsOf(room, true)); } // somebody changed the tags meanwhile
    return { chat: "discord", server: t.guild_id, room, thread: t.id, message: t.message?.id ?? t.id };
  });

  /** Does it again once when another bot put the post away in between. */
  const twice = async (f) => { try { return await f(); } catch (e) { if (e.at !== ARCHIVED) throw e; return f(); } };
  const gone = (e) => { if (e.code !== "gone") throw e; return null; };

  /** Puts the tag of this state on a post, takes it out of the archive for that, and gives it back as it was before. */
  async function mark(ref, state) {
    const room = id(ref.room), at = `/channels/${id(ref.thread)}`, t = await call("GET", at), away = !!t.thread_metadata?.archived;
    const wanted = (tags) => {
      const ours = Object.values(tags), now = tags[state], old = t.applied_tags ?? [];
      const next = now ? [now, ...old.filter((x) => !ours.includes(x))].slice(0, 5) : old;
      return next.length === old.length && next.every((x) => old.includes(x)) ? null : next;
    };
    const move = async (fresh) => { const tags = state ? wanted(await tagsOf(room, fresh)) : null; if (tags || (away && !fresh)) await call("PATCH", at, { ...(away && { archived: false }), ...(tags && { applied_tags: tags }) }); };
    try { await move(); } catch (e) {
      if (e.code === "bad" && e.at !== ARCHIVED) { if (away) await call("PATCH", at, { archived: false }); await move(true); } // somebody changed the tags of the forum
      else if (e.code !== "refused" || away) throw e; // may not change tags: the state is in the text too
    }
    return { at, name: t.name, away };
  }
  const putAway = (at) => call("PATCH", at, { archived: true });

  const edit = (ref, msg, { by } = {}) => inRoom(ref.room, false, () => twice(async () => {
    const t = await mark(ref, msg.state);
    const holder = await holderOf(ref);
    await call("PATCH", `/channels/${holder}/messages/${id(ref.message)}`, body(msg, { by, title: holder !== ref.thread }));
    // The name has a limit of its own that can last ten minutes. It is worth less than the rest.
    const name = oneLine(msg.title, 100);
    if (name && ref.message === ref.thread && name !== t.name) await call("PATCH", t.at, { name }).catch(() => {});
    if (msg.state ? over(msg.state) : t.away) await putAway(t.at);
    return ref;
  }));
  /** Only the state, on a post of whichever bot. A normal channel has no tags: there the state is in the text of the post. */
  const tag = (ref, state) => inRoom(ref.room, false, () => twice(async () => { if ((await roomOf(ref.room)).text) return; const t = await mark(ref, state); if (over(state)) await putAway(t.at); }));

  /** Our own message with this nonce, when it is among the last 500 of the thread. */
  async function sent(thread, nonce) {
    const me = (await myself()).id, sign = marks(nonce);
    for (let page = 0, before = ""; page < 5; page++) {
      const got = await call("GET", `/channels/${id(thread)}/messages?limit=100${before && `&before=${before}`}`), m = got.find((x) => x.author?.id === me && x.content?.includes(sign));
      if (m || got.length < 100) return m ?? null;
      before = got.at(-1).id;
    }
    return null;
  }
  // The same nonce gives the same message for a few minutes. For after that, such as a restart, the thread is looked through first.
  const send = async (thread, data, known) => (known && await sent(thread, data.nonce)) || call("POST", `/channels/${id(thread)}/messages`, { ...data, enforce_nonce: true }, { again: true });
  /**
   * A message in the thread. Discord takes a post that was put away out again for it, so it is put back. `nonce`: what was said with the same one isn't said again, however long ago.
   * One with buttons is silent, and that is also how cards() knows it: what is in the message of another bot is hidden from us, its flags aren't.
   */
  const say = (ref, msg, { by, nonce } = {}) => inRoom(ref.room, false, async () => {
    if (nonce !== undefined && !/^[A-Za-z0-9]{1,25}$/.test(nonce)) throw oops("bad", "A nonce is 1 to 25 letters and digits.");
    const at = `/channels/${id(ref.thread)}`, away = over(msg.state) || !!(await call("GET", at)).thread_metadata?.archived;
    const m = await send(ref.thread, { ...body(msg, { by, title: true, nonce }), flags: NO_PREVIEWS | (msg.buttons?.length ? SILENT : 0), nonce: nonce ?? crypto.randomBytes(12).toString("hex") }, !!nonce);
    if (away) await putAway(at);
    return { chat: "discord", server: ref.server, room: ref.room, thread: ref.thread, message: m.id };
  });
  /** Takes one of our own messages away. Fine when it is gone already. */
  const remove = (ref) => inRoom(ref.room, false, async () => { await call("DELETE", `/channels/${await holderOf(ref)}/messages/${id(ref.message)}`).catch(gone); });

  const active = async (server, room) => (await call("GET", `/guilds/${id(server)}/threads/active`)).threads.filter((t) => t.parent_id === room);
  /**
   * The post whose title ends in "(taskId)", also when it was put away, or null. The oldest one when there are several, so that everybody means the same. A person's post is none.
   * In a normal channel MnM may have ended between the message and its thread: then the thread is started now.
   */
  const find = (server, room, task) => inRoom(room, true, async () => {
    const all = await active(server, id(room)), { text } = await roomOf(room);
    for (let before = "", page = 0; page < 5; page++) {
      const old = await call("GET", `/channels/${room}/threads/archived/public?limit=100${before && `&before=${encodeURIComponent(before)}`}`);
      all.push(...old.threads);
      before = old.threads.at(-1)?.thread_metadata?.archive_timestamp;
      if (!old.has_more || !before) break;
    }
    for (const t of all.filter((x) => x.name.trimEnd().endsWith(`(${task})`)).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1))) {
      const m = await call("GET", `/channels/${text ? room : t.id}/messages/${t.id}`).catch(gone);
      if (m?.author?.bot) return { chat: "discord", server, room, thread: t.id, message: m.id };
    }
    for (let page = 0, before = ""; text && page < 5; page++) {
      const me = (await myself()).id, got = await call("GET", `/channels/${room}/messages?limit=100${before && `&before=${before}`}`);
      for (const m of got) {
        const title = m.content?.match(/^\*\*(.+)\*\*(\n|$)/)?.[1];
        const ref = m.author?.id === me && !m.thread && title?.endsWith(`(${task})`) && await start(room, m.id, title);
        if (ref) return ref;
      }
      if (got.length < 100) break;
      before = got.at(-1).id;
    }
    return null;
  });
  /** How many other bots have a message with buttons under the post. */
  const cards = (ref) => inRoom(ref.room, false, async () => {
    const me = (await myself()).id, list = await call("GET", `/channels/${id(ref.thread)}/messages?limit=100`);
    return new Set(list.filter((m) => m.id !== ref.thread && m.author?.bot && m.author.id !== me && (m.flags ?? 0) & SILENT).map((m) => m.author.id)).size;
  });

  /** Where a channel or thread is. Remembered: a thread doesn't move. */
  async function placeOf(channel) {
    if (!places.has(channel)) {
      if (places.size > 500) places.delete(places.keys().next().value);
      const c = await call("GET", `/channels/${id(channel)}`), thread = THREADS.includes(c.type);
      places.set(channel, { room: thread ? c.parent_id : c.id, thread: thread ? c.id : null, title: thread ? oneLine(c.name, 100) : "" });
    }
    return places.get(channel);
  }
  /** The role that belongs to the bot. Asked for again after ten minutes: a bot that is invited again gets a new one. */
  async function roleOf(server, bot) {
    if (!(roles.get(server)?.until > Date.now())) roles.set(server, { until: Date.now() + 600000, id: (await call("GET", `/guilds/${id(server)}/roles`)).find((r) => r.tags?.bot_id === bot)?.id ?? null });
    return roles.get(server).id;
  }
  async function mention(m, server) {
    const bot = (await myself()).id, role = m?.mention_roles?.length ? await roleOf(server, bot) : null;
    return m?.mentions?.some((u) => u.id === bot) || (role && m.mention_roles.includes(role)) ? toMention(m, bot, server, await placeOf(m.channel_id), role) : null;
  }
  /**
   * What mentioned the bot in the room's posts while it was away, oldest first, a day back at most. `after`: a message's id, or a time (ISO or ms).
   * `threads`: these posts (ids) and no others; without it, every post that isn't put away.
   */
  const missed = (server, { room, threads, after } = {}) => inRoom(room, false, async () => {
    const day = idAt(Date.now() - DAY), from = after == null || after === "" ? day : /^\d{15,20}$/.test(after) ? BigInt(after) : idAt(Date.parse(after) || Number(after) || 0), since = from > day ? from : day, out = [];
    const list = threads ?? (await active(server, id(room))).filter((t) => t.last_message_id == null || BigInt(t.last_message_id) > since).map((t) => t.id);
    for (const t of list) {
      for (let at = since, page = 0; page < 10; page++) {
        const got = await call("GET", `/channels/${id(t)}/messages?limit=100&after=${at}`).catch(gone) ?? [];
        for (const m of got) { const e = await mention(m, server); if (e) out.push(e); }
        if (got.length < 100) break;
        at = got.reduce((a, m) => (BigInt(m.id) > a ? BigInt(m.id) : a), at);
      }
    }
    return out.sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
  });

  const hidden = (event) => { const r = event?.raw; if (!/^\d{1,20}$/.test(r?.id) || !/^\d{1,20}$/.test(r?.app) || !/^[\w.=-]+$/.test(r?.token)) throw oops("gone", "That click can't be answered any more."); return r; };
  const answer = async (event, msg, kind) => { const nonce = `${kind}${event.id}`; await send(event.raw?.channel ?? event.thread, { ...body(msg, { title: true, nonce }), flags: NO_PREVIEWS, message_reference: { message_id: id(event.message), fail_if_not_exists: false }, nonce }, true); };
  return {
    makeRoom, layout, know, idsOf, roomThere, post, edit, say, remove, tag, find, cards, missed, mention,
    /** The first answer to an event. A click has to have it within 3 seconds. A mention gets a normal reply in its thread, so "working on it" is nothing there. */
    async respond(event, reply) {
      if (event.kind === "mention") { if (reply?.form) throw oops("bad", "A form only opens from a button or a command."); return reply?.text ? answer(event, reply, "r") : undefined; }
      const r = hidden(event);
      await call("POST", `/interactions/${r.id}/${r.token}/callback`, replyBody(event, reply), { quick: true, wait: 2500, secret: r.token });
    },
    /** After { wait: true } this takes the place of "working on it", after anything else it is a new private message: never does it change the post that was clicked. */
    async finish(event, msg) {
      if (event.kind === "mention") return answer(event, msg, "f");
      const r = hidden(event);
      await call("POST", `/webhooks/${r.app}/${r.token}`, { ...body(msg, { title: true }), flags: PRIVATE | NO_PREVIEWS }, { quick: true, wait: 10000, secret: r.token });
    },
    /** Puts /mnm and the shortcut there, or up to date. Other commands of the same bot stay. */
    async register(appId) {
      const at = `/applications/${id(appId)}/commands`, there = await call("GET", at);
      for (const c of commands) if (!there.some((x) => x.type === c.type && x.name === c.name && covers(x, c))) await call("POST", at, c, { again: true });
    },
    /** Who the token belongs to. `endpoint`: its clicks go to a web address set on its page, and so never to us. */
    async whoami() {
      const [a, servers, me] = [await call("GET", "/applications/@me"), await call("GET", "/users/@me/guilds"), await myself()];
      const boss = a.team ? a.team.members?.find((m) => m.user?.id === a.team.owner_user_id)?.user ?? { id: a.team.owner_user_id } : a.owner; // the owner of a team's app is a made-up user
      return { bot: { id: me.id, name: me.username }, app: a.id, owner: boss ? { id: boss.id, name: boss.global_name || boss.username || "the owner" } : null, servers: servers.map((s) => ({ id: s.id, name: s.name })), endpoint: !!a.interactions_endpoint_url };
    },
    /** Somebody in a server, or null when they aren't in it. */
    async member(server, user) {
      try { const m = await call("GET", `/guilds/${id(server)}/members/${id(user)}`); return { id: m.user.id, name: oneLine(m.nick || m.user.global_name || m.user.username, 80), bot: m.user.bot === true }; } catch (e) { if (e.code === "gone") return null; throw e; }
    },
    /** Where the gateway is, and how many new sessions are left today. */
    gateway: () => call("GET", "/gateway/bot"),
  };
}
