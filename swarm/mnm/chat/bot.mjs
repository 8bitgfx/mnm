// One person's bot in a chat: keeps what it wrote there true, tells what its MnM did, and does what its owner, or whom they approved, asks for.
// It doesn't know which chat it is. The repository is the truth: with the chat or this computer off nothing is lost, and what was missed is caught up with once.
import crypto from "node:crypto";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { scrub } from "../basics/scrub.mjs";
import { save as write } from "../tasks/refs.mjs";
import { answer, ask, expired, ID, line, link, merged, over, posting, sendBack, spec, stop, take, TaskError, waitingOn } from "../tasks/task.mjs";
import { board, card, checkNews, forms, HELP, lateNews, news, plain, questionFor, show } from "./post.mjs";

const MIN = 60000, HOUR = 60 * MIN;
/** New messages in an hour about one task. Changing one doesn't count. */
export const TALK = 20;
/** Cards of other bots under one task. More would hide what is said, and /mnm take works without one. */
export const CARDS = 5;
const RECENT = 10 * MIN, HANDLED = 500, TRIES = 3; // older than RECENT when this bot starts for the first time is no news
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

/**
 * The project's room in the chat, made once whoever comes first: { room, url, note? }. Who makes it says so in the repository before, and the others wait for it. If that one
 * never comes back they go on themselves, and makeRoom finds what is there already by its marker. `patience`: how long to wait for somebody else, in ms.
 */
export async function ensureRoom(root, me, chat, { refs, serverName = "", name = path.basename(root), patience = 4 * MIN, every = 2000, now = Date.now } = {}) {
  const end = now() + patience;
  for (;;) {
    let wait = null;
    const got = await refs.changeRoom(root, (r) => {
      wait = null;
      if (r && (r.chat !== chat.chat || r.server !== chat.server)) throw new Error(`This project's tasks are in ${r.chat === "slack" ? "Slack" : "Discord"} already${r.serverName ? `, in ${plain(r.serverName, 60)}` : ""}. Connect your bot to that one.`);
      if (r?.room) return r;
      if (r?.making && r.making.by.id !== me.id && Date.parse(r.making.until) > now()) { wait = r.making; return r; }
      return { v: 1, chat: chat.chat, server: chat.server, serverName, room: null, url: "", making: { by: me, until: iso(now() + 3 * MIN) } };
    });
    if (got?.room) return { room: got.room, url: got.url };
    if (wait) {
      if (now() > end) throw new Error(`${plain(wait.by.name, 40)}'s MnM is making the channel right now. Try again in a few minutes.`);
      await nap(every); continue;
    }
    const mine = (r) => r && !r.room && r.making?.by.id === me.id;
    try {
      const marker = await refs.marker(root), made = await chat.makeRoom({ name: `mnm-${name}`, topic: `Tasks that everybody's MnM shares. MnM keeps this up to date from the repository.\nmnm:${marker}`, marker });
      const r = await refs.changeRoom(root, (x) => (x?.room ? x : { ...x, v: 1, chat: chat.chat, server: chat.server, serverName, room: made.room, url: made.url ?? "", making: null }));
      return { room: r.room, url: r.url, ...(made.note && { note: made.note }) };
    } catch (e) {
      await refs.changeRoom(root, (r) => (mine(r) ? null : r)).catch(() => {}); // the next one needn't wait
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
export async function startBot({ entry, projects, chat, tasks: { refs, handin, worker }, t3, every = 30000, soon: delay = 1000, now = Date.now }) {
  const file = path.join(home(), "tasks", "chats", `${`${chat.chat}_${chat.server}`.replace(/\W/g, "_")}.json`);
  /**
   * What this bot must not forget. handled: ids of events. after: by room, the last message that was caught up with. tasks, by id: post (a first message of ours), foreign (one that isn't), shown;
   * card, cardShown, cards; told, late, toldCheck, tagged: news that is out; times: when we spoke; spec: what the work was and since when; check, tries; seen, made, again.
   */
  const memory = { start: iso(now() - RECENT), handled: [], after: {}, tasks: {}, ...readJson(file) };
  const cache = new Map(), bots = new Map(), trouble = new Map(), wait = new Map(), told = new Map(), checking = new Set(), caught = new Set(), doing = new Map();
  let up = false, closed = false, rest = 0, kept = "", queue = Promise.resolve(), timer, early, close;

  const of = (id) => (memory.tasks[id] ??= {});
  function save() {
    const text = JSON.stringify(memory);
    if (text === kept) return;
    try { write(file, memory); kept = text; } catch { /* tried again with the next change */ }
  }
  const rooms = () => Object.entries(now_(projects) ?? {}).filter(([, p]) => p?.room && p.chat === chat.chat && (!p.server || p.server === chat.server));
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
      m.again = true; // deleted once can be a slip, twice is meant
      t = row.task = await makePost(root, p, row, m, who, true);
    }
    if (!t.post) {
      if (over(t) || (!poster && now() - m.seen < PATIENCE)) return;
      t = row.task = await makePost(root, p, row, m, who, false);
    }
    if (!t.post || t.post.room !== p.room || t.post.chat !== chat.chat) return;
    const f = facts(root, row), latest = t.log.at(-1);
    if (isOurs(t, m, who) && (m.shown || !over(t))) {
      try { await put(m, "shown", t.post, show(t, { ...f, own: poster })); } catch (e) { if (e.code !== "refused" || m.post) throw e; m.foreign = t.post.message; }
    }
    if (!poster || !isOurs(t, m, who)) { // the buttons of a first message are always the poster's
      if (!isOurs(t, m, who) && latest?.by.id === who.id && m.tagged !== keyOf(latest)) { try { await chat.tag?.(t.post, t.state); } catch (e) { if (e.code !== "refused") throw e; } m.tagged = keyOf(latest); }
      const msg = card(t, who, f);
      if (m.card && !msg) { try { await chat.remove(m.card); } catch (e) { if (e.code !== "gone") throw e; } delete m.card; delete m.cardShown; m.cards = (m.cards ?? 0) + 1; save(); }
      else if (m.card) { try { await put(m, "cardShown", m.card, msg); } catch (e) { if (e.code !== "gone") throw e; delete m.card; m.cards = (m.cards ?? 0) + 1; } }
      // Whoever has the work or posted the task always gets a card, for the questions. Only offers to take it are limited.
      else if (msg && (poster || t.claim?.by.id === who.id || !chat.cards || await chat.cards(t.post) < CARDS)) {
        const ref = await talk(m, t.post, msg, code([t.id, who.id, "card", m.cards ?? 0]));
        if (ref) { m.card = ref; m.cardShown = code(msg); save(); }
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
    if (r?.room && r.bots && !r.bots.includes(who.id)) r = await refs.changeRoom(root, (x) => (!x || x.bots?.includes(who.id) ? x : { ...x, bots: [...(x.bots ?? []), who.id] }));
    bots.set(root, r?.bots ?? null);
  }

  async function round() {
    if (closed) return;
    await once(worker, { t3, now: now() });
    const who = await refs.me();
    for (const [root, p] of rooms()) {
      let rows;
      try {
        rows = await refs.all(root);
        await present(root, who);
        trouble.delete(root);
      } catch (e) { trouble.set(root, sentence(e, root)); if (!rows) continue; }
      cache.set(root, rows);
      const known = new Set([who.id, ...(await Promise.resolve(handin.known(root)).catch(() => []))]);
      for (const { task: t } of rows) {
        const m = of(t.id), s = spec(t);
        m.seen ??= now();
        if (m.spec?.s !== s) m.spec = { s, at: m.spec ? now() : 0 };
        if (t.state === "handed" && t.by.id === who.id && known.has(t.result.by.id) && m.check?.commit !== t.result.commit) check(root, t);
      }
      const away = () => closed || !up || now() < rest;
      // First what people asked for while we were off, then everything as it is after that.
      if (!away() && !caught.has(p.room)) {
        try {
          for (const e of await chat.missed?.({ room: p.room, threads: rows.filter((r) => r.task.post?.room === p.room && !over(r.task)).map((r) => r.task.post.thread), after: memory.after[p.room] ?? null }) ?? []) {
            await handle(e);
            if (e.message) memory.after[p.room] = e.message;
          }
          caught.add(p.room);
          rows = await refs.all(root, { fetch: false });
          cache.set(root, rows);
        } catch (e) { hold(e, p.room); }
      }
      for (const row of rows) {
        const id = row.task.id;
        if (away()) break;
        if (now() < Math.max(wait.get(id) ?? 0, wait.get(p.room) ?? 0)) continue;
        try { await keep(root, p, row, who); } catch (e) {
          if (e.code === "gone" && row.task.post) of(id).gone = row.task.post.message; // somebody took the post away
          else hold(e, e.code === "gone" ? p.room : id);
        }
      }
    }
    save();
  }
  /** Trouble with the chat pauses the chat, trouble with one thing only that. state("up") ends the first sooner. */
  function hold(e, id) { if (["down", "busy", "refused"].includes(e.code) && !(e instanceof TaskError)) rest = now() + MIN; else wait.set(id, now() + (e.code === "gone" ? RECENT : MIN)); }

  let running = Promise.resolve(), next = null;
  /** Never two at once. Who asks while one is going on gets the one after it, which sees everything up to now. */
  const tick = () => (next ??= running.then(() => { next = null; return (running = round().catch(() => {})); }));
  function soon() { if (closed || delay === null) return; clearTimeout(early); early = setTimeout(tick, delay); early.unref?.(); }

  // ---- what somebody asks for

  const inCache = (id) => [...cache].flatMap(([root, rows]) => rows.filter((r) => r.task.id === id).map((r) => ({ root, ...r })))[0];
  const inThread = (e) => (e.thread ? [...cache].flatMap(([root, rows]) => rows.filter((r) => r.task.post?.thread === e.thread).map((r) => ({ root, ...r })))[0] : null);
  function rootFor(e) {
    const all = rooms(), root = all.find(([, p]) => p.room === e.room)?.[0] ?? (e.task && inCache(e.task)?.root) ?? inThread(e)?.root ?? (all.length === 1 ? all[0][0] : null);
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
    if (!g.id) throw new Error("Say which task you mean, with the code at the end of its title. /mnm tasks lists them all.");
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
      return board(rows.filter((r) => !over(r.task)).map((r) => ({ task: r.task, waits: waitingOn(r.task, now(), r.since), ranOut: expired(r.task, now(), r.since) })), cleaner(root));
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
      await handin.trust(t.result.by.id);
      delete of(t.id).check; delete of(t.id).tries;
      check(root, t);
      return "It is being checked now. The task shows how it went. From now on, work from the same person is checked without asking you.";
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
  const named = (msg) => ({ ...msg, text: msg.text.replaceAll("/mnm", chat.command ?? (chat.chat === "discord" ? "/mnm" : `@${now_(entry).bot?.name ?? "this bot"}`)) });
  const quiet = async (f) => { try { await f(); } catch { /* the chat is away: what was asked for is done anyway */ } };
  /** The last word on an event. To a mention that is a message everybody sees, so it counts as one. */
  async function finish(e, msg) {
    const here = isMention(e) && inThread(e);
    if (here) { const m = of(here.task.id); m.times = (m.times ?? []).filter((x) => x > now() - HOUR); if (m.times.length >= TALK) return; m.times.push(now()); save(); }
    await quiet(() => chat.finish(e, named(msg)));
  }
  const reply = (e, text) => (isMention(e) ? finish(e, { text }) : quiet(() => chat.respond(e, named({ text }))));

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
    if (e.action === "help" || !ACTIONS.includes(e.action)) return reply(e, HELP);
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
    let out, ok = true, root;
    try { root = rootFor(e); out = await acts[e.action]({ root, e, owner, who: await refs.me() }); } catch (x) { ok = false; out = sentence(x, root); }
    if (ok && !looks && e.kind !== "press") doing.set(key, now() + MIN); else doing.delete(key);
    save();
    await finish(e, typeof out === "string" ? { text: out } : out);
    if (!looks) soon();
  }

  const loop = () => { if (closed) return; timer = setTimeout(() => tick().then(loop), every); timer.unref?.(); };
  try { close = await chat.connect({ event: handle, state(s) { const was = up; up = s === "up"; if (up && !was) { rest = 0; caught.clear(); soon(); } } }); } catch { up = false; }
  loop();
  return {
    tick, handle,
    /** Ends when no check is going on. */
    async idle() { let q; do { q = queue; await q; } while (q !== queue); },
    async stop() { closed = true; clearTimeout(timer); clearTimeout(early); await quiet(() => close?.()); await running; save(); },
  };
}
