// A stand-in for one Slack workspace with any number of apps and people in it: the Web API, Socket Mode, private answers and the installation, with Slack's own rules (docs.slack.dev).
import http from "node:http";
import { wsServer } from "./fake-ws.mjs";

const NEEDS = {
  "chat.postMessage": "chat:write", "chat.update": "chat:write", "chat.delete": "chat:write", "chat.postEphemeral": "chat:write", "conversations.create": "channels:manage", "conversations.setTopic": "channels:manage",
  "conversations.setPurpose": "channels:manage", "conversations.invite": "channels:manage", "conversations.list": "channels:read", "conversations.info": "channels:read", "conversations.join": "channels:join", "conversations.history": "channels:history", "conversations.replies": "channels:history",
};
const no = (error, more) => { throw Object.assign(new Error(error), { slack: { ok: false, error, ...more } }); };
const wait = (ms) => new Promise((r) => { setTimeout(r, ms).unref(); });

/** What Slack refuses in blocks, as a reason or null. */
function wrong(blocks, modal) {
  const text = (t, most, kinds = ["plain_text", "mrkdwn"]) => !kinds.includes(t?.type) || !t.text || t.text.length > most || (t.type === "plain_text" && "verbatim" in t);
  const ids = new Set();
  if (!Array.isArray(blocks) || blocks.length > (modal ? 100 : 50)) return "blocks";
  for (const b of blocks) {
    if (b.type === "section") { if (text(b.text, 3000)) return "section"; } else if (b.type === "actions") {
      if (!b.elements?.length || b.elements.length > 25) return "actions";
      for (const e of b.elements) {
        if (e.type !== "button" || text(e.text, 75, ["plain_text"]) || !e.action_id || e.action_id.length > 255 || ids.has(e.action_id) || (e.value ?? "").length > 2000 || ("style" in e && !["primary", "danger"].includes(e.style))) return "button";
        ids.add(e.action_id);
      }
    } else if (b.type === "input" && modal) {
      const e = b.element;
      if (text(b.label, 2000, ["plain_text"]) || !b.block_id || b.block_id.length > 255 || ids.has(b.block_id) || e?.type !== "plain_text_input" || !e.action_id || e.max_length > 3000 || (e.initial_value ?? "").length > (e.max_length ?? 3000)) return "input";
      ids.add(b.block_id);
    } else return b.type;
  }
  return null;
}
/** What a message does to people who read it: who it pings, and which links it hides behind other words. */
export const controls = (text) => [...String(text).matchAll(/<([^<>]+)>/g)].map((m) => m[1]);

/** `late`: after how many ms Slack gives up on an answer to a click, and a trigger is over (3000 at Slack). */
export async function fakeSlack({ team = "T0TEAM", late = 3000 } = {}) {
  const apps = [], people = new Map(), channels = [], triggers = new Map(), hooks = new Map(), codes = new Map(), tickets = new Map(), limits = [];
  let n = 0, clock = 0, base;
  const id = (kind) => `${kind}0${(++n).toString(36).toUpperCase().padStart(6, "0")}`;
  const stamp = (at = Date.now()) => { clock = Math.max(clock + 1, at * 1000); return ((at < Date.now() - 1000 ? at * 1000 + (++n) : clock) / 1e6).toFixed(6); };
  const it = { calls: [], secrets: [], private: [], modals: [], failed: [], acks: [] };
  const key = (text) => { it.secrets.push(text); return text; };

  function addApp(m, user) {
    const a = { id: id("A"), user: id("U"), botId: id("B"), owner: user, name: m.display_information.name, manifest: m, scopes: [], botToken: null, appToken: key(`xapp-1-${id("K")}-secret`), clientId: `${++n}.${++n}`, clientSecret: key(`cs-${id("K")}-secret`), installed: 0, lines: new Set(), mode: true };
    apps.push(a);
    return a;
  }
  const install = (a) => { a.scopes = a.manifest.oauth_config.scopes.bot; a.botToken = key(`xoxb-${id("K")}-secret`); a.installed = ++n; return a; };
  const member = (c, a) => c.members.has(a.user);
  const channel = (room, a, inside = true) => { const c = channels.find((x) => x.id === room) ?? no("channel_not_found"); if (c.private && (!inside || !member(c, a))) no("channel_not_found"); if (inside && !member(c, a)) no("not_in_channel"); if (inside && c.archived) no("is_archived"); return c; };
  const message = (c, ts) => c.messages.find((m) => m.ts === ts) ?? no("message_not_found");
  const seenBy = (m, all) => { const { metadata, ...rest } = m; const kids = m.thread_ts === m.ts || !m.thread_ts ? m.kids ?? [] : []; delete rest.kids; return { ...rest, ...(all && metadata && { metadata }), ...(kids.length && { thread_ts: m.ts, reply_count: kids.length, latest_reply: kids.at(-1) }) }; };
  const page = (list, a, most = 1000) => { const from = a.cursor ? Number(a.cursor) : 0, size = Math.min(Number(a.limit ?? 100), most); return { list: list.slice(from, from + size), response_metadata: { next_cursor: from + size < list.length ? String(from + size) : "" } }; };
  const show = (c, a) => ({ id: c.id, name: c.name, creator: c.creator, is_member: member(c, a), is_archived: c.archived, topic: { value: c.topic }, purpose: { value: c.purpose } });
  const checked = (a) => { if (!a.text && !a.blocks) no("no_text"); if (a.blocks && wrong(a.blocks)) no("invalid_blocks", { response_metadata: { messages: [wrong(a.blocks)] } }); return { text: a.text ?? "", blocks: a.blocks ?? [] }; };

  /** Puts a message there and tells every app that is in the channel and named in it. */
  function write(c, m, thread) {
    const top = thread && message(c, thread);
    if (top) { m.thread_ts = top.thread_ts ?? top.ts; (message(c, m.thread_ts).kids ??= []).push(m.ts); }
    c.messages.push(m);
    if (m.subtype) return m;
    for (const a of apps) if (a.installed && member(c, a) && m.text.includes(`<@${a.user}>`) && a.scopes.includes("app_mentions:read") && a.manifest.settings.event_subscriptions?.bot_events?.includes("app_mention")) {
      const { blocks, metadata, kids, ...e } = m;
      deliver(a, "events_api", { type: "event_callback", team_id: team, api_app_id: a.id, event_id: id("Ev"), event: { ...e, type: "app_mention", channel: c.id, event_ts: m.ts } });
    }
    return m;
  }

  const does = {
    "auth.test": (_, a) => ({ url: `https://${team.toLowerCase()}.slack.com/`, team: "The Team", user: a.name.toLowerCase().replace(/\W+/g, ""), team_id: team, user_id: a.user, bot_id: a.botId }),
    "chat.postMessage"(p, a) {
      const c = channel(p.channel, a), m = { type: "message", user: a.user, bot_id: a.botId, app_id: a.id, ts: stamp(), ...checked(p), ...(p.metadata && { metadata: p.metadata }) };
      if (p.metadata && (!/^[\w-]+$/.test(p.metadata.event_type) || !p.metadata.event_payload)) no("invalid_metadata_format");
      write(c, m, p.thread_ts);
      return { channel: c.id, ts: m.ts, message: m };
    },
    "chat.update"(p, a) { const c = channel(p.channel, a), m = message(c, p.ts); if (m.user !== a.user) no("cant_update_message"); Object.assign(m, checked(p), { edited: { ts: stamp() } }); return { channel: c.id, ts: m.ts }; },
    "chat.delete"(p, a) {
      const c = channel(p.channel, a), m = message(c, p.ts);
      if (m.user !== a.user) no("cant_delete_message");
      c.messages.splice(c.messages.indexOf(m), 1);
      const top = c.messages.find((x) => x.ts === m.thread_ts);
      if (top?.kids) top.kids = top.kids.filter((x) => x !== m.ts);
      return { ts: m.ts };
    },
    "chat.postEphemeral"(p, a) { const c = channel(p.channel, a); if (!c.members.has(p.user)) no("user_not_in_channel"); it.private.push({ app: a.id, user: p.user, room: c.id, thread: p.thread_ts ?? null, ...checked(p) }); return { message_ts: stamp() }; },
    "conversations.create"(p, a) {
      if (!p.name) no("invalid_name_required");
      if (p.name.length > 80) no("invalid_name_maxlength");
      if (/[^a-z0-9_-]/.test(p.name)) no("invalid_name_specials");
      if (!/[a-z0-9]/.test(p.name)) no("invalid_name_punctuation");
      if (it.locked) no("restricted_action");
      if (channels.some((c) => c.name === p.name)) no("name_taken");
      const c = { id: id("C"), name: p.name, creator: a.user, topic: "", purpose: "", archived: false, members: new Set([a.user]), messages: [] };
      channels.push(c);
      return { channel: show(c, a) };
    },
    "conversations.list"(p, a) { if (Number(p.limit) >= 1000) no("invalid_limit"); const r = page(channels.filter((c) => !c.private && !(p.exclude_archived === "true" && c.archived)), p); return { channels: r.list.map((c) => show(c, a)), response_metadata: r.response_metadata }; },
    "conversations.info": (p, a) => ({ channel: show(channel(p.channel, a, false), a) }),
    "conversations.join"(p, a) { const c = channel(p.channel, a, false); if (c.archived) no("is_archived"); if (!member(c, a)) { c.members.add(a.user); write(c, { type: "message", subtype: "channel_join", user: a.user, text: `<@${a.user}> has joined the channel`, ts: stamp() }); } return { channel: show(c, a) }; },
    "conversations.invite"(p, a) { const c = channel(p.channel, a); for (const u of p.users.split(",")) { if (c.members.has(u)) no("already_in_channel"); if (!people.has(u)) no("user_not_found"); c.members.add(u); } return { channel: show(c, a) }; },
    "conversations.setTopic"(p, a) { const c = channel(p.channel, a); if (p.topic.length > 250) no("too_long"); c.topic = p.topic; return { channel: show(c, a) }; },
    "conversations.setPurpose"(p, a) { const c = channel(p.channel, a); if (p.purpose.length > 250) no("too_long"); c.purpose = p.purpose; return { purpose: p.purpose }; },
    "conversations.history"(p, a) {
      const c = channel(p.channel, a), r = page(c.messages.filter((m) => (!m.thread_ts || m.thread_ts === m.ts) && !(Number(m.ts) <= Number(p.oldest ?? 0))).sort((x, y) => y.ts - x.ts), p, 999);
      return { messages: r.list.map((m) => seenBy(m, p.include_all_metadata === "true")), response_metadata: r.response_metadata };
    },
    "conversations.replies"(p, a) {
      const c = channel(p.channel, a), top = c.messages.find((m) => m.ts === p.ts) ?? no("thread_not_found");
      const r = page(c.messages.filter((m) => m === top || (m.thread_ts === top.ts && Number(m.ts) > Number(p.oldest ?? 0))).sort((x, y) => x.ts - y.ts), p);
      return { messages: r.list.map((m) => seenBy(m, p.include_all_metadata === "true")), response_metadata: r.response_metadata };
    },
    "views.open"(p, a) {
      const t = triggers.get(p.trigger_id), v = p.view;
      if (!t || t.app !== a) no("invalid_trigger_id");
      if (t.used) no("exchanged_trigger_id");
      if (Date.now() - t.at > late) no("expired_trigger_id");
      t.used = true;
      const bad = v?.type !== "modal" || !v.title?.text || v.title.text.length > 24 || (v.submit?.text ?? "").length > 24 || (v.private_metadata ?? "").length > 3000 || (v.callback_id ?? "").length > 255 || (v.blocks?.some((b) => b.type === "input") && !v.submit) || wrong(v.blocks, true);
      if (bad) no("invalid_arguments", { response_metadata: { messages: [String(bad)] } });
      const view = { ...v, id: id("V"), hash: `${++n}.abc`, team_id: team };
      it.modals.push({ app: a, user: t.user, view });
      return { view };
    },
  };

  const body = async (req) => { let s = ""; for await (const c of req) s += c; return s; };
  async function web(method, req, text) {
    const type = String(req.headers["content-type"]), token = req.headers.authorization?.replace(/^Bearer /, "") ?? "";
    if (!type.startsWith("application/x-www-form-urlencoded")) no("invalid_post_type");
    const p = Object.fromEntries(new URLSearchParams(text));
    it.calls.push({ method, args: p, at: Date.now() });
    for (const k of ["blocks", "view", "metadata", "manifest"]) if (p[k]) try { p[k] = JSON.parse(p[k]); } catch { no(`invalid_${k}`); }
    if (method === "oauth.v2.access") {
      const a = apps.find((x) => x.clientId === p.client_id) ?? no("invalid_client_id"), c = codes.get(p.code);
      if (a.clientSecret !== p.client_secret) no("bad_client_secret");
      codes.delete(p.code); // a wrong try uses it up too
      if (c?.app !== a) no("invalid_code");
      if (c.redirect !== p.redirect_uri) no("bad_redirect_uri");
      install(a);
      return { app_id: a.id, token_type: "bot", access_token: a.botToken, scope: a.scopes.join(","), bot_user_id: a.user, team: { id: team, name: "The Team" }, enterprise: null, is_enterprise_install: false, authed_user: { id: c.user } };
    }
    if (method === "apps.manifest.create") {
      const user = [...people].find(([, x]) => x.configToken === token)?.[0] ?? no("invalid_auth"), m = p.manifest, errors = [];
      const bad = (yes, pointer) => { if (yes) errors.push({ message: "not valid", pointer }); };
      bad(!m?.display_information?.name || m.display_information.name.length > 35, "/display_information/name");
      bad(m?.display_information?.description?.length > 140, "/display_information/description");
      bad(m?.features?.shortcuts?.some((s) => s.name.length > 24 || s.description.length > 150), "/features/shortcuts");
      bad(m?.features?.slash_commands?.some((s) => !/^\/[^\s/A-Z]{1,31}$/.test(s.command)), "/features/slash_commands");
      if (errors.length) no("invalid_manifest", { errors });
      if (p.generate_app_token === "true" && !m.settings?.socket_mode_enabled) no("socket_mode_not_enabled");
      const a = addApp(m, user);
      return { app_id: a.id, credentials: { client_id: a.clientId, client_secret: a.clientSecret, verification_token: "v", signing_secret: "s" }, oauth_authorize_url: `${base}/oauth/v2/authorize?client_id=${a.clientId}`, ...(p.generate_app_token === "true" && { app_token: a.appToken }) };
    }
    if (!token) no("not_authed");
    if (method === "apps.connections.open") {
      const a = apps.find((x) => x.appToken === token) ?? no(token.startsWith("xapp-") ? "invalid_auth" : "not_allowed_token_type"), ticket = id("K");
      if (!a.mode) no("access_denied");
      tickets.set(ticket, a);
      return { url: `${base.replace("http", "ws")}/link/?ticket=${ticket}` };
    }
    const maker = [...people.values()].find((x) => x.configToken === token);
    if (maker && method === "auth.test") return it.silent ? no("not_allowed_token_type") : { url: `https://${team.toLowerCase()}.slack.com/`, team: "The Team", user: maker.name.toLowerCase(), team_id: team, user_id: maker.id };
    const a = apps.find((x) => x.botToken === token) ?? no("invalid_auth");
    if (a.revoked) no("token_revoked");
    if (!does[method]) no("unknown_method");
    if (NEEDS[method] && !a.scopes.includes(NEEDS[method])) no("missing_scope", { needed: NEEDS[method], provided: a.scopes.join(",") });
    return does[method](p, a);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, base), send = (status, out, headers) => { res.writeHead(status, { "content-type": "application/json", ...headers }); res.end(typeof out === "string" ? out : JSON.stringify(out)); }, text = await body(req);
    if (it.broken) return req.socket.destroy();
    if (url.pathname === "/oauth/v2/authorize") {
      // The person who is signed in there clicks Allow.
      const q = url.searchParams, a = apps.find((x) => x.clientId === q.get("client_id")), to = new URL(q.get("redirect_uri"));
      const ok = a?.manifest.oauth_config.redirect_urls.some((x) => { const u = new URL(x); return u.hostname === to.hostname && u.protocol === to.protocol && (!u.port || u.port === to.port) && to.pathname.startsWith(u.pathname); });
      if (!ok || q.get("scope").split(",").some((s) => !a.manifest.oauth_config.scopes.bot.includes(s))) return send(400, "bad request");
      // An app that isn't distributed only goes where it was made. `elsewhere`: the person picked another workspace.
      if (it.elsewhere || (q.get("team") && q.get("team") !== team)) { to.search = new URLSearchParams({ error: "invalid_team_for_non_distributed_app", state: q.get("state") }); return send(302, "", { location: to.href }); }
      const code = id("K");
      codes.set(code, { app: a, user: it.signedIn ?? a.owner, redirect: q.get("redirect_uri") });
      to.search = new URLSearchParams({ code, state: q.get("state") });
      return send(302, "", { location: to.href });
    }
    const limit = limits.find((l) => l.times > 0 && url.pathname.endsWith(l.method));
    if (limit) { limit.times--; it.calls.push({ method: limit.method, limited: true, at: Date.now() }); return send(429, { ok: false, error: "ratelimited" }, { "retry-after": String(limit.after) }); }
    if (url.pathname.startsWith("/hook/")) {
      const h = hooks.get(url.pathname), m = JSON.parse(text);
      if (!h || h.left-- <= 0) return send(404, { ok: false, error: "used_url" });
      if (wrong(m.blocks)) return send(400, "invalid_blocks");
      if (m.response_type !== "ephemeral" || m.replace_original !== false) it.failed.push("a private answer that others see, or that takes the place of the post");
      it.private.push({ app: h.app.id, user: h.user, room: h.room, thread: m.thread_ts ?? null, text: m.text, blocks: m.blocks });
      return send(200, "ok");
    }
    try { send(200, { ok: true, ...await web(url.pathname.replace("/api/", ""), req, text) }); } catch (e) { send(200, e.slack ?? { ok: false, error: "fatal_error" }); }
  });
  const sockets = wsServer(server, (s, req) => {
    const ticket = new URL(req.url, base).searchParams.get("ticket"), a = tickets.get(ticket);
    tickets.delete(ticket);
    a.lines.add(s); s.waits = new Map();
    s.on("close", () => a.lines.delete(s));
    s.on("message", (t) => { const m = JSON.parse(t); it.acks.push(m); s.waits.get(m.envelope_id)?.(); });
    s.send({ type: "hello", num_connections: a.lines.size, connection_info: { app_id: a.id }, debug_info: { approximate_connection_time: 3600 } });
  }, { accept: (req) => (tickets.has(new URL(req.url, base).searchParams.get("ticket")) ? undefined : 404) });
  await new Promise((r) => { server.listen(0, "127.0.0.1", r); });
  base = `http://127.0.0.1:${server.address().port}`;

  /** One of the app's lines gets it. Whether it said in time that it has it; when not, the person sees an error. An event is lost when nobody is there. */
  async function deliver(a, type, payload, envelope = id("E")) {
    const s = [...a.lines].at(-1);
    if (!s) return false;
    const got = new Promise((r) => { s.waits.set(envelope, () => r(true)); });
    it.last = { app: a, type, payload, envelope };
    s.send({ envelope_id: envelope, type, payload, accepts_response_payload: type !== "events_api" });
    const ok = await Promise.race([got, wait(late).then(() => false)]);
    if (!ok) it.failed.push(`${type} without an answer`);
    return ok;
  }
  const chance = (a, user, room) => {
    const trigger_id = `${++n}.${++n}.abc`, at = `/hook/${id("H")}`;
    triggers.set(trigger_id, { app: a, user, at: Date.now(), used: false });
    hooks.set(at, { app: a, user, room, left: 5 });
    return { trigger_id, response_url: `${base}${at}`, team: { id: team, domain: "team" }, user: { id: user, username: people.get(user)?.name, name: people.get(user)?.name, team_id: team }, api_app_id: a.id };
  };
  const find = (room, ts) => { const c = channels.find((x) => x.id === room), m = c?.messages.find((x) => x.ts === ts); if (!m) throw new Error("no such message"); return { c, m }; };

  return Object.assign(it, {
    base, team, apps, channels,
    /** A member of the workspace: { id, configToken }. */
    person(name) { const u = id("U"), p = { id: u, name, configToken: key(`xoxe.xoxp-1-${id("K")}-secret`) }; people.set(u, p); return p; },
    /** An app of `owner` that is made and installed already. */
    app: (owner, manifest) => install(addApp(manifest, owner.id)),
    /** Somebody clicks the button with that label. Whether the app took it in time. */
    async press(user, ref, label) {
      const { c, m } = find(ref.room, ref.message), b = m.blocks.flatMap((x) => x.elements ?? []).find((e) => e.text.text === label), a = apps.find((x) => x.user === m.user);
      if (!b) throw new Error(`no button ${label}`);
      c.members.add(user.id);
      const { kids, metadata, ...message } = m;
      return deliver(a, "interactive", { type: "block_actions", ...chance(a, user.id, c.id), container: { type: "message", message_ts: m.ts, channel_id: c.id, ...(m.thread_ts && { thread_ts: m.thread_ts }) }, channel: { id: c.id, name: c.name }, message, actions: [{ type: "button", action_id: b.action_id, block_id: "b", value: b.value, text: b.text }] });
    },
    /** Fills in the form that was opened last for this person and sends it. */
    async submit(user, fields) {
      const at = it.modals.findLastIndex((m) => m.user === user.id), [{ app: a, view }] = it.modals.splice(at, 1);
      const values = Object.fromEntries(view.blocks.map((b) => [b.block_id, { [b.element.action_id]: { type: "plain_text_input", value: fields[b.block_id] ?? b.element.initial_value ?? null } }]));
      if (view.blocks.some((b) => !b.optional && !values[b.block_id][b.element.action_id].value)) throw new Error("a field is empty");
      const { response_url, trigger_id, ...who } = chance(a, user.id, null); // a form comes back without an address to answer to
      return deliver(a, "interactive", { type: "view_submission", ...who, trigger_id, view: { ...view, state: { values } } });
    },
    /** Of several apps with the same command the one that was installed last gets it. Not in a thread: Slack has none there. */
    async command(user, room, text) {
      const [command, ...rest] = text.split(" "), a = apps.filter((x) => x.installed && x.manifest.features.slash_commands?.some((s) => s.command === command)).sort((x, y) => y.installed - x.installed)[0];
      if (!a) throw new Error("not a command");
      const { team: t, user: u, ...more } = chance(a, user.id, room);
      return deliver(a, "slash_commands", { ...more, team_id: t.id, team_domain: t.domain, channel_id: room, channel_name: "x", user_id: u.id, user_name: u.name, command, text: rest.join(" ") });
    },
    async shortcut(user, a, ref) { const { c, m } = find(ref.room, ref.message); return deliver(a, "interactive", { type: "message_action", ...chance(a, user.id, c.id), callback_id: a.manifest.features.shortcuts[0].callback_id, channel: { id: c.id, name: c.name }, message: { type: "message", user: m.user, ts: m.ts, text: m.text, ...(m.thread_ts && { thread_ts: m.thread_ts }) } }); },
    /** Somebody writes something. `at`: when, in ms. */
    say(user, room, text, { thread, at, ...more } = {}) { const c = channels.find((x) => x.id === room); c.members.add(user.id); return write(c, { type: "message", user: user.id, text, ts: stamp(at), ...more }, thread); },
    /** What everybody sees of a thread, or of a room. */
    texts: (ref) => channels.find((c) => c.id === ref.room).messages.filter((m) => !m.subtype && (!ref.thread || m.ts === ref.thread || m.thread_ts === ref.thread)).map((m) => m.blocks?.find((b) => b.type === "section")?.text.text ?? m.text),
    /** The next `times` calls of this are too many, wait `after` seconds. */
    limit(method, times = 1, after = 1) { limits.push({ method, times, after }); },
    deliver,
    /** Slack wants a new line, or ("link_disabled") none any more. */
    async disconnect(a, reason = "refresh_requested") { if (reason === "link_disabled") a.mode = false; for (const s of [...a.lines]) { s.send({ type: "disconnect", reason }); await wait(20); s.close(1000); } },
    drop(a) { for (const s of [...a.lines]) s.drop(); },
    async close() { sockets.close(); server.closeAllConnections(); await new Promise((r) => { server.close(r); }); },
  });
}
