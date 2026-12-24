// A stand-in for Discord, REST and gateway, that is as strict as the real one: lengths, tags, permissions, who may answer a click and when, rate limits, heartbeats, sessions.
import crypto from "node:crypto";
import http from "node:http";
import { wsServer } from "./fake-ws.mjs";

const BIT = { channels: 1n << 4n, view: 1n << 10n, send: 1n << 11n, threads: 1n << 34n, talk: 1n << 38n, history: 1n << 16n, start: 1n << 35n };
export const ALL = Object.values(BIT).reduce((a, b) => a | b);
let count = 0n;
/** Real ids: the time is in them, and later ones are bigger. */
const newId = (at = Date.now()) => String((BigInt(at - 1420070400000) << 22n) + (count++ & 0x3fffffn));

class No extends Error { constructor(status, code, message, more) { super(message); Object.assign(this, { status, body: { message, code, ...more } }); } }
const bad = (where, message) => { throw new No(400, 50035, "Invalid Form Body", { errors: where.split(".").reduceRight((e, k) => ({ [k]: e }), { _errors: [{ code: "BASE_TYPE_BAD", message }] }) }); };
const length = (where, v, min, max) => { if (typeof v !== "string" || v.length < min || v.length > max) bad(where, `Must be between ${min} and ${max} in length.`); };

function checkMessage(m, flags) {
  const rows = m.components ?? [], codes = new Set();
  if (m.content != null) length("content", m.content, 0, 2000);
  if (!m.content && !rows.length) throw new No(400, 50006, "Cannot send an empty message");
  if ((m.flags ?? 0) & ~flags) bad("flags", "That flag can't be set here.");
  if (rows.length > 5) bad("components", "Must be 5 or fewer in length.");
  rows.forEach((row, i) => {
    if (row.type !== 1 || !(row.components?.length >= 1 && row.components.length <= 5)) bad(`components.${i}.components`, "Must be between 1 and 5 in length.");
    row.components.forEach((b, j) => {
      const at = `components.${i}.components.${j}`;
      if (b.type !== 2 || ![1, 2, 3, 4].includes(b.style)) bad(at, "Not a button with a code.");
      length(`${at}.custom_id`, b.custom_id, 1, 100); length(`${at}.label`, b.label, 1, 80);
      if (codes.has(b.custom_id)) bad(`${at}.custom_id`, "Component custom id cannot be duplicated");
      codes.add(b.custom_id);
    });
  });
}
function checkForm(f) {
  length("custom_id", f.custom_id, 1, 100); length("title", f.title, 1, 45);
  if (!(f.components?.length >= 1 && f.components.length <= 5)) bad("components", "Must be between 1 and 5 in length.");
  f.components.forEach((l, i) => {
    const c = l.component, at = `components.${i}`;
    if (l.type !== 18 || c?.type !== 4 || ![1, 2].includes(c.style)) bad(at, "Text inputs go in a label.");
    length(`${at}.label`, l.label, 1, 45); length(`${at}.component.custom_id`, c.custom_id, 1, 100);
    if (c.max_length !== undefined && !(c.max_length >= 1 && c.max_length <= 4000)) bad(`${at}.component.max_length`, "1 to 4000.");
    if (c.value !== undefined) length(`${at}.component.value`, c.value, 0, c.max_length ?? 4000);
  });
}

/**
 * heartbeat: ms between beats. late: ms in which a click has to be answered. Gives:
 * base, close(), app({ name, owner, team }), server({ name, community }): without community it has no forums, and says so with a code or, says: "type", about a field, join(app, server, perms), channel(server, fields), posts(room) and what happened: log, identifies, resumes.
 * Several apps can be in one server: each has its own bot, which only edits its own messages. A bot is off when its connection was closed, and hears nothing then.
 * write(thread, text, { user, at }): a message; d.at(app) in the text mentions that bot, and only then can it read it.
 * press(message, label, user), command(app, server, options), shortcut(app, message), submit(answer, values): one click; gives { type, data, later: [private messages], next() } or null when nobody answered in time or the bot is off.
 * limit(pattern, { times, window }): a real limit, with headers. refuse(pattern, { retry_after, global, count }): 429s out of the blue. fail(pattern, status, count): a server error; 0 cuts the line.
 */
export async function fakeDiscord({ heartbeat = 10000, late = 3000 } = {}) {
  const apps = new Map(), servers = new Map(), channels = new Map(), clicks = new Map(), sessions = new Map();
  const d = { log: [], identifies: [], resumes: [], beats: 0, deaf: false, resumable: true, nonces: 180000, roleWords: false, sessionsLeft: 1000, limits: [], refusals: [], failures: [], hits429: 0 };
  const byToken = (t) => [...apps.values()].find((a) => a.token === t);

  // ---- REST
  const perms = (app, server) => servers.get(server)?.bots.get(app.id) ?? 0n;
  const need = (app, server, ...what) => { if (!servers.get(server)?.bots.has(app.id)) throw new No(403, 50001, "Missing Access"); for (const w of ["view", ...what]) if (!(perms(app, server) & BIT[w])) throw new No(403, w === "view" ? 50001 : 50013, w === "view" ? "Missing Access" : "Missing Permissions"); };
  const channel = (id) => channels.get(id) ?? (() => { throw new No(404, 10003, "Unknown Channel"); })();
  const seen = (c) => { const { messages, ...rest } = c; return structuredClone(rest); };
  const checkTags = (tags) => { if (tags.length > 20) bad("available_tags", "Must be 20 or fewer in length."); const names = tags.map((t) => t.name.toLowerCase()); if (new Set(names).size !== names.length) throw new No(400, 40061, "Tag names must be unique"); tags.forEach((t, i) => length(`available_tags.${i}.name`, t.name, 1, 20)); return tags.map((t) => ({ moderated: false, emoji_id: null, emoji_name: null, ...t, id: t.id ?? newId() })); };
  const checkApplied = (forum, tags) => { if (tags.length > 5) bad("applied_tags", "Must be 5 or fewer in length."); for (const t of tags) if (!forum.available_tags?.some((x) => x.id === t)) bad("applied_tags", "Unknown tag."); return tags; };
  const newMessage = (author, c, m, { at = Date.now(), id = newId(at), ...more } = {}) => {
    const content = m.content ?? "", users = [...content.matchAll(/<@!?(\d+)>/g)].map((x) => x[1]);
    const mentions = [...new Set(users)].map((u) => [...apps.values()].find((a) => a.bot.id === u)?.bot ?? { id: u, username: "somebody" });
    const made = { id, type: m.message_reference ? 19 : 0, edited_timestamp: null, channel_id: c.id, author, content, mentions, mention_roles: [...new Set([...content.matchAll(/<@&(\d+)>/g)].map((x) => x[1]))], timestamp: new Date(at).toISOString(), components: m.components ?? [], flags: m.flags ?? 0, nonce: m.nonce, ...(m.message_reference && { message_reference: m.message_reference }), ...more };
    c.messages.push(made); c.last_message_id = id;
    if (c.thread_metadata) c.thread_metadata.archived = false;
    for (const s of sessions.values()) if (s.intents & 512 && perms(s.app, c.guild_id) & BIT.view) tell(s, "MESSAGE_CREATE", { ...shown(s.app, made), guild_id: c.guild_id, channel_type: c.type, member: { nick: null, roles: [] } });
    return made;
  };
  /** What is in a message is hidden from a bot without the Message Content intent, unless it wrote it or is mentioned in it. */
  const shown = (app, x) => { const m = x.flags & 32 && channels.has(x.id) ? { ...x, thread: seen(channels.get(x.id)) } : x; return hide(app, m); };
  const hide = (app, m) => (m.author.id === app.bot.id || m.mentions.some((u) => u.id === app.bot.id) || (d.roleWords && m.mention_roles.includes(app.role)) ? { ...structuredClone(m), nonce: undefined } : { ...structuredClone(m), nonce: undefined, content: "", components: [] }); // whether an old message still tells its nonce isn't written anywhere, so it doesn't
  const tell = (s, t, data) => { if (s.socket) s.socket.dispatch(t, data); else s.missed.push([t, data]); };
  const click = (id, token) => { const k = clicks.get(id); if (!k || k.token !== token || (!k.answer && k.dead)) throw new No(404, 10062, "Unknown interaction"); return k; };

  const routes = {
    "GET /gateway": () => ({ url: d.gateway }),
    "GET /gateway/bot": () => ({ url: d.gateway, shards: 1, session_start_limit: { total: 1000, remaining: d.sessionsLeft, reset_after: 14400000, max_concurrency: 1 } }),
    "GET /applications/@me": (app) => ({ id: app.id, name: app.name, bot: app.bot, owner: app.team ? { id: app.team.id, username: `team${app.team.id}` } : app.owner, team: app.team ?? null, interactions_endpoint_url: app.endpoint ?? null }),
    "GET /users/@me": (app) => app.bot,
    "GET /users/@me/guilds": (app) => [...servers.values()].filter((s) => s.bots.has(app.id)).map((s) => ({ id: s.id, name: s.name, features: s.community ? ["COMMUNITY"] : [] })),
    "GET /guilds/:/channels": (app, _, s) => { if (!servers.get(s)?.bots.has(app.id)) throw new No(403, 50001, "Missing Access"); return perms(app, s) & BIT.view ? [...channels.values()].filter((c) => c.guild_id === s && c.type !== 11).map(seen) : []; },
    "GET /guilds/:/members/:": (app, _, s, u) => { need(app, s); const user = servers.get(s).people.get(u); if (!user) throw new No(404, 10007, "Unknown Member"); return { user, nick: null }; },
    "POST /guilds/:/channels": (app, b, s) => {
      need(app, s, "channels"); length("name", b.name, 1, 100); length("topic", b.topic ?? "", 0, 1024);
      if (b.type === 15 && !servers.get(s).community) { if (servers.get(s).says === "type") bad("type", "Value must be one of {0, 2, 4}."); throw new No(400, 50024, "Cannot execute action on this channel type"); }
      if (b.parent_id && !(channels.get(b.parent_id)?.type === 4 && channels.get(b.parent_id).guild_id === s)) bad("parent_id", "Category does not exist");
      return seen(d.channel(s, { ...b, ...(b.type === 15 && { available_tags: checkTags(b.available_tags ?? []) }) }));
    },
    "GET /guilds/:/roles": (app, _, s) => { need(app, s); return [{ id: s, name: "@everyone", managed: false }, ...[...apps.values()].filter((a) => servers.get(s).bots.has(a.id)).map((a) => ({ id: a.role, name: a.name, managed: true, tags: { bot_id: a.bot.id } }))]; },
    "GET /channels/:": (app, _, c) => { need(app, channel(c).guild_id); return seen(channel(c)); },
    "GET /channels/:/permissions/member/:": (app, _, c, u) => { need(app, channel(c).guild_id); if (u !== app.bot.id) throw new No(404, 10007, "Unknown Member"); return { permissions: String(perms(app, channel(c).guild_id)) }; },
    "PATCH /channels/:": (app, b, id) => {
      const c = channel(id);
      if (c.type !== 11) {
        need(app, c.guild_id, "channels");
        if (b.topic !== undefined) length("topic", b.topic, 0, 4096);
        Object.assign(c, b, b.available_tags && { available_tags: checkTags(b.available_tags) });
        return seen(c);
      }
      need(app, c.guild_id, "talk");
      if (b.applied_tags || b.locked !== undefined || c.thread_metadata.locked) need(app, c.guild_id, "threads");
      if (b.name !== undefined || b.archived) { if (c.owner_id !== app.bot.id) need(app, c.guild_id, "threads"); }
      if (b.name !== undefined) length("name", b.name, 1, 100);
      if (c.thread_metadata.archived && b.archived !== false) throw new No(400, 50083, "Thread is archived");
      if (b.applied_tags) c.applied_tags = checkApplied(channel(c.parent_id), b.applied_tags);
      if (b.name !== undefined) c.name = b.name;
      if (b.archived !== undefined) { c.thread_metadata.archived = b.archived; c.thread_metadata.archive_timestamp = new Date().toISOString(); }
      return seen(c);
    },
    "POST /channels/:/threads": (app, b, id) => {
      const f = channel(id);
      need(app, f.guild_id, "send");
      if (f.type !== 15) throw new No(400, 50024, "Cannot execute action on this channel type");
      length("name", b.name, 1, 100); checkMessage(b.message ?? {}, 4 | 4096);
      if (b.auto_archive_duration !== undefined && ![60, 1440, 4320, 10080].includes(b.auto_archive_duration)) bad("auto_archive_duration", "Value must be one of {60, 1440, 4320, 10080}.");
      const applied_tags = checkApplied(f, b.applied_tags ?? []);
      if ((f.flags ?? 0) & 16 && !applied_tags.length) throw new No(400, 40067, "A tag is required to create a forum post in this channel");
      const t = d.channel(f.guild_id, { type: 11, name: b.name, parent_id: id, owner_id: app.bot.id, applied_tags, thread_metadata: { archived: false, locked: false, auto_archive_duration: b.auto_archive_duration } });
      const m = newMessage(app.bot, t, b.message, { id: t.id }); // the first message of a post has the id of the post
      return { ...seen(t), message: m };
    },
    "POST /channels/:/messages/:/threads": (app, b, id, mid) => {
      const c = channel(id), m = c.messages.find((x) => x.id === mid);
      if (c.type !== 0) throw new No(400, 50024, "Cannot execute action on this channel type");
      need(app, c.guild_id, "start"); length("name", b.name, 1, 100);
      if (!m) throw new No(404, 10008, "Unknown Message");
      if (m.flags & 32) throw new No(400, 160004, "A thread has already been created for this message");
      const t = d.channel(c.guild_id, { id: mid, type: 11, name: b.name, parent_id: id, owner_id: app.bot.id, thread_metadata: { archived: false, locked: false, auto_archive_duration: b.auto_archive_duration } });
      m.flags |= 32;
      newMessage(m.author, t, { content: "" }, { type: 21, message_reference: { channel_id: id, message_id: mid } }); // the first message itself stays in the channel
      return seen(t);
    },
    "POST /channels/:/messages": (app, b, id) => {
      const c = channel(id);
      if (c.type === 15) throw new No(400, 40058, "Cannot send a message in a forum channel");
      need(app, c.guild_id, c.type === 11 ? "talk" : "send"); checkMessage(b, 4 | 4096);
      if (b.nonce !== undefined) length("nonce", b.nonce, 1, 25);
      const twice = b.enforce_nonce && c.messages.find((m) => m.nonce === b.nonce && m.author.id === app.bot.id && Date.now() - Date.parse(m.timestamp) < d.nonces); // checked "in the past few minutes" only
      if (c.thread_metadata?.locked) need(app, c.guild_id, "threads");
      if (b.message_reference) { need(app, c.guild_id, "history"); if (b.message_reference.fail_if_not_exists !== false && !c.messages.some((m) => m.id === b.message_reference.message_id)) bad("message_reference", "Unknown message"); }
      return twice || newMessage(app.bot, c, b);
    },
    "PATCH /channels/:/messages/:": (app, b, id, mid) => {
      const c = channel(id), m = c.messages.find((x) => x.id === mid);
      need(app, c.guild_id);
      if (!m) throw new No(404, 10008, "Unknown Message");
      if (m.author.id !== app.bot.id) throw new No(403, 50005, "Cannot edit a message authored by another user");
      if (c.thread_metadata?.archived) throw new No(400, 50083, "Thread is archived");
      const next = { ...m, ...b }; checkMessage({ ...next, flags: b.flags ?? 0 }, 4);
      return Object.assign(m, { content: next.content, components: next.components, edited_timestamp: new Date().toISOString() });
    },
    "GET /channels/:/messages": (app, _, id, q) => {
      const c = channel(id), limit = Number(q.get("limit") ?? 50), after = q.get("after"), before = q.get("before"), sorted = c.messages.filter((m) => !before || BigInt(m.id) < BigInt(before)).sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
      need(app, c.guild_id);
      if (!(limit >= 1 && limit <= 100)) bad("limit", "1 to 100");
      if (!(perms(app, c.guild_id) & BIT.history)) return [];
      return (after ? sorted.filter((m) => BigInt(m.id) > BigInt(after)).slice(0, limit) : sorted.slice(-limit)).reverse().map((m) => shown(app, m));
    },
    "GET /channels/:/messages/:": (app, _, id, mid) => { const c = channel(id), m = c.messages.find((x) => x.id === mid); need(app, c.guild_id, "history"); if (!m) throw new No(404, 10008, "Unknown Message"); return shown(app, m); },
    "DELETE /channels/:/messages/:": (app, _, id, mid) => {
      const c = channel(id), m = c.messages.find((x) => x.id === mid);
      need(app, c.guild_id);
      if (!m) throw new No(404, 10008, "Unknown Message");
      if (m.author.id !== app.bot.id) throw new No(403, 50013, "Missing Permissions");
      c.messages.splice(c.messages.indexOf(m), 1);
      return null;
    },
    "GET /guilds/:/threads/active": (app, _, s) => { need(app, s); return { threads: [...channels.values()].filter((c) => c.guild_id === s && c.type === 11 && !c.thread_metadata.archived).map(seen).reverse(), members: [] }; },
    "GET /channels/:/threads/archived/public": (app, _, id, q) => {
      need(app, channel(id).guild_id, "history");
      const n = Number(q.get("limit") ?? 50), before = q.get("before"), all = d.posts(id).filter((c) => c.thread_metadata.archived && (!before || c.thread_metadata.archive_timestamp < before)).sort((a, b) => (a.thread_metadata.archive_timestamp < b.thread_metadata.archive_timestamp ? 1 : -1));
      return { threads: all.slice(0, n).map(seen), members: [], has_more: all.length > n };
    },
    "GET /applications/:/commands": (app, _, id) => { if (id !== app.id) throw new No(403, 20012, "You are not authorized to perform this action on this application"); return app.commands; },
    "POST /applications/:/commands": (app, b, id) => {
      if (id !== app.id) throw new No(403, 20012, "You are not authorized to perform this action on this application");
      length("name", b.name, 1, 32);
      if (b.type === 1) { length("description", b.description, 1, 100); for (const o of b.options ?? []) { length("options.name", o.name, 1, 32); length("options.description", o.description, 1, 100); if ((o.choices?.length ?? 0) > 25) bad("options.choices", "Must be 25 or fewer in length."); } } else if (b.description) bad("description", "Context menu commands cannot have description");
      app.commands = [...app.commands.filter((c) => c.type !== b.type || c.name !== b.name), { id: newId(), application_id: app.id, default_member_permissions: null, nsfw: false, description: "", ...b }];
      return app.commands.at(-1);
    },
    "POST /interactions/:/:/callback": (_, b, id, token) => {
      const k = click(id, token);
      if (k.answer) throw new No(400, 40060, "Interaction has already been acknowledged.");
      answered(k, b);
      return null;
    },
    "POST /webhooks/:/:": (_, b, app, token) => {
      const k = [...clicks.values()].find((x) => x.token === token && x.app.id === app);
      if (!k) throw new No(404, 10015, "Unknown Webhook");
      if (!k.answer) throw new No(404, 10015, "Unknown Webhook");
      checkMessage(b, 64 | 4 | 4096);
      k.answer.later.push(b); k.told?.(b);
      return { id: newId(), content: b.content };
    },
  };
  const OPEN = /^(POST \/interactions|POST \/webhooks|GET \/gateway$)/;
  function answered(k, b) {
    if (![4, 5, 6, 7, 9].includes(b?.type)) bad("type", "Not an answer to this.");
    if (b.type === 4) checkMessage(b.data ?? {}, 64 | 4 | 4096);
    if (b.type === 5 && (b.data?.flags ?? 0) & ~64) bad("data.flags", "Only EPHEMERAL.");
    if ((b.type === 6 || b.type === 7) && !k.payload.message) bad("type", "There is no message to change.");
    if (b.type === 9) { if (k.payload.type === 5) bad("type", "A form can't open a form."); checkForm(b.data); }
    k.answer = { ...b, app: k.app, payload: k.payload, later: [], /** The next private message after the first answer. */ next: () => new Promise((ok) => { k.told = ok; }) };
    k.done(k.answer);
  }

  const http1 = http.createServer(async (req, res) => {
    let text = "";
    for await (const b of req) text += b;
    const path = decodeURIComponent(req.url.split("?")[0]).replace(/^\/api\/v10/, ""), call = `${req.method} ${path}`;
    const send = (status, body, headers = {}) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(body == null ? "" : JSON.stringify(body)); };
    const entry = { method: req.method, path, body: text ? JSON.parse(text) : null, at: Date.now(), headers: req.headers, status: 0 };
    d.log.push(entry); res.on("finish", () => { entry.status = res.statusCode; });
    try {
      if (!req.headers["user-agent"]?.startsWith("DiscordBot (")) throw new No(403, 40333, "internal network error");
      const f = d.failures.find((x) => x.pattern.test(call) && x.count-- > 0);
      if (f) return f.status ? send(f.status, null) : req.socket.destroy();
      const no = d.refusals.find((x) => x.pattern.test(call) && x.count-- > 0);
      if (no) { d.hits429++; return send(429, { message: "You are being rate limited.", retry_after: no.retry_after, global: !!no.global }, { "retry-after": Math.ceil(no.retry_after), ...(no.global && { "x-ratelimit-global": "true" }) }); }
      let headers = {};
      const l = d.limits.find((x) => x.pattern.test(call));
      if (l) {
        if (Date.now() >= l.until) { l.left = l.times; l.until = Date.now() + l.window; }
        const after = Math.max(0.001, (l.until - Date.now()) / 1000);
        headers = { "x-ratelimit-limit": l.times, "x-ratelimit-remaining": Math.max(0, l.left - 1), "x-ratelimit-reset-after": after, "x-ratelimit-bucket": l.bucket };
        if (l.left-- <= 0) { d.hits429++; return send(429, { message: "You are being rate limited.", retry_after: after, global: false }, headers); }
      }
      const app = byToken(req.headers.authorization?.replace(/^Bot /, ""));
      if (!app && !OPEN.test(call)) throw new No(401, 0, "401: Unauthorized");
      if (text && !req.headers["content-type"]?.startsWith("application/json")) bad("content", "Content-Type");
      for (const [route, run] of Object.entries(routes)) {
        const [method, shape] = route.split(" "), m = method === req.method && path.match(new RegExp(`^${shape.replace(/:/g, "([^/]+)")}$`));
        if (m) { const out = run(app, entry.body, ...m.slice(1), new URL(req.url, "http://x").searchParams); return send(out === null ? 204 : 200, out, headers); }
      }
      throw new No(404, 0, "404: Not Found");
    } catch (e) { if (e instanceof No) send(e.status, e.body); else send(500, { message: String(e.stack) }); }
  });

  // ---- gateway
  const ws = wsServer(http1, (s, req) => {
    const q = new URL(req.url, "http://x").searchParams;
    if (q.get("v") !== "10" || q.get("encoding") !== "json") return s.close(4012, "Invalid API version");
    let session = null;
    const say = (op, data, t) => s.send(JSON.stringify({ op, d: data ?? null, s: t ? ++session.seq : null, t: t ?? null }), { pieces: t === "READY" ? 3 : 1 });
    s.dispatch = (t, data) => say(0, data, t);
    s.send({ op: 10, d: { heartbeat_interval: d.heartbeat ?? heartbeat }, s: null, t: null });
    // Closed with 1000 or 1001 the session is over; any other way it waits to be taken up again.
    s.on("close", (code) => { if (session?.socket === s) { session.socket = null; if (code === 1000 || code === 1001) sessions.delete(session.id); } });
    s.on("message", (text) => {
      const { op, d: x } = JSON.parse(text);
      if (op === 1) { d.beats++; if (!d.deaf) say(11); return; }
      if (op === 2) {
        d.identifies.push(x);
        if (session) return s.close(4005, "Already authenticated");
        const app = byToken(x.token);
        if (!app) return s.close(4004, "Authentication failed.");
        if (x.intents !== 0 && x.intents & ((1 << 1) | (1 << 8) | (1 << 15))) return s.close(4014, "Disallowed intent(s).");
        session = { id: crypto.randomUUID(), app, seq: 0, socket: s, missed: [], intents: x.intents };
        sessions.set(session.id, session);
        return say(0, { v: 10, user: app.bot, guilds: [...servers.values()].filter((g) => g.bots.has(app.id)).map((g) => ({ id: g.id, unavailable: true })), session_id: session.id, resume_gateway_url: `${d.gateway}/resume`, application: { id: app.id, flags: 0 } }, "READY");
      }
      if (op === 6) {
        d.resumes.push({ ...x, path: req.url });
        const old = sessions.get(x.session_id);
        if (!old || !d.resumable || byToken(x.token) !== old.app) { sessions.delete(x.session_id); return say(9, false); }
        if (x.seq > old.seq) return s.close(4007, "Invalid seq");
        session = old; session.socket = s;
        for (const [t, data] of session.missed.splice(0)) say(0, data, t);
        return say(0, null, "RESUMED");
      }
      if (!session) s.close(4003, "Not authenticated.");
    });
  });
  await new Promise((ok) => http1.listen(0, "127.0.0.1", ok));
  const port = http1.address().port;

  // ---- people clicking
  async function send(app, fields, server) {
    const user = fields.user ?? { id: "900", username: "ann", global_name: "Ann" }, { user: _, ...rest } = fields;
    const payload = { id: newId(), application_id: app.id, token: `aW50${crypto.randomBytes(24).toString("base64url")}`, version: 1, guild_id: server, member: { user, nick: null, roles: [], permissions: "0" }, app_permissions: String(perms(app, server)), locale: "en-US", ...rest };
    servers.get(server)?.people.set(user.id, user);
    let done;
    const out = new Promise((ok) => { done = ok; }), k = { app, payload, token: payload.token, done, dead: false };
    clicks.set(payload.id, k);
    const timer = setTimeout(() => { k.dead = true; done(k.answer ?? null); }, late);
    const mine = [...sessions.values()].filter((x) => x.app === app);
    if (!mine.length) { k.dead = true; done(null); } // its computer is off: Discord would say so after 3 seconds
    for (const x of mine) tell(x, "INTERACTION_CREATE", payload);
    return out.finally(() => clearTimeout(timer));
  }
  const place = (c) => ({ channel_id: c.id, channel: { id: c.id, name: c.name, type: c.type, parent_id: c.parent_id ?? null, guild_id: c.guild_id } });

  Object.defineProperty(d, "sockets", { get: () => [...ws.sockets] });
  return Object.assign(d, {
    base: `http://127.0.0.1:${port}/api/v10`, gateway: `ws://127.0.0.1:${port}`, sessions, channels, servers,
    app({ name = "MnM", owner = { id: "900", username: "ann", global_name: "Ann" }, team } = {}) {
      const id = newId(), a = { id, name, owner, team, token: `${Buffer.from(id).toString("base64url")}.${crypto.randomBytes(4).toString("hex")}.${crypto.randomBytes(20).toString("base64url")}`, bot: { id: newId(), username: name, bot: true }, role: newId(), commands: [] };
      apps.set(id, a); return a;
    },
    server({ name = "Club", community = true, says } = {}) { const id = newId(); servers.set(id, { id, name, community, says, bots: new Map(), people: new Map() }); return id; },
    join(app, server, p = ALL) { servers.get(server).bots.set(app.id, p); },
    channel(server, fields) { const c = { id: newId(), guild_id: server, type: 0, name: "general", topic: null, flags: 0, ...fields, messages: [] }; if (c.type === 15) c.available_tags = checkTags(fields.available_tags ?? []); channels.set(c.id, c); return c; },
    posts: (room) => [...channels.values()].filter((c) => c.parent_id === room),
    /** The names of the tags on a post. */
    tags: (thread) => { const t = channels.get(thread); return t.applied_tags.map((x) => channels.get(t.parent_id).available_tags.find((y) => y.id === x).name); },
    /** Somebody writes something. `user` may be a bot too. `at`: ms, for one from earlier. `webhook_id` as Discord has it. */
    write: (thread, content, { user = { id: "900", username: "ann", global_name: "Ann" }, ...more } = {}) => newMessage(user, channels.get(thread), { content }, more),
    /** Somebody deletes a channel, and with it every thread in it. */
    drop(id) { for (const c of [...channels.values()]) if (c.id === id || c.parent_id === id) channels.delete(c.id); },
    /** What Discord shows for a mention of this app's bot. */
    at: (app) => `<@${app.bot.id}>`,
    /** The same for the role with the bot's name. The bot can't read such a message, unless d.roleWords is on: Discord's papers don't say which it is. */
    atRole: (app) => `<@&${app.role}>`,
    messages: (thread) => channels.get(thread).messages,
    /** Whether the app's bot is connected. */
    online: (app) => [...sessions.values()].some((s) => s.app === app && s.socket),
    /** Only the app that made the button hears of it. */
    press(message, label, user) {
      const c = channels.get(message.channel_id), b = message.components.flatMap((r) => r.components).find((x) => x.label === label), app = [...apps.values()].find((a) => a.bot.id === message.author.id);
      if (!b) throw new Error(`no button ${label}`);
      return send(app, { type: 3, user, data: { component_type: 2, custom_id: b.custom_id, id: 2 }, message: structuredClone({ ...message, ...(message.flags & 32 && channels.has(message.id) && { thread: seen(channels.get(message.id)) }) }), ...place(c) }, c.guild_id);
    },
    command: (app, c, { what, text, name = "mnm", user } = {}) => send(app, { type: 2, user, data: { id: newId(), type: 1, name, options: [["what", what], ["text", text]].filter(([, v]) => v !== undefined).map(([k, value]) => ({ name: k, type: 3, value })) }, ...place(c) }, c.guild_id),
    shortcut: (app, c, message, user) => send(app, { type: 2, user, data: { id: newId(), type: 3, name: "Give to MnM", target_id: message.id, resolved: { messages: { [message.id]: message } } }, ...place(c) }, c.guild_id),
    /** Fills in the form that `answer` opened. */
    submit(answer, values, user) {
      const { payload: p, app, data } = answer, fields = data.components.map((l) => ({ type: 18, id: 1, component: { type: 4, id: 2, custom_id: l.component.custom_id, value: values[l.component.custom_id] ?? l.component.value ?? "" } }));
      return send(app, { type: 5, user: user ?? p.member.user, data: { custom_id: data.custom_id, components: fields }, ...(p.message && { message: p.message }), channel_id: p.channel_id, channel: p.channel }, p.guild_id);
    },
    limit: (pattern, { times = 1, window = 100, bucket = "abc" } = {}) => d.limits.push({ pattern, times, window, bucket, until: 0, left: 0 }),
    refuse: (pattern, { retry_after = 0.02, global = false, count = 1 } = {}) => d.refusals.push({ pattern, retry_after, global, count }),
    fail: (pattern, status = 502, count = 1) => d.failures.push({ pattern, status, count }),
    /** To every open line: op 7 "come back", op 9 "session over", a close code, or a cut. */
    reconnect() { for (const s of ws.sockets) s.send({ op: 7, d: null, s: null, t: null }); },
    invalid(resumable = false) { if (!resumable) sessions.clear(); for (const s of ws.sockets) s.send({ op: 9, d: resumable, s: null, t: null }); },
    hangUp(code) { for (const s of [...ws.sockets]) if (code) s.close(code); else s.drop(); },
    async close() { ws.close(); http1.closeAllConnections(); await new Promise((ok) => http1.close(ok)); },
  });
}
