// One person's bot in a chat: keeps what it wrote there true, tells what its MnM did, and does what its owner, or whom they approved, asks for.
// It doesn't know which chat it is. The repository is the truth: with the chat or this computer off nothing is lost, and what was missed is caught up with once.
import crypto from "node:crypto";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { scrub } from "../basics/scrub.mjs";
import { save as write } from "../tasks/refs.mjs";
import { answer, ask, expired, ID, line, link, merged, over, posting, sendBack, spec, stop, take, TaskError, waitingOn } from "../tasks/task.mjs";
import { board, card, checkNews, forms, HELP, lateNews, news, plain, questionFor, said, show } from "./post.mjs";

const MIN = 60000, HOUR = 60 * MIN;
/** New messages in an hour about one task. Changing one doesn't count. */
export const TALK = 20;
/** Cards of other bots under one task. More would hide what is said, and /mnm take works without one. */
export const CARDS = 5;
const RECENT = 10 * MIN, HANDLED = 500, TRIES = 3; // older than RECENT when this bot starts for the first time is no news
const LOOK = 5 * MIN; // between two looks whether the room is still there
const PATIENCE = 2 * MIN; // before another bot makes the post that the poster's didn't
/** Only the owner: these run other people's code here, or put it into the project. */
const OWNER = ["approve", "back", "check"];
const ACTIONS = ["tasks", "task", "take", "stop", "ask", "answer", "approve", "back", "check", "status", "help"];

const iso = (ms) => new Date(ms).toISOString(), nap = (ms) => new Promise((r) => setTimeout(r, ms));
const now_ = (x) => (typeof x === "function" ? x() : x);
const code = (x) => crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
const keyOf = (e) => code([e.at, e.by.id, e.what]).slice(0, 10);
const isMention = (e) => e.kind === "mention";

/** What went wrong, as one sentence for a person: never a stack, a path or git's own words. */
export function sentence(e, root) {
  const text = String(e?.message ?? "").split("\n")[0].trim(), raw = !text || !(e instanceof Error) || !["Error", "TaskError"].includes(e.constructor.name) || /\b(fatal|error|TypeError):|\bE[A-Z]{4,}\b|\bat \S+:\d+|\brefs\/|Command failed|\.mjs\b/.test(text);
  return raw ? "That didn't work on the computer of this MnM. Try again in a minute. If it stays like this, look in the MnM panel." : plain(scrub(text, root), 300);
}

const fileOf = (chat) => path.join(home(), "tasks", "chats", `${`${chat.chat}_${chat.server}`.replace(/\W/g, "_")}.json`);
const WHERE = { discord: "Discord", slack: "Slack" };
const elsewhere = (r) => `This project's tasks are in ${WHERE[r.chat]} already${r.serverName ? `, in ${plain(r.serverName, 60)}` : ""}. Connect your bot to that one.`;
/**
 * The project's room in the chat, made once whoever comes first: { room, url, note? }. Who makes it says so in the repository before, and the others wait for it. If that one
 * never comes back they go on themselves, and makeRoom finds what is there already by its marker. A room that was deleted is made anew in the same way.
 * `knew`: the room this computer was in before, if the caller knows it. Slack can't tell a deleted channel from a private one, so nobody else may call it gone.
 * `fit(chat)`: how a new room looks, so that it goes with what is there (fitin.mjs).
 * `patience`: how long to wait for somebody else, in ms. `move`: the person said that the tasks go to this chat now, though they are in another.
 */
export async function ensureRoom(root, me, chat, { refs, knew = readJson(fileOf(chat))?.rooms?.[root], serverName = "", name = path.basename(root), patience = 4 * MIN, every = 2000, move = false, now = Date.now, fit } = {}) {
  const end = now() + patience;
  for (let dead = null; ;) {
    let wait = null, was = null;
    const got = await refs.changeRoom(root, (r) => {
      wait = null; was = r;
      const here = !r || (r.chat === chat.chat && r.server === chat.server);
      if (!here && !move) throw new Error(elsewhere(r));
      if (here && r?.room && r.room !== dead) return r;
      if (here && r?.making && r.making.by.id !== me.id && Date.parse(r.making.until) > now()) { wait = r.making; return r; }
      return { v: 1, chat: chat.chat, server: chat.server, serverName, room: null, url: "", bots: here ? r?.bots ?? [] : [], making: { by: me, until: iso(now() + 3 * MIN) } };
    });
    if (got?.room) {
      const there = !chat.roomThere || await chat.roomThere(got.room, { knew: got.room === knew }).catch((e) => { if (e.unclear && move) return false; throw e; });
      if (there) return { room: got.room, url: got.url };
      dead = got.room; continue; // only when the chat says for sure that it is gone
    }
    if (wait) {
      if (now() >= end) throw new Error(`${plain(wait.by.name, 40)}'s MnM is making the channel right now. Try again in a few minutes.`);
      await nap(every); continue;
    }
    try {
      const marker = await refs.marker(root), style = await fit?.(chat).catch(() => null), made = await chat.makeRoom({ name: `mnm-${name}`, style, topic: `${style?.about || "Tasks that everybody's MnM shares. MnM keeps this up to date from the repository."}\nmnm:${marker}`, marker });
      const r = await refs.changeRoom(root, (x) => (x?.room ? x : { ...x, v: 1, chat: chat.chat, server: chat.server, serverName, room: made.room, url: made.url ?? "", tags: made.tags, making: null }));
      return { room: r.room, url: r.url, ...(made.note && { note: made.note }) };
    } catch (e) {
      const before = was?.room ? was : null; // the next one needn't wait, and nothing is forgotten
      await refs.changeRoom(root, (r) => (r && !r.room && r.making?.by.id === me.id ? before : r)).catch(() => {});
      throw e;
    }
  }
}

const ticking = new WeakMap(); // one worker, though several chats have a bot each
const once = (worker, o) => { if (!ticking.has(worker)) ticking.set(worker, Promise.resolve().then(() => worker.tick(o)).catch(() => []).finally(() => ticking.delete(worker))); return ticking.get(worker); };

/**
 * `entry`: this bot in chat.json, { me: its owner's account, people }. `projects`: { "<folder>": { chat, server, room } }. Either can be a function that gives it as it is
 * now, so that a new project or an approved person counts at once. `tasks`: { refs, handin, worker } from tasks/. `soon`: ms after a click until all is looked at again.
 */
export async function startBot({ entry, projects, chat, tasks: { refs, handin, worker }, t3, fit, every = 30000, soon: delay = 1000, now = Date.now }) {
  const file = fileOf(chat);
  /**
   * What this bot must not forget. handled: ids of events. after: by room, the last message that was caught up with. tasks, by id: post (a first message of ours), foreign (one that isn't), shown;
   * on: the first message all this is about; card, cardShown, cards; told, late, toldCheck, tagged: news that is out; times: when we spoke; spec: what the work was and since when; check, tries; seen, lost, made, gone, again.
   * rooms, by project: the one this bot was in. begun: orders that were started, so that one cut off by a crash isn't lost in silence.
   */
  const memory = { start: iso(now() - RECENT), handled: [], after: {}, begun: {}, rooms: {}, tasks: {}, ...readJson(file) }, cutOff = new Map(Object.entries(memory.begun));
  const cache = new Map(), bots = new Map(), trouble = new Map(), stuck = new Map(), live = new Map(), doubt = new Set(), looked = new Map(), told = new Map(), checking = new Set(), caught = new Set(), noTags = new Set(), again = [], doing = new Map();
  const started = now();
  let up = false, closed = false, refused = "", rest = 0, kept = "", queue = Promise.resolve(), timer, early, close;

  const of = (id) => (memory.tasks[id] ??= {});
  function save() {
    const text = JSON.stringify(memory);
    if (text === kept) return;
    try { write(file, memory); kept = text; } catch { /* tried again with the next change */ }
  }
  const rooms = () => Object.entries(now_(projects) ?? {}).filter(([, p]) => p?.room && p.chat === chat.chat && (!p.server || p.server === chat.server)).map(([root, p]) => [root, { ...p, room: live.get(root) ?? p.room }]);
  const cleaner = (root) => (s) => scrub(s, root);
  const facts = (root, { task: t, since }) => ({ agreed: spec(t), ranOut: expired(t, now(), since), check: checking.has(t.id) ? { running: true } : of(t.id).check ?? null, clean: cleaner(root) });
  /** Only the bot that wrote a message can change it. After its memory is lost, trying tells. */
  const isOurs = (t, m, who) => !!t.post && (m.post ? m.post.message === t.post.message : t.by.id === who.id && m.foreign !== t.post.message);

  // ---- what stands in the chat

  async function put(m, key, ref, msg) {
    const c = code(msg);
    if (m[key] === c) return;
    await chat.edit(ref, msg);
    m[key] = c; save();
  }
  /** Null when enough was said this hour. `nonce`: the same for the same thing, so that a chat that knows it drops the second. */
  async function talk(m, ref, msg, nonce) {
    m.times = (m.times ?? []).filter((x) => x > now() - HOUR);
    if (m.times.length >= TALK) return null;
    const at = now();
    m.times.push(at);
    try { return await chat.say(ref, msg, { nonce }); } catch (e) { m.times.splice(m.times.lastIndexOf(at), 1); throw e; }
  }

  /** Makes the first message, or says that somebody else does. It is written in the repository before, and looked for in the chat, so there is one. */
  async function makePost(root, p, row, m, who, instead) {
    let t = row.task;
    if (waiting(`new ${p.room}`)) return t;
    try { return await makeOne(root, p, { ...row, task: t }, m, who, instead); } catch (e) { e.making = true; throw e; }
  }
  async function makeOne(root, p, row, m, who, instead) {
    let t = row.task;
    if (!m.made) {
      try { t = await refs.change(root, t.id, (x) => posting(x, who, { instead }, now())); } catch (e) { if (e instanceof TaskError) return t; throw e; }
      const there = await chat.find?.(p.room, t.id);
      if (!there) { const msg = show(t, { ...facts(root, { ...row, task: t }), own: t.by.id === who.id }); m.made = m.post = await chat.post(p.room, msg); m.shown = code(msg); }
      else m.made = there;
      save();
    }
    const made = m.made;
    t = await refs.change(root, t.id, (x) => link(x, who, made, { instead }));
    delete m.made; save();
    return t;
  }

  /** Whether the news about what `id` did is ours to tell: our own, or of somebody whose MnM has no bot. Everybody comes to the same result, so it is told once. */
  function ours(root, t, m, who, id) {
    if (id === who.id) return true;
    const all = bots.get(root);
    if (!all || all.includes(id)) return false;
    return all.includes(t.by.id) ? t.by.id === who.id : isOurs(t, m, who);
  }

  async function keep(root, p, row, who) {
    const m = of(row.task.id), poster = row.task.by.id === who.id, clean = cleaner(root);
    let t = row.task;
    if (m.gone && m.gone === t.post?.message) {
      if (m.again || over(t) || !poster) return;
      t = row.task = await makePost(root, p, row, m, who, true);
      if (t.post.message !== m.gone) m.again = true; // deleted once can be a slip, twice is meant
    }
    const there = () => t.post?.room === p.room && t.post.chat === chat.chat;
    // None yet, or in a room that is no longer the project's.
    if (!there()) {
      if (t.post) m.lost ??= now();
      if (over(t) || (!poster && now() - (t.post ? m.lost : m.seen) < PATIENCE)) return;
      t = row.task = await makePost(root, p, row, m, who, !!t.post);
      if (!there()) return;
    }
    if (m.on !== t.post.message) { // what we knew was about another one
      if (m.on) for (const k of ["card", "cardShown", "tagged", "foreign", "gone", "made", "lost", ...(m.post?.message === t.post.message ? [] : ["post", "shown"])]) delete m[k];
      m.on = t.post.message;
    }
    const f = facts(root, row), latest = t.log.at(-1);
    if (isOurs(t, m, who) && (m.shown || !over(t))) {
      try { await put(m, "shown", t.post, show(t, { ...f, own: poster })); } catch (e) { if (e.code !== "refused" || e.room || m.post) throw e; m.foreign = t.post.message; }
    }
    if (!poster || !isOurs(t, m, who)) { // the buttons of a first message are always the poster's
      if (!isOurs(t, m, who) && latest?.by.id === who.id && m.tagged !== keyOf(latest)) { try { await chat.tag?.(t.post, t.state); } catch (e) { if (e.code !== "refused" || e.room) throw e; } m.tagged = keyOf(latest); }
      const msg = card(t, who, f);
      if (m.card && !msg) { await chat.remove(m.card); delete m.card; delete m.cardShown; m.cards = (m.cards ?? 0) + 1; save(); }
      else if (msg) {
        // One that is gone gets a successor, but is only forgotten when that is there: in a room that was put away for a while everything looks gone.
        let old = 0;
        if (m.card) try { await put(m, "cardShown", m.card, msg); } catch (e) { if (e.code !== "gone") throw e; old = 1; }
        // Whoever has the work or posted the task always gets a card, for the questions. Only offers to take it are limited.
        if ((!m.card || old) && (poster || t.claim?.by.id === who.id || !chat.cards || await chat.cards(t.post) < CARDS)) {
          const n = (m.cards ?? 0) + old, ref = await talk(m, t.post, msg, code([t.id, who.id, "card", n]));
          if (ref) { m.card = ref; m.cards = n; m.cardShown = code(msg); save(); }
        }
      }
    }
    await tell(root, t, row, m, who, clean);
  }

  async function tell(root, t, row, m, who, clean) {
    const there = new Set(t.log.map(keyOf));
    m.told = (m.told ?? []).filter((k) => there.has(k));
    for (const e of t.log) {
      const k = keyOf(e);
      if (m.told.includes(k) || e.at < memory.start || !ours(root, t, m, who, e.by.id)) continue;
      const msg = news(t, e, clean);
      if (msg && !await talk(m, t.post, msg, k)) return;
      m.told.push(k); save();
    }
    const c = m.check;
    if (t.by.id === who.id && t.state === "handed" && c?.commit === t.result.commit && !checking.has(t.id)) {
      const k = `${c.commit}${c.ok}`;
      if (m.toldCheck !== k && await talk(m, t.post, checkNews(t, c, clean), code([t.id, k]))) { m.toldCheck = k; save(); }
    }
    if (t.claim && m.late !== t.claim.n && expired(t, now(), row.since) && ours(root, t, m, who, t.by.id) && await talk(m, t.post, lateNews(t, clean), code([t.id, "late", t.claim.n]))) { m.late = t.claim.n; save(); }
  }

  // ---- somebody's finished work

  const outcome = (root, r) => ({ at: now(), commit: r.commit, merge: r.merge, ok: r.ok === true, files: r.files?.length ?? 0, text: r.ok ? "" : line(scrub(String(r.text ?? "").split("\n")[0], root), 300), odd: (r.odd ?? []).slice(0, 5).map((x) => line(scrub(x, root), 120)) });
  /** Runs it here, one at a time, beside everything else. */
  function check(root, t) {
    if (checking.has(t.id)) return;
    checking.add(t.id);
    const m = of(t.id), commit = t.result.commit;
    if (m.tries?.commit !== commit) m.tries = { commit, n: 0 };
    queue = queue.then(async () => {
      if (closed) return;
      try {
        m.check = outcome(root, await handin.check(root, t.id));
      } catch (e) { // a refusal stays one; a network that is away comes back
        if (++m.tries.n >= TRIES || (e instanceof TaskError && e.code !== "down")) m.check = { at: now(), commit, ok: false, files: 0, text: sentence(e, root), odd: [] };
      }
    }).catch(() => {}).finally(() => { checking.delete(t.id); save(); soon(); });
  }

  // ---- again and again

  /** The bots of this project, by whose MnM they are. Ours writes itself in. The room came with the tasks, so this asks nobody. */
  async function present(root, who) {
    let r = await refs.room(root, { fetch: false });
    if (r?.room && r.chat === chat.chat && r.server === chat.server && r.bots && !r.bots.includes(who.id)) r = await refs.changeRoom(root, (x) => (!x || x.bots?.includes(who.id) ? x : { ...x, bots: [...(x.bots ?? []), who.id] }));
    if (r?.room && !r.tags && chat.idsOf && r.chat === chat.chat && r.server === chat.server && !noTags.has(r.room)) {
      noTags.add(r.room); // asked once
      const tags = await chat.idsOf(r.room).catch(() => null);
      if (tags && Object.keys(tags).length) r = await refs.changeRoom(root, (x) => (x?.room === r.room && !x.tags ? { ...x, tags } : x));
    }
    bots.set(root, r?.bots ?? null);
    chat.know?.(r?.room, r?.tags);
    return r;
  }

  const waiting = (key) => now() < (stuck.get(key)?.until ?? 0);
  /** What a failure stops: with the line or the speed of the chat everything, else only the task or the room it is about. Why is kept for the panel until it works again. */
  function hold(e, root, key) {
    if (["down", "busy"].includes(e.code) && !(e instanceof TaskError)) rest = now() + MIN; // state("up") ends it sooner
    else stuck.set(e.room ? root : key, { root, until: now() + MIN, why: sentence(e, root) });
  }
  /** After a round that got through: trouble that is over by its time and didn't come again is over. */
  function settled(root, all = false) { for (const [k, x] of stuck) if (x.root === root && (all || now() >= x.until)) stuck.delete(k); }
  /** Something isn't there: the room, only this post, or nothing is missing and the chat just doesn't let us, as in a channel that was put away for a while. */
  async function whatIsGone(e, root, room, t) {
    if (!chat.roomThere) return hold(e, root, t.id);
    if (e.room || !await chat.roomThere(room, { knew: true })) { doubt.add(root); return soon(); }
    if (!t.post || e.making) return hold(e, root, e.making ? `new ${room}` : t.id);
    const there = await chat.find?.(room, t.id);
    if (there?.message === t.post.message) hold(e, root, t.id); else { of(t.id).gone = t.post.message; soon(); }
  }
  /**
   * Orders that a crash cut off. Nobody knows how far they came, so they aren't done again, but whoever gave them hears of it, once: in the task's thread, or else where they
   * wrote it. What belongs to no project is for whichever comes first. After a day nobody waits for that any more.
   */
  async function owned(root, room) {
    for (const [id, b] of cutOff) {
      const row = inCache(b.task), whose = row?.root ?? rooms().find(([, p]) => p.room === b.room)?.[0];
      if (whose ? whose !== root : b.task && rooms().some(([r]) => !cache.has(r))) continue;
      const place = row?.task.post && !b.thread ? row.task.post : { room: b.room ?? room, thread: b.thread ?? b.room };
      if (place.thread && now() - (b.at ?? started) < 24 * HOUR) try {
        await chat.say({ chat: chat.chat, server: chat.server, room: place.room, thread: place.thread, message: place.thread }, said(`${plain(b.name, 40)}: I was interrupted. Look at the task, and ask again if it isn't done.`), { nonce: code([id, "cut"]) });
      } catch (e) { if (["down", "busy"].includes(e.code)) throw e; } // else there is no way to tell them
      cutOff.delete(id); delete memory.begun[id]; save();
    }
  }

  async function round() {
    if (closed) return;
    await once(worker, { t3, now: now() });
    const who = await refs.me();
    for (const [root, set] of rooms()) {
      let rows, r, p = set;
      try {
        rows = await refs.all(root);
        r = await present(root, who);
        trouble.delete(root);
      } catch (e) { trouble.set(root, sentence(e, root)); if (!rows) continue; }
      cache.set(root, rows);
      for (const { task: t } of rows) {
        const m = of(t.id), s = spec(t);
        m.seen ??= now();
        if (m.spec?.s !== s) m.spec = { s, at: m.spec ? now() : 0 };
        if (t.state === "handed" && t.by.id === who.id && m.check?.commit !== t.result.commit) {
          const c = handin.lastCheck(t.id); // auto.mjs or a command may have done it
          if (c?.commit === t.result.commit) m.check = outcome(root, c); else if (handin.trusts(t)) check(root, t);
        }
      }
      const away = () => closed || !up || now() < rest;
      if (r && (r.chat !== chat.chat || r.server !== chat.server)) { trouble.set(root, elsewhere(r)); settled(root, true); continue; }
      if (r?.room) { live.set(root, r.room); p = { ...p, room: r.room }; } // somebody may have made a new one
      if (away() || waiting(root)) continue;
      stuck.delete(root);
      // A deleted room says nothing by itself, and without news nobody would notice.
      if (doubt.has(root) || (chat.roomThere && now() - (looked.get(root) ?? 0) >= LOOK)) {
        const knew = memory.rooms[root] === p.room || now_(projects)[root]?.room === p.room ? p.room : null;
        try {
          if (!await chat.roomThere(p.room, { knew: !!knew })) { const made = await ensureRoom(root, who, chat, { refs, knew, serverName: r?.serverName, patience: 0, now, ...(fit && { fit: (c) => fit(c, { root }) }) }); live.set(root, made.room); p = { ...p, room: made.room }; }
          doubt.delete(root); looked.set(root, now()); memory.rooms[root] = p.room;
        } catch (e) { hold(e, root, root); continue; }
      }
      if (cutOff.size) try { await owned(root, p.room); } catch (e) { hold(e, root, root); continue; }
      // First what people asked for while we were off, then everything as it is after that.
      if (!caught.has(root) && !waiting(`missed ${root}`)) {
        const day = iso(now() - 24 * HOUR);
        caught.add(root);
        for (const { task: t } of rows) delete of(t.id).gone; // it may be there again
        try {
          const threads = rows.filter(({ task: t }) => t.post?.room === p.room && (!over(t) || (t.log.at(-1)?.at ?? t.at) > day)).map((x) => x.task.post.thread);
          const lost = again.splice(0); // the line was up, but these didn't come through: so everything of the last day, as what was done already is known
          try {
            for (const e of await chat.missed?.({ room: p.room, threads: [...new Set([...threads, ...lost.map((x) => x.thread).filter(Boolean)])], after: lost.length ? null : memory.after[p.room] ?? null }) ?? []) {
              await handle(e);
              if (e.message) memory.after[p.room] = e.message;
            }
          } catch (e) { again.push(...lost); throw e; }
          stuck.delete(`missed ${root}`);
          rows = await refs.all(root, { fetch: false });
          cache.set(root, rows);
        } catch (e) { caught.delete(root); hold(e, root, `missed ${root}`); if (e.code === "gone" && chat.roomThere) doubt.add(root); }
      }
      for (const row of rows) {
        const id = row.task.id;
        if (away() || doubt.has(root)) break;
        if (waiting(root)) break;
        if (waiting(id)) continue;
        try { await keep(root, p, row, who); stuck.delete(id); if (row.task.post?.room === p.room) stuck.delete(`new ${p.room}`); } catch (e) {
          try { if (e.code === "gone") await whatIsGone(e, root, p.room, row.task); else hold(e, root, e.making && e.code === "refused" ? `new ${p.room}` : id); } catch (x) { hold(x, root, id); }
        }
      }
      if (!away() && !waiting(root) && !doubt.has(root)) settled(root);
    }
    save();
  }

  let running = Promise.resolve(), next = null;
  /** Never two at once. Who asks while one is going on gets the one after it, which sees everything up to now. */
  const tick = () => (next ??= running.then(() => { next = null; return (running = round().catch(() => {})); }));
  function soon() { if (closed || delay === null) return; clearTimeout(early); early = setTimeout(tick, delay); early.unref?.(); }

  // ---- what somebody asks for

  const inCache = (id) => [...cache].flatMap(([root, rows]) => rows.filter((r) => r.task.id === id).map((r) => ({ root, ...r })))[0];
  const inThread = (e) => (e.thread ? [...cache].flatMap(([root, rows]) => rows.filter((r) => r.task.post?.thread === e.thread).map((r) => ({ root, ...r })))[0] : null);
  function rootFor(e) {
    const all = rooms(), root = all.find(([, p]) => p.room === e.room)?.[0] ?? (e.task ? inCache(e.task)?.root : null) ?? inThread(e)?.root ?? (all.length === 1 ? all[0][0] : null);
    if (!root) throw new Error("Use this in the channel of a project, so that MnM knows which one you mean.");
    return root;
  }
  /** What stands behind the first word of a command or a mention. */
  const wordsOf = (e) => (e.kind === "command" || isMention(e) ? String(e.fields?.text ?? e.text ?? "").trim() : "");
  /** From what is known already, without git: which task a command means, and what else it says. */
  function guess(e) {
    const text = wordsOf(e), first = text.split(/\s+/)[0] ?? "", id = first.toLowerCase(), after = text.slice(first.length).trim(), here = inThread(e);
    if (e.task) return { id: e.task, text: "" };
    if (inCache(id) || (ID.test(id) && !e.thread)) return { id, text: after };
    return { id: here?.task.id ?? "", text, maybe: ID.test(id) ? { id, text: after } : null };
  }
  async function find(root, e) {
    let g = guess(e), row = null;
    if (g.maybe) try { row = await refs.read(root, g.maybe.id); g = g.maybe; } catch (x) { if (x.code !== "none") throw x; } // a word of six letters, not a task
    if (!g.id && e.thread) { cache.set(root, await refs.all(root)); g.id = inThread(e)?.task.id ?? ""; }
    if (!g.id) throw new Error(`Say which task you mean, with the code at the end of its title. ${command()} tasks lists them all.`);
    return { ...(row ?? await refs.read(root, g.id)), text: g.text };
  }

  /** The form to open at once, or null when nothing more has to be asked. A mention can't open one. */
  function formFor(e, owner) {
    if (e.kind === "form" || isMention(e)) return null;
    if (e.action === "task") {
      if (e.kind === "message") return forms.task({ title: e.title || line(e.text ?? "", 100), text: e.text ?? "", check: owner });
      return wordsOf(e) ? null : forms.task({ check: owner });
    }
    if (e.action === "back") return e.kind === "press" ? forms.back(e.task, e.extra) : null;
    if (!["ask", "answer"].includes(e.action) || /\.\d$/.test(e.extra ?? "")) return null;
    const has = guess(e);
    return !has.text && (has.id || e.thread) ? forms[e.action](has.id, e.extra ?? "") : null;
  }

  const timeOf = (e) => { const at = isMention(e) ? new Date(e.at ?? now()).getTime() : now(); return Number.isFinite(at) ? at : now(); };
  /** What somebody says yes to who presses no button: the work as it was when they wrote. Changed since then? Then this fits nothing, and task.mjs refuses. */
  function agreedTo(t, e) {
    if (e.extra) return e.extra;
    const was = of(t.id).spec, s = spec(t), at = timeOf(e);
    return (was && (was.s !== s || was.at > at)) || t.log.some((x) => x.what === "sent back" && Date.parse(x.at) > at) ? "changed" : s;
  }
  /** The whole commit for the start of it that was on the button. Something else when other work came in meanwhile, which is then refused. */
  const commitOf = (t, e) => (t.result?.commit.startsWith(e.extra) ? t.result.commit : e.extra || "none");
  const name = () => plain(scrub(now_(entry).me.name), 40);

  const acts = {
    async tasks({ root }) {
      const rows = await refs.all(root);
      cache.set(root, rows);
      return board(rows.filter((r) => !over(r.task)).map((r) => ({ task: r.task, waits: waitingOn(r.task, now(), r.since), ranOut: expired(r.task, now(), r.since) })), cleaner(root), command());
    },
    async status({ root, e, who }) {
      if (inThread(e) || wordsOf(e)) {
        const row = await find(root, e), { title, text } = show(row.task, facts(root, row)), b = card(row.task, who, facts(root, row))?.buttons ?? [];
        return { text: `${title}\n${text}`, ...(!isMention(e) && { buttons: b }) };
      }
      const rows = await refs.all(root), n = rows.filter((r) => !over(r.task)).length, on = rows.filter((r) => r.task.claim?.by.id === who.id).length;
      return `${name()}'s MnM is here. ${n} task${n === 1 ? " is" : "s are"} open in this project, and it is working on ${on || "none"} of them.${trouble.has(root) ? ` Last trouble: ${trouble.get(root)}` : ""}`;
    },
    async task({ root, e, owner }) {
      const f = e.kind === "form" ? e.fields ?? {} : { title: wordsOf(e) }, checks = line(f.check ?? "", 501);
      if (checks && !owner) throw new Error(`Only ${name()} can say which command runs on their computer. Leave that empty.`);
      const t = await refs.create(root, { title: f.title ?? "", goal: f.text ?? "", files: String(f.files ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean), check: checks });
      return `Posted as ${t.id}. It shows up here in a moment.`;
    },
    async take({ root, e, who }) {
      const { task: t, since } = await find(root, e), agreed = agreedTo(t, e);
      take(t, who, { agreed, since }, now()); // says who has it, or that it was changed
      await worker.give(root, t.id, { agreed, t3 });
      return `${name()}'s MnM is working on it now. You will see here when it has a question or is done.`;
    },
    async stop({ root, e, who }) {
      const { task: t, text } = await find(root, e);
      if (t.by.id !== who.id && t.claim?.by.id === who.id) { await worker.halt(root, t.id, text || "Stopped by its owner", { t3 }); return "Given back. The task is free for others, and what was done so far stays on its branch."; }
      await refs.change(root, t.id, (x) => stop(x, who, { why: text }, now()));
      return "Stopped. Nobody works on this any more.";
    },
    async ask({ root, e, who, owner }) {
      const { task: t, text } = await find(root, e), words = String(e.kind === "form" ? e.fields?.text ?? "" : text);
      if (!words.trim()) throw new Error("Say what you want to know.");
      await refs.change(root, t.id, (x) => ask(x, who, { text: owner ? words : `${line(e.user.name, 40)}: ${words}` }, now()));
      return "Asked. The answer shows up in the task.";
    },
    async answer({ root, e, who }) {
      const { task: t, text } = await find(root, e), [id, i] = (e.extra ?? "").split("."), q = id ? t.asks.find((x) => x.id === id) : questionFor(t, who.id) ?? t.asks.find((x) => !x.answer);
      const words = i !== undefined ? q?.choices[Number(i)] ?? "" : e.kind === "form" ? e.fields?.text ?? "" : text, change = (x) => answer(x, who, { id: q?.id ?? id, text: words }, now());
      change(t); // says it when there is nothing to answer
      if (q.role && q.by.id === who.id && t.claim?.by.id === who.id) await worker.answerRun(root, t.id, q.id, words, { t3 }); // our own run asked
      else await refs.change(root, t.id, change);
      return "Answered. The work goes on with that.";
    },
    async check({ root, e, who }) {
      const { task: t } = await find(root, e);
      merged(t, who, { commit: commitOf(t, e) }, now()); // only the poster, only the work that was shown
      if (!e.extra && !handin.trusts(t)) throw new Error("Checking runs this work on your computer, so look at it first and then press Check it in its post."); // typed words don't say which work was meant
      handin.trust(t); // the very work whose button this was
      delete of(t.id).check; delete of(t.id).tries;
      check(root, t);
      return "It is being checked now. The task shows how it went. Your yes is for this work alone.";
    },
    async approve({ root, e, who }) {
      const { task: t } = await find(root, e), commit = commitOf(t, { extra: e.extra ?? "" }), c = of(t.id).check;
      merged(t, who, { commit }, now());
      if (checking.has(t.id) || !c?.ok || c.commit !== commit) throw new Error("This work hasn't passed its check yet, so it can't be approved.");
      if (!e.extra && c.at > timeOf(e)) throw new Error("This work was checked after you wrote that. Look at it, then approve it.");
      try { await handin.approve(root, t.id, { commit, merge: c.merge }); } catch (x) {
        const last = handin.lastCheck(t.id); // the project may have changed meanwhile, so that it was checked again
        if (last?.commit === commit && last.merge !== c.merge) of(t.id).check = outcome(root, last);
        throw x;
      }
      return "Approved. The work is in the project now.";
    },
    async back({ root, e, who }) {
      const { task: t } = await find(root, e), why = String(e.fields?.text ?? ""), commit = commitOf(t, e);
      await refs.change(root, t.id, (x) => sendBack(x, who, { why, commit }, now()));
      return "Sent back. Whoever takes it next goes on from that work.";
    },
  };

  /** In Slack everybody has a command of their own name. Where it isn't known, a mention does the same. */
  const command = () => chat.command ?? (chat.chat === "discord" ? "/mnm" : `@${now_(entry).bot?.name ?? "this bot"}`);
  const quiet = async (f) => { try { await f(); } catch { /* the chat is away: what was asked for is done anyway */ } };
  /** The last word on an event. To a mention that is a message everybody sees, so it counts as one. */
  async function finish(e, msg) {
    const here = isMention(e) && inThread(e);
    if (here) { const m = of(here.task.id); m.times = (m.times ?? []).filter((x) => x > now() - HOUR); if (m.times.length >= TALK) return; m.times.push(now()); save(); }
    await quiet(() => chat.finish(e, msg));
  }
  const reply = (e, text) => (isMention(e) ? finish(e, { text }) : quiet(() => chat.respond(e, { text })));

  async function handle(event) {
    let e = event;
    if (closed || !e || e.bot !== false || !e.user?.id || !e.id || memory.handled.includes(e.id)) return;
    memory.handled = [...memory.handled, e.id].slice(-HANDLED); save(); // before anything is done, so a crash can't do it twice
    if (isMention(e) && !ACTIONS.includes(e.action)) { const [, what = "", more = ""] = /^\s*\/?(?:mnm\s+)?([a-z]*)\W?\s*([\s\S]*)$/i.exec(e.text ?? "") ?? []; e = { ...e, action: what.toLowerCase(), task: "", extra: "", fields: { text: more }, text: more }; }
    const { me: boss, people = [] } = now_(entry), owner = e.user.id === boss.id;
    if (!owner && !people.some((p) => p.id === e.user.id)) {
      if (isMention(e)) { if (now() - (told.get(e.user.id) ?? -HOUR) < HOUR) return; told.set(e.user.id, now()); } // said where all see it, so not each time
      return reply(e, `This is ${name()}'s MnM. It only does what ${name()} and people they approved ask for. To use yours, connect your own bot in the MnM panel on your computer.`);
    }
    if (e.role && !String(e.text ?? "").trim()) return finish(e, { text: "Pick the bot itself in the @ list, not the role with the same name." });
    if (e.action === "help" || !ACTIONS.includes(e.action)) return reply(e, HELP(command()));
    if (OWNER.includes(e.action) && !owner) return reply(e, `Only ${name()} can do that.`);
    const form = formFor(e, owner);
    if (form) return quiet(() => chat.respond(e, { form }));
    // Pressing twice does it once. What makes something new is kept in mind a while longer.
    const key = JSON.stringify([e.action, e.task, e.extra, e.thread, e.fields, wordsOf(e)]), looks = ["tasks", "status"].includes(e.action);
    for (const [k, at] of doing) if (at !== true && at < now()) doing.delete(k);
    if (doing.has(key) && !looks) return reply(e, doing.get(key) === true ? "MnM is on it already." : "MnM did that already.");
    doing.set(key, true);
    // "gone": whoever pressed this was told already that it failed, or another computer with the same bot answered. Doing it now, unseen, would be wrong or twice.
    if (!isMention(e)) try { await chat.respond(e, { wait: true }); } catch (x) { if (x.code === "gone") { doing.delete(key); return; } }
    if (!looks) { memory.begun[e.id] = { at: now(), room: e.room, thread: e.thread ?? null, task: e.task || guess(e).id, name: e.user.name, mention: isMention(e) }; save(); }
    let out, ok = true, root;
    try { root = rootFor(e); out = await acts[e.action]({ root, e, owner, who: await refs.me() }); } catch (x) { ok = false; out = sentence(x, root); }
    if (ok && !looks && e.kind !== "press") doing.set(key, now() + MIN); else doing.delete(key);
    save();
    await finish(e, typeof out === "string" ? { text: out } : out);
    delete memory.begun[e.id]; save();
    if (!looks) soon();
  }

  const loop = () => { if (closed) return; timer = setTimeout(() => tick().then(loop), every); timer.unref?.(); };
  try { close = await chat.connect({ event: handle, again(x) { again.push(x); caught.clear(); soon(); }, state(s, why) { const was = up; up = s === "up"; refused = s === "refused" ? sentence(new Error(why ?? "")) : ""; if (up && !was) { rest = 0; caught.clear(); looked.clear(); soon(); } } }); } catch { up = false; }
  loop();
  return {
    tick, handle,
    /** What doesn't work, by project, in a sentence each: { "<folder>": why }. A project without trouble isn't in it. */
    troubles: () => Object.fromEntries(rooms().flatMap(([root]) => { const why = trouble.get(root) || refused || [...stuck.values()].find((x) => x.root === root)?.why; return why ? [[root, why]] : []; })),
    /** Ends when no check is going on. */
    async idle() { let q; do { q = queue; await q; } while (q !== queue); },
    async stop() { closed = true; clearTimeout(timer); clearTimeout(early); await quiet(() => close?.()); await running; save(); },
  };
}
