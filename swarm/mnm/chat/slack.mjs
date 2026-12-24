// Slack: our messages, buttons and forms as Slack takes them, its clicks and mentions as ours, and how a person's own Slack app is made and installed.
// Slack has no forums. A project is a public channel, a task is one message in it whose first line says how it stands, and its thread is the talk.
import { decode, encode } from "./post.mjs";

/** Where a person gets the one key they have to copy: under "Your App Configuration Tokens", Generate Token. */
export const TOKENS_PAGE = "https://api.slack.com/apps";
const HOME = "https://slack.com", HOOKS = "https://hooks.slack.com/", DAY = 86400;
/** All the app may do: write as itself, take its command and shortcut, make the project's channel or come into it, hear when it is mentioned, and look up there what it missed. */
export const SCOPES = ["chat:write", "commands", "app_mentions:read", "channels:manage", "channels:read", "channels:join", "channels:history"];
const WHATS = ["tasks", "task", "take", "stop", "ask", "answer", "approve", "status", "help"];
const LOOKS = { open: "🟢 *Open*", taken: "🔵 *Taken*", handed: "🟡 *Handed in*", merged: "🟣 *Merged*", stopped: "⚪ *Stopped*" };

// ---- what Slack says no with

const KEY = ["invalid_auth", "not_authed", "account_inactive", "token_revoked", "token_expired"];
const REFUSED = [...KEY, "missing_scope", "no_permission", "not_allowed_token_type", "not_in_channel", "access_denied", "accesslimited", "app_access_restricted", "app_cannot_join_channel", "cannot_create_channel", "cant_delete_message", "cant_update_message", "edit_window_closed", "ekm_access_denied", "enterprise_is_restricted", "invalid_manager_app", "org_login_required", "posting_to_channel_denied", "team_access_not_granted", "two_factor_setup_required", "user_is_restricted"];
const GONE = ["channel_not_found", "message_not_found", "thread_not_found", "expired_trigger_id", "exchanged_trigger_id", "trigger_expired", "trigger_exchanged", "invalid_trigger_id", "expired_url", "used_url"];
/** These are about the whole channel, not about one message in it: the error says so with `room`. It can be put right, so nothing of a task is given up for them. */
const ROOM = ["channel_not_found", "is_archived", "is_inactive", "not_in_channel", "posting_to_channel_denied", "restricted_action", "restricted_action_read_only_channel", "restricted_action_thread_only_channel"], AWAY = ["is_archived", "is_inactive"];
const DOWN = ["internal_error", "fatal_error", "service_unavailable", "request_timeout", "team_added_to_org"];
const fail = (code, message, slack) => Object.assign(new Error(message), { code, ...(slack && { slack }) });
/** Only Slack's own word for it, never what was sent: that has keys in it. */
function refusal(method, said) {
  const why = /^[a-z][\w.-]{0,60}$/i.test(said?.error) ? said.error : "no reason", needed = /^[\w.:,-]{1,200}$/.test(said?.needed) ? said.needed : "";
  const code = REFUSED.includes(why) || AWAY.includes(why) || why.startsWith("restricted_action") ? "refused" : GONE.includes(why) ? "gone" : DOWN.includes(why) ? "down" : ["ratelimited", "rate_limited", "message_limit_exceeded"].includes(why) ? "busy" : "bad";
  const text = KEY.includes(why) ? "Slack doesn't take this key any more. Connect Slack again"
    : why === "missing_scope" ? `The Slack app may not do this yet${needed && ` (${needed})`}. Install it again`
    : why === "not_in_channel" ? "MnM isn't in that Slack channel any more. Add the app to it again"
    : AWAY.includes(why) ? "That Slack channel is archived. Unarchive it, and MnM goes on there"
    : why === "channel_not_found" ? "That channel isn't in Slack any more, or MnM can't see it"
    : why.startsWith("restricted_action") && method === "conversations.create" ? "This workspace doesn't let apps make channels. Ask an admin of it"
    : `Slack said no to ${method}`;
  return Object.assign(fail(code, `${text} (${why}).`, why), ROOM.includes(why) && method !== "conversations.create" && { room: true });
}

/** One way to ask Slack anything: call(method, args), and call.hook(address, body) for a private answer. Waits out "too many requests", at most `patience` ms in all. */
function caller({ token, fetch, base = HOME, patience = 30000 }) {
  const go = fetch ?? ((...a) => globalThis.fetch(...a)), until = new Map();
  async function ask(what, url, headers, body) {
    for (let waited = 0; ;) {
      const wait = Math.max(0, (until.get(what) ?? 0) - Date.now());
      if (waited + wait > patience) throw fail("busy", "Slack wants us to wait. Try again in a minute.", "ratelimited");
      if (wait) { waited += wait; await new Promise((r) => setTimeout(r, wait)); }
      let res, text;
      try { res = await go(url, { method: "POST", headers, body, redirect: "manual", signal: AbortSignal.timeout(15000) }); text = await res.text(); } catch { throw fail("down", "Slack can't be reached."); }
      let said = null;
      try { said = JSON.parse(text); } catch { /* "ok" of a response_url, or a page of an outage */ }
      if (res.status !== 429 && said?.error !== "ratelimited") return { res, said, text };
      until.set(what, Date.now() + Math.max(1, Number(res.headers.get("retry-after")) || 1) * 1000);
    }
  }
  // Always as a form: some methods ignore JSON, and none ignores this.
  async function call(method, args = {}) {
    const form = new URLSearchParams(Object.entries(args).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : String(v)]));
    const { res, said } = await ask(method, `${base}/api/${method}`, { "content-type": "application/x-www-form-urlencoded; charset=utf-8", ...(token && { authorization: `Bearer ${token}` }) }, form.toString());
    if (said?.ok === true) return said;
    if (said?.error) throw refusal(method, said);
    throw fail("down", `Slack has trouble right now (${res.status}).`);
  }
  call.hook = async (url, body) => {
    // It came with a click, but what is posted there says things to people: only to Slack.
    if (!String(url).startsWith(HOOKS) && (base === HOME || !String(url).startsWith(`${base}/`))) throw fail("gone", "Slack gave no way to answer this.");
    const { res, said, text } = await ask("hook", url, { "content-type": "application/json; charset=utf-8" }, JSON.stringify(body));
    if (res.ok && (text === "ok" || said?.ok !== false)) return;
    if (res.status >= 500) throw fail("down", `Slack has trouble right now (${res.status}).`);
    throw fail("gone", "It is too late to answer this in Slack.");
  };
  return call;
}

// ---- out

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
/** Text that can only be read: without < and > nothing in it pings anybody or shows another link than it is. Never cut in the middle of an escape. */
export function safe(text, most = 2900) {
  let out = "";
  for (const c of String(text ?? "")) {
    const e = ESC[c] ?? c;
    if (out.length + e.length >= most) return `${out}…`;
    out += e;
  }
  return out;
}
const short = (v, most) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s.length > most ? `${s.slice(0, most - 1)}…` : s; };
const plain = (v, most) => ({ type: "plain_text", text: short(v, most) || "MnM" });

const QUIET = { unfurl_links: false, unfurl_media: false };
function buttons(list = []) {
  const elements = list.slice(0, 5).map((b, i) => ({ type: "button", action_id: `mnm.${i}`, text: plain(b.label, 75), value: encode(b.action, b.task, b.extra), ...(b.style && { style: b.style === "bad" ? "danger" : "primary" }) }));
  return elements.length ? [{ type: "actions", elements }] : [];
}
/** A message of ours as Slack's text (for notifications, and to find it again) and blocks. The app has its owner's name, so whose MnM speaks is above it. */
export function toMessage({ title, text, state, buttons: b } = {}) {
  const name = safe(short(title, 200), 300), head = LOOKS[state] ? [LOOKS[state], name].filter(Boolean).join("  ") : name && `*${name}*`;
  const said = safe(String(text ?? "").trim()), all = [head, said].filter(Boolean).join("\n") || "…";
  return {
    text: safe(short([LOOKS[state]?.replace(/\*/g, ""), title, !title && text].filter(Boolean).join("  "), 300), 600) || "MnM",
    blocks: [...(all.length <= 3000 ? [all] : [head, said]).map((t) => ({ type: "section", text: { type: "mrkdwn", text: t, verbatim: true } })), ...buttons(b)],
  };
}

/** A form as a modal. When it comes back Slack doesn't say where it was opened, so it carries that itself; the people don't see it. */
function toView(form, event) {
  const came = event.raw ?? {}, note = (hook) => JSON.stringify({ a: encode(form.action, form.task, form.extra), r: event.room, t: event.thread, m: event.message, ...(hook && { h: hook }) });
  return {
    type: "modal", callback_id: "mnm", title: plain(form.title, 24), submit: plain("Send", 24), close: plain("Cancel", 24),
    private_metadata: note(came.hook).length <= 3000 ? note(came.hook) : note(),
    blocks: (form.fields ?? []).slice(0, 20).map((f) => ({
      type: "input", block_id: String(f.id), optional: !!f.optional, label: plain(f.label, 150),
      element: { type: "plain_text_input", action_id: "v", multiline: !!f.long, max_length: 3000, ...(f.value && { initial_value: String(f.value).slice(0, 3000) }) },
    })),
  };
}

/**
 * What answers an event, as one call: { method, args }, or { hook, body } for the address that came with it, or null. Slack already has its empty answer.
 * A click, command or form gets a private text. A mention can't: it gets one reply in its thread, and a form becomes a button that opens it.
 */
export function replyBody(event, reply) {
  const raw = event.raw ?? {}, form = reply?.form;
  if (event.kind === "mention") {
    if (form) reply = { text: form.title, buttons: [{ label: "Open", action: form.action, task: form.task, extra: form.extra }] };
    return reply?.text || reply?.title ? { method: "chat.postMessage", args: { channel: event.room, thread_ts: event.thread, ...QUIET, ...toMessage(reply) } } : null;
  }
  if (form) return { method: "views.open", args: { trigger_id: raw.trigger, view: toView(form, event) } };
  const msg = reply?.wait ? { text: "Working on it…" } : reply;
  if (!msg?.text && !msg?.title) return null;
  const said = toMessage(msg), thread = raw.inThread ? event.thread : undefined;
  if (raw.hook) return { hook: raw.hook, body: { response_type: "ephemeral", replace_original: false, thread_ts: thread, ...said } };
  return event.room ? { method: "chat.postEphemeral", args: { channel: event.room, user: event.user.id, thread_ts: thread, ...said } } : null;
}

// ---- in

const NAMES = { amp: "&", lt: "<", gt: ">" };
/** Slack's own writing as words: <https://a|b> becomes "b (https://a)", <@U1|ann> "@ann". */
export const words = (text) => String(text ?? "").replace(/<([^<>]*)>/g, (_, s) => {
  const [what, name] = [s.split("|")[0], s.split("|").slice(1).join("|")];
  if (/^[@#]/.test(what)) return what[0] + (name || what.slice(1));
  if (what[0] === "!") return name || what.slice(1).split("^")[0];
  return name && name !== what && `mailto:${name}` !== what ? `${name} (${what})` : what.replace(/^mailto:/, "");
}).replace(/&(amp|lt|gt);/g, (_, n) => NAMES[n]);

/** The words after the command or the mention: what to do, and the rest. */
function order(text) {
  const [, what, rest] = text.match(/^(\S*)\s*([\s\S]*)$/), known = WHATS.includes(what.toLowerCase());
  return { action: known ? what.toLowerCase() : "help", text: known ? rest : text };
}
const SAID = [undefined, "bot_message", "file_share", "me_message", "thread_broadcast"]; // the rest is Slack telling something, such as "@Bens MnM has joined the channel"
const isBot = (m) => !!(m.bot_id || m.app_id || m.bot_profile || m.subtype === "bot_message" || !m.user || m.user === "USLACKBOT");

/**
 * A message that mentions the bot `me`, or null. Its id is the message's own, so the same one from the line and from missed() is one event. A quoted line isn't what somebody says,
 * and an edited message is no order: what it said when it was sent, or was answered with, may have been something else.
 */
function mention(m, { room, server, me }) {
  const hit = new RegExp(`<@${me}(\\|[^<>]*)?>`, "g"), said = String(m.text ?? "").replace(/^&gt;.*$/gm, "");
  if (!me || !m.ts || m.edited || !SAID.includes(m.subtype) || !hit.test(said)) return null;
  const o = order(words(said.replace(hit, " ")).trim()), thread = m.thread_ts ?? m.ts, user = m.user ?? m.bot_id ?? "";
  return {
    id: `${room}.${m.ts}`, kind: "mention", chat: "slack", server, room, thread, message: m.ts, at: new Date(m.ts * 1000).toISOString(), user: { id: user, name: user }, bot: isBot(m) || user === me,
    ...o, task: "", extra: "", tag: "", fields: { text: o.text }, title: "", raw: { hook: null, trigger: null, inThread: true },
  };
}

/** An Event of ours, or null for what isn't: another button, a kind we don't use, an app installed for a whole organization. `me`: the bot's own user id, for mentions. */
export function toEvent(p, me) {
  if (!p || typeof p !== "object") return null;
  if (p.type === "event_callback") return p.event?.type === "app_mention" && p.team_id ? mention(p.event, { room: p.event.channel, server: p.team_id, me }) : null;
  const slash = typeof p.command === "string", user = slash ? { id: p.user_id, name: p.user_name } : p.user, server = slash ? p.team_id : p.team?.id;
  if (typeof user?.id !== "string" || typeof server !== "string") return null;
  const e = {
    id: String(p.trigger_id ?? ""), kind: "press", chat: "slack", server, room: (slash ? p.channel_id : p.channel?.id ?? p.container?.channel_id) ?? null, thread: null, message: null,
    user: { id: user.id, name: String(user.name ?? user.username ?? user.id) }, bot: !!user.is_bot || user.id === "USLACKBOT", action: "", task: "", extra: "", tag: "", fields: {}, title: "", text: "",
    raw: { hook: p.response_url ?? null, trigger: p.trigger_id ?? null, inThread: false },
  };
  const at = (ts, thread) => { e.message = ts ?? null; e.thread = thread ?? ts ?? null; e.raw.inThread = !!thread && thread !== ts; };
  if (slash) {
    const o = order(words(p.text).trim());
    return { ...e, kind: "command", ...o, fields: { text: o.text } };
  }
  if (p.type === "message_action") {
    if (p.callback_id !== "mnm") return null;
    at(p.message?.ts, p.message?.thread_ts);
    e.text = words(p.message?.text);
    return { ...e, kind: "message", action: "task", fields: { text: e.text } };
  }
  if (p.type === "block_actions") {
    const said = decode(p.actions?.[0]?.value);
    if (!said) return null;
    at(p.message?.ts ?? p.container?.message_ts, p.message?.thread_ts ?? p.container?.thread_ts);
    return { ...e, ...said };
  }
  if (p.type === "view_submission" && p.view?.callback_id === "mnm") {
    let note = null;
    try { note = JSON.parse(p.view.private_metadata); } catch { /* not one of ours */ }
    const said = decode(note?.a);
    if (!said) return null;
    const fields = Object.fromEntries(Object.entries(p.view.state?.values ?? {}).map(([id, v]) => [id, String(v?.v?.value ?? "")]));
    return { ...e, id: [p.view.id, p.view.hash].join("."), kind: "form", ...said, room: note.r ?? null, thread: note.t ?? null, message: note.m ?? null, fields, text: fields.text ?? "", title: fields.title ?? "", raw: { ...e.raw, hook: note.h ?? null, inThread: !!note.t && note.t !== note.m } };
  }
  return null;
}

// ---- what MnM does there

/** A channel's name: small letters, digits, - and _. Room is left for "-2" when somebody else has it. */
const slug = (name, none = "mnm-tasks") => String(name ?? "").normalize("NFKD").toLowerCase().replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9_]+/g, "-").slice(0, 70).replace(/^[-_]+|[-_]+$/g, "") || none;

const MARK = /(?<![\w.-])mnm:[\w.-]+/;
/** `token`: the bot's. `owner`: the Slack user id of whose app it is, who is let into the project's channel. */
export function api({ token, owner, fetch, base, patience }) {
  const call = caller({ token, fetch, base, patience });
  let who = null;
  /** The bot itself and where it is. */
  const whoami = () => (who ??= call("auth.test").then((r) => ({ bot: { id: r.user_id, name: r.user }, server: r.team_id, serverName: r.team, url: String(r.url).replace(/\/$/, "") }), (e) => { who = null; throw e; }));
  /** Page after page, until `stop` says so of one of them. */
  async function pages(method, args, stop, most = 50) {
    for (let page = 0, cursor; page < most; page++) {
      const r = await inside(method, { limit: 200, ...args, cursor }), out = stop(r);
      cursor = r.response_metadata?.next_cursor;
      if (out || !cursor) return out || null;
    }
    return null;
  }

  // Every bot has to be in the channel itself, or it can neither write there nor hear its name.
  async function enter(room) {
    await call("conversations.join", { channel: room });
    if (owner) await call("conversations.invite", { channel: room, users: owner }).catch(() => {}); // in it already, mostly; and anybody can join by hand
  }
  /** A call about one channel. Not in it yet: goes in, once, and asks again. */
  const inside = (method, args) => call(method, args).catch(async (e) => { if (e.slack !== "not_in_channel") throw e; await enter(args.channel); return call(method, args); });

  /** The project's channel, found again by the mnm:<something> in its topic or description, or made. The topic given may have one, else it is made from the name. */
  async function makeRoom(server, { name, topic = "", style }) {
    const { bot, url } = await whoami(), wanted = slug(style?.name ?? name, slug(name)), mark = String(topic).match(MARK)?.[0].slice(0, 80) ?? `mnm:${slug(name)}`;
    const is = (v) => words(v?.value).match(MARK)?.[0] === mark, marked = (c) => is(c.topic) || is(c.purpose);
    const unfinished = (c) => c.creator === bot.id && c.name === wanted && !c.topic?.value && !c.purpose?.value; // ours, and the line broke right after it was made
    const look = () => pages("conversations.list", { types: "public_channel", exclude_archived: true }, (r) => r.channels.find((c) => marked(c) || unfinished(c)));
    let c = await look();
    if (c) await enter(c.id);
    for (let i = 1; !c; i++) {
      try { c = (await call("conversations.create", { name: i > 1 ? `${wanted}-${i}` : wanted })).channel; } catch (e) {
        if (e.slack !== "name_taken" || i > 8) throw e;
        continue;
      }
      await enter(c.id);
    }
    const line = `${short(String(topic).replace(MARK, ""), 240 - mark.length)} ${mark}`.trim(), was = words(c.topic?.value);
    // The description first: with it the channel is found again. What a person wrote in the topic stays.
    if (!marked(c)) await call("conversations.setPurpose", { channel: c.id, purpose: `The tasks MnM shares here. It finds this channel again by this word: ${mark}` });
    if (!was || (is(c.topic) && was !== line)) await call("conversations.setTopic", { channel: c.id, topic: line }).catch(() => {});
    return { room: c.id, url: `${url}/archives/${c.id}` };
  }

  /** What the public channels are called. Slack's sections are each person's own, so there are no groups. */
  async function layout() {
    const channels = [];
    await pages("conversations.list", { types: "public_channel", exclude_archived: true }, (r) => { channels.push(...r.channels.map((c) => ({ name: short(c.name, 100), kind: "text", group: null, topic: short(words(c.topic?.value), 100) }))); return channels.length >= 400; });
    return { groups: [], channels };
  }

  const put = async (room, thread, msg, metadata) => {
    const { server } = await whoami(), r = await inside("chat.postMessage", { channel: room, thread_ts: thread, metadata, ...QUIET, ...toMessage(msg) });
    return { chat: "slack", server, room, thread: thread ?? r.ts, message: r.ts };
  };

  /** What mentioned this bot in the room and its threads after the message `after` (a ts), oldest first, at most 24 hours back. Everything else that is there is dropped here. */
  async function missed({ room, threads = [], after }) {
    const { bot, server } = await whoami(), back = Date.now() / 1000 - DAY, oldest = Number(after) > back ? String(after) : back.toFixed(6), hits = new Map(), talks = new Map(threads.map((t) => [t, null]));
    const take = (m) => { const e = Number(m.ts) > Number(oldest) && mention(m, { room, server, me: bot.id }); if (e) hits.set(m.ts, e); };
    // Not only what is new: a message from before that has a new answer says so, and spares asking for every thread.
    await pages("conversations.history", { channel: room }, (r) => {
      for (const m of r.messages) { take(m); if (m.reply_count) talks.set(m.ts, m.latest_reply); else talks.delete(m.ts); }
      return !(Number(r.messages.at(-1)?.ts) > Number(oldest));
    }, 10);
    for (const [ts, last] of talks) {
      if (last && Number(last) <= Number(oldest)) continue;
      await pages("conversations.replies", { channel: room, ts, oldest }, (r) => { r.messages.forEach(take); }, 5).catch((e) => { if (e.code !== "gone") throw e; });
    }
    return [...hits.values()].sort((a, b) => a.message - b.message);
  }

  const answer = (event, reply) => { const c = replyBody(event, reply); return c?.hook ? call.hook(c.hook, c.body) : c && inside(c.method, c.args); };
  return {
    whoami, makeRoom, layout, missed,
    /**
     * Whether the channel still exists; an archived one does. Throws when it can't tell: Slack says the same of a deleted channel and of a private one that this bot isn't in.
     * `knew`: this bot was in it before, so it is no channel that was private all along. Private with the bot in it: it may write there, only not look, and taking away a message that never was shows that.
     */
    roomThere: (room, { knew = false } = {}) => call("conversations.info", { channel: room }).then(() => true, async (e) => {
      if (e.slack !== "channel_not_found") throw e;
      try { await call("chat.delete", { channel: room, ts: "1.000001" }); return true; } catch (x) { if (x.slack === "message_not_found") return true; if (x.slack !== "channel_not_found") throw x; }
      if (knew) return false;
      throw Object.assign(fail("refused", "This project's channel is deleted or private. Ask somebody in it to add this app, or move the tasks with --move.", e.slack), { room: true, unclear: true });
    }),
    post: (room, msg) => put(room, undefined, msg),
    /** `nonce`: the same one is the same message. Slack doesn't promise that, so the message carries it unseen and the thread is looked through first: one MnM never says it twice, two at the same moment could. */
    async say(ref, msg, { nonce } = {}) {
      if (ref.thread === ref.room) return put(ref.room, undefined, msg); // in the channel itself, where no thread can be looked through
      if (!nonce) return put(ref.room, ref.thread, msg);
      const { bot } = await whoami(), key = String(nonce).slice(0, 100);
      const ts = await pages("conversations.replies", { channel: ref.room, ts: ref.thread, include_all_metadata: true }, (r) => r.messages.find((m) => m.user === bot.id && m.metadata?.event_payload?.nonce === key)?.ts);
      return ts ? { ...ref, message: ts } : put(ref.room, ref.thread, msg, { event_type: "mnm_said", event_payload: { nonce: key } });
    },
    async edit(ref, msg) { await call("chat.update", { channel: ref.room, ts: ref.message, ...toMessage(msg) }); return ref; },
    /** Only this bot's own messages. One that is gone already is fine. */
    async remove(ref) { await call("chat.delete", { channel: ref.room, ts: ref.message }).catch((e) => { if (e.code !== "gone" || e.room) throw e; }); },
    /** The first post of any MnM in the room whose title ends in "(id)", or null. Slack takes the same post twice, so look here before making one. */
    async find(room, id) {
      const { server } = await whoami(), at = [];
      await pages("conversations.history", { channel: room }, (r) => { for (const m of r.messages) if (m.bot_id && words(m.text).endsWith(`(${id})`)) at.push(m.ts); }, 10);
      const ts = at.sort((a, b) => a - b)[0];
      return ts ? { chat: "slack", server, room, thread: ts, message: ts } : null;
    },
    /** How many other bots have a message with buttons in this thread, apart from its first message. */
    async cards(ref) {
      const { bot } = await whoami(), others = new Set();
      await pages("conversations.replies", { channel: ref.room, ts: ref.thread }, (r) => { for (const m of r.messages) if (m.ts !== ref.thread && isBot(m) && m.user !== bot.id && m.blocks?.some((b) => b.type === "actions")) others.add(m.user ?? m.bot_id); });
      return others.size;
    },
    /** The line of Socket Mode has a new address each time. This one is asked with the app's key, not the bot's. */
    open: async () => (await call("apps.connections.open")).url,
    async respond(event, reply) { await answer(event, reply); },
    /** After { wait }: at most 5 times, within 30 minutes. */
    async finish(event, msg) { await answer(event, msg); },
  };
}

// ---- making and installing an app

const wrongPlace = (right, here) => `This is for the Slack workspace "${right}"${here ? `, and the token is from "${here}"` : ""}. An app only works where its token was made, so start again with a token of "${right}".`;
/** What Slack says when the browser comes back without a code (?error=). */
export const notInstalled = (error, right) => error === "invalid_team_for_non_distributed_app" ? wrongPlace(right ?? "where the token was made") : error === "access_denied" ? "Slack didn't add the app. Open the link again when you want to." : `Slack didn't add the app${/^[\w-]{1,60}$/.test(error ?? "") ? ` (${error})` : ""}. Open the link again.`;
/** Commands aren't kept apart in Slack: of several apps with the same one only the app that was installed last gets it. So everybody has their own, such as /mnm-ben-4f2a. `id`: of that person's MnM. Its first letters tell two Bens apart, and names that have no Latin letter. */
export function commandOf(name, id = "") {
  const end = String(id).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 4), who = slug(String(name ?? "").replace(/(['’]s)?\s*MnM\s*$/i, ""), "");
  return `/mnm-${[who.slice(0, 26 - end.length).replace(/-+$/, ""), end].filter(Boolean).join("-") || "me"}`;
}

/**
 * What Slack makes a person's app from. `name`: what everybody sees, such as "Ben's MnM". `id`: see commandOf. It connects out by itself (Socket Mode), so it has no web address.
 * Without a port Slack takes any port and path of these two, so MnM's own small server gets the code of the installation and nobody copies a key.
 */
export function manifest({ name = "MnM", id } = {}) {
  return {
    _metadata: { major_version: 1 },
    display_information: { name: short(name, 35) || "MnM", description: "Shares tasks of a project, and lets your own AI team take them.", background_color: "#1f1f1f" },
    features: {
      bot_user: { display_name: short(name, 80) || "MnM", always_online: false },
      shortcuts: [{ name: "Give to MnM", type: "message", callback_id: "mnm", description: "Makes a task from this message" }],
      slash_commands: [{ command: commandOf(name, id), description: "Tasks for your AI team", usage_hint: "tasks | task | take | status | help", should_escape: false }],
    },
    oauth_config: { redirect_urls: ["http://127.0.0.1", "http://localhost"], scopes: { bot: SCOPES } },
    settings: { interactivity: { is_enabled: true }, event_subscriptions: { bot_events: ["app_mention"] }, org_deploy_enabled: false, socket_mode_enabled: true, token_rotation_enabled: false },
  };
}

/**
 * Makes a person's own app with their configuration token, which is used this once and kept nowhere. Then: authorizeUrl, one click on Allow, exchange.
 * An app can only be installed in the workspace its token is from. `server`, `serverName`: the one that is needed; with a token of another nothing is made.
 * me, server and serverName of the answer: who made the token and where. Null when Slack doesn't say; its docs promise that for any token, but don't name this kind.
 */
export async function createOwnApp({ configToken, name, id, server, serverName, fetch, base, patience = 70000 }) {
  const key = String(configToken ?? "").trim();
  if (!/^xoxe\.xox[pb]-[\w-]+$/.test(key)) throw fail("refused", key.startsWith("xoxe-") ? "That is the refresh token. Copy the access token, which starts with xoxe.xoxp-." : "That is no app configuration token: it starts with xoxe.xoxp-.");
  const ask = caller({ token: key, fetch, base, patience });
  let r;
  const from = await ask("auth.test").catch((e) => { if (["down", "busy"].includes(e.code)) throw e; return null; }); // any other no may be about asking this way: making the app will tell
  if (server && from?.team_id && from.team_id !== server) throw fail("refused", wrongPlace(serverName ?? server, from.team), "other_workspace");
  try { r = await ask("apps.manifest.create", { manifest: manifest({ name, id }), generate_app_token: true }); } catch (e) {
    throw KEY.includes(e.slack) ? fail("refused", "Slack doesn't take this configuration token: they last 12 hours. Generate a new one.", e.slack) : e;
  }
  const c = r.credentials ?? {};
  if (!r.app_id || !c.client_id || !c.client_secret || !r.app_token) throw fail("bad", "Slack made the app but didn't give all of its keys. Delete it at api.slack.com/apps and try again.");
  return { app: r.app_id, clientId: c.client_id, clientSecret: c.client_secret, appToken: r.app_token, me: from?.user_id ? { id: from.user_id, name: String(from.user ?? "") } : null, server: from?.team_id ?? null, serverName: from?.team ?? null };
}

/** Where the browser goes to install it. `redirect`: http://127.0.0.1:<port>/<path>, and Slack adds ?code=&state= (or error=). `state`: random, and checked when it comes back. */
export const authorizeUrl = ({ clientId, redirect, state, team, base = HOME }) =>
  `${base}/oauth/v2/authorize?${new URLSearchParams({ client_id: clientId, scope: SCOPES.join(","), redirect_uri: redirect, state, ...(team && { team }) })}`;

/**
 * The code of the installation for the bot's key. `me`: who made the token (createOwnApp), and so whose app it is, also when an admin clicked Allow for them. Without it, whoever clicked
 * is taken for the owner; Slack gives that one's id only, no name. `installer`: who clicked.
 */
export async function exchange({ clientId, clientSecret, code, redirect, me, fetch, base }) {
  const r = await caller({ fetch, base })("oauth.v2.access", { client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirect });
  if (r.is_enterprise_install || !r.team?.id) throw fail("bad", "MnM can't be installed for a whole organization. Pick one workspace.");
  if (r.token_type !== "bot" || !r.access_token || !r.authed_user?.id) throw fail("bad", "Slack gave no key for the app. Try again.");
  return { botToken: r.access_token, app: r.app_id, bot: { id: r.bot_user_id }, server: r.team.id, serverName: r.team.name ?? r.team.id, me: me?.id ? { id: me.id, name: me.name ?? "" } : { id: r.authed_user.id, name: "" }, installer: r.authed_user.id };
}
