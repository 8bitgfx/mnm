// A chat server in memory that several people's bots join. As in the real ones, a click only reaches the bot that made the button, and only a bot's own messages can be changed.
const oops = (code) => Object.assign(new Error(`${code} (fatal: C:/secret/path)`), { code });

/**
 * bot(owner) gives that person's Chat. press(user, label, thread) clicks a button of whichever bot has it (or `of` that bot), command/mention/form/shortcut go to the bot of `to`.
 * dead: rooms that were deleted. hidden: rooms that this chat can't tell from deleted ones, as Slack's private channels. away: rooms that were put away: nothing can be written there, though all is still there. refused: ids of messages nobody may change.
 * Each gives { reply, finish }: what that person was told. log: every call that changed something, [who, what, ...].
 */
export function fakeServer({ chat = "discord", server = "s1" } = {}) {
  const s = { log: [], rooms: [], posts: [], bots: new Map(), dead: new Set(), away: new Set(), hidden: new Set(), refused: new Set(), down: false, n: 0 };
  const id = () => `m${++s.n}`, mark = () => { if (s.down) throw oops("down"); };
  const all = () => s.posts.filter((p) => !s.dead.has(p.room)).flatMap((p) => p.messages), open = (room) => { mark(); if (s.dead.has(room)) throw Object.assign(oops("gone"), { room: true }); if (s.away.has(room)) throw Object.assign(oops("refused"), { room: true }); };
  s.thread = (task) => s.posts.find((p) => p.title.includes(`(${task})`));
  s.texts = (thread) => thread.messages.map((m) => m.msg.text);
  s.buttons = (thread, who) => thread.messages.filter((m) => !who || m.by === who).flatMap((m) => m.msg.buttons.map((b) => b.label));

  s.bot = (owner) => {
    const by = owner.name, own = (ref) => { const m = all().find((x) => x.id === ref.message); if (!m) throw oops("gone"); if (m.by !== by) throw oops("refused"); return m; };
    const put = (p, msg, nonce) => { const m = { id: id(), by, msg: structuredClone(msg), nonce }; p.messages.push(m); return m; };
    const c = {
      chat, server, me: owner, line: null,
      async connect(l) { c.line = l; s.bots.set(by, c); if (!s.down) l.state("up"); return () => { if (s.bots.get(by) === c) s.bots.delete(by); c.line = null; }; },
      async makeRoom({ name, topic }) { mark(); let r = s.rooms.find((x) => x.topic === topic && !s.dead.has(x.id)); if (!r) { r = { id: `r${s.rooms.length + s.dead.size + s.hidden.size + 1}`, name, topic }; s.rooms.push(r); s.log.push([by, "room"]); } return { room: r.id, url: `https://discord.com/channels/1/${r.id}` }; },
      async roomThere(room, { knew = false } = {}) { mark(); if (s.hidden.has(room) && !knew) throw Object.assign(new Error("This project's channel is deleted or private."), { code: "refused", room: true, unclear: true }); return !s.dead.has(room) && !s.hidden.has(room); },
      async post(room, msg) { open(room); const p = { room, title: msg.title, state: msg.state, messages: [] }; s.posts.push(p); p.id = put(p, msg).id; s.log.push([by, "post", p.id]); return { chat, server, room, thread: p.id, message: p.id }; },
      async edit(ref, msg) { open(ref.room); if (s.refused.has(ref.message)) throw oops("refused"); const m = own(ref); m.msg = structuredClone(msg); if (msg.state) s.posts.find((p) => p.id === ref.thread).state = msg.state; s.log.push([by, "edit", ref.message]); return ref; },
      async say(ref, msg, { nonce } = {}) { open(ref.room); const p = s.posts.find((x) => x.id === ref.thread); if (ref.thread === ref.room) { s.log.push([by, "say", msg.text, ref.room]); return ref; } if (!p) throw oops("gone"); const there = nonce && p.messages.find((m) => m.nonce === nonce), m = there || put(p, msg, nonce); if (!there) s.log.push([by, "say", msg.text]); return { ...ref, message: m.id }; },
      async remove(ref) { open(ref.room); const p = s.posts.find((x) => x.id === ref.thread); p.messages = p.messages.filter((x) => x.id !== ref.message || x.by !== by); s.log.push([by, "remove", ref.message]); },
      async tag(ref, state) { mark(); s.posts.find((p) => p.id === ref.thread).state = state; s.log.push([by, "tag", state]); },
      async find(room, task) { mark(); const p = s.posts.find((x) => x.room === room && x.title.endsWith(`(${task})`)); return p ? { chat, server, room, thread: p.id, message: p.id } : null; },
      async cards(ref) { return new Set(s.posts.find((p) => p.id === ref.thread).messages.slice(1).filter((m) => m.by !== by && m.msg.buttons.length).map((m) => m.by)).size; },
      async missed({ room, threads, after }) { mark(); return s.written.filter((e) => e.to === by && threads.includes(e.event.thread) && e.event.room === room && (!after || Number(e.event.message.slice(1)) > Number(after.slice(1)))).map((e) => e.event); },
      async respond(e, reply) { mark(); (e.raw.reply ??= reply); },
      async finish(e, msg) { mark(); e.raw.finish = msg; if (e.kind === "mention") { const p = s.posts.find((x) => x.id === e.thread); if (p) put(p, { title: "", buttons: [], ...msg }); s.log.push([by, "reply", msg.text]); } },
    };
    return c;
  };
  s.written = [];
  const event = (user, more) => ({ id: id(), chat, server, room: "r1", thread: null, message: null, user: { id: user.id, name: user.name }, bot: user.bot === true, action: "", task: "", extra: "", fields: {}, text: "", title: "", raw: {}, ...more });
  s.send = async (to, e) => { const c = s.bots.get(to.name); if (!c?.line || s.down) return null; await c.line.event(e); return e.raw; };
  s.press = (user, label, thread, { of } = {}) => {
    const m = thread.messages.findLast((x) => (!of || x.by === of.name) && x.msg.buttons.some((b) => b.label === label));
    if (!m) throw new Error(`No button "${label}", there is ${s.buttons(thread).join(", ")}`);
    return s.click(user, { ...m.msg.buttons.find((b) => b.label === label) }, thread, m);
  };
  /** A button that was there a moment ago can still be pressed: keep what buttonOf gave. */
  s.click = (user, b, thread, m) => s.send({ name: m.by }, event(user, { kind: "press", room: thread.room, thread: thread.id, message: m.id, action: b.action, task: b.task, extra: b.extra }));
  s.command = (user, action, text = "", { to = user, thread = null, room = "r1" } = {}) => s.send(to, event(user, { kind: "command", action, room, thread: thread?.id ?? null, text, fields: { text } }));
  s.form = (user, form, fields, { to = user, thread = null } = {}) => s.send(to, event(user, { kind: "form", action: form.action, task: form.task, extra: form.extra, thread: thread?.id ?? null, fields, text: fields.text ?? "" }));
  s.shortcut = (user, text) => s.send(user, event(user, { kind: "message", action: "task", text, fields: { text } }));
  /** Stays there when the bot is away. `lost`: the line was up, but it didn't come through. */
  s.mention = (user, to, text, { thread, at = Date.now(), room = thread?.room ?? "r1", lost = false } = {}) => { const e = event(user, { kind: "mention", thread: thread?.id ?? null, text, at: new Date(at).toISOString(), room }); e.message = e.id; s.written.push({ to: to.name, event: e }); if (lost) { s.bots.get(to.name).line.again({ id: e.message, thread: e.thread }); return null; } return s.send(to, e); };
  s.outage = () => { s.down = true; for (const c of s.bots.values()) c.line?.state("down"); };
  s.back = () => { s.down = false; for (const c of s.bots.values()) c.line?.state("up"); };
  return s;
}
