// A tiny stand-in for T3's workflow engine, so the whole swarm can be tested with scripted agents and no AI.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureEffect } from "./helpers.mjs";

await ensureEffect();
const { Duration, Effect, Fiber, Option, Schedule, Schema } = await import("effect");

/**
 * Results are stored by step name, as T3 does. With `replay`, the body is also cut off and run again from the top
 * every time an agent or a question finishes, which is what T3 does on every wait. A step that was still going then is
 * started a second time, as T3 does: it stores only results.
 * A sleep takes no time; `onSleep(name, ms)` can change the world meanwhile.
 * An answer is a choice, `{ choice, reason }`, or a function that resolves to one. With `onAsk(name, options)`, that answers instead.
 */
export function install({ agents, answers = {}, replay = false, onSleep = () => {}, onAsk }) {
  const seen = [], slept = [], names = new Set(), threads = new Map(), journal = new Map();
  let flow, active = 0, peak = 0, twice = 0, wake = () => {}, replays = 0, cancel;
  const cancelled = new Promise((r) => { cancel = (reason) => r({ cancelled: true, reason }); });
  const decode = (schema, v) => Schema.decodeUnknownPromise(schema)(v);
  const stored = (name, run, waits) => Effect.suspend(() => {
    if (names.has(name)) throw new Error(`step name used twice: ${name}`);
    names.add(name);
    const old = journal.get(name);
    if (!old || (!waits && !old.done && old.round !== replays)) {
      const p = run(), now = { p, done: false, round: replays };
      journal.set(name, now);
      if (old) twice++;
      p.then(() => { now.done = true; if (waits) wake(); }, () => {});
    }
    return Effect.promise(() => journal.get(name).p);
  });

  const tryAgent = (name, o) => stored(name, async () => {
    const extra = o.thread ? ["project", "model", "title", "workspace"].filter((k) => o[k] !== undefined) : [];
    if (extra.length) throw new Error(`${name} continues a thread, which refuses ${extra}`);
    let t = o.thread && threads.get(o.thread.threadId);
    if (!t) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-agent-"));
      fs.rmdirSync(dir);
      const copy = () => execFileSync("git", ["worktree", "add", "-q", "--detach", dir, o.workspace.baseRef], { cwd: o.project });
      // Git reads the other copies' notes, and fails when one of those is being made at this very moment.
      if (o.workspace) try { copy(); } catch (e) { if (!/commondir|gitdir/.test(String(e.stderr))) throw e; await new Promise((ok) => setTimeout(ok, 100)); copy(); }
      t = { threadId: name, dir: o.workspace ? dir : o.project, model: o.model };
      threads.set(name, t);
    }
    const thread = { threadId: t.threadId };
    seen.push({ name, brief: o.brief, model: t.model, title: o.title, thread: t.threadId });
    active++; peak = Math.max(peak, active);
    try {
      const value = await agents({ name, dir: t.dir, brief: o.brief, model: t.model });
      return { outcome: "done", value: await decode(o.returns, value), thread };
    } catch (e) { return { outcome: "failed", reason: e.message, thread }; } finally { active--; }
  }, true);

  globalThis.Effect = Effect; globalThis.Schema = Schema; globalThis.Option = Option;
  globalThis.Duration = Duration; globalThis.Schedule = Schedule;
  globalThis.T3 = {
    workflow: (name, options, body) => (flow = { name, options, body }),
    step: (name, _o, effect) => stored(name, () => Effect.runPromise(effect)),
    agent: Object.assign(() => { throw new Error("use agent.try"); }, { try: tryAgent }),
    ask: (name, o) => stored(name, async () => {
      let a = onAsk ? onAsk(name, o) : answers[o.title];
      a = await (typeof a === "function" ? a() : a);
      return a ? Option.some(typeof a === "string" ? { choice: a } : a) : Option.none();
    }, true),
    sleep: (name, ms) => stored(`sleep ${name}`, async () => { slept.push({ name, ms }); await onSleep(name, ms); }, true),
    title: () => Effect.void,
    stop: (reason) => Effect.fail(new Error(`stopped: ${reason}`)),
  };
  return {
    seen, slept, cancel, peak: () => peak, replays: () => replays, twice: () => twice,
    run: async (payload, id) => {
      try {
        for (;;) {
          names.clear();
          const fiber = Effect.runFork(flow.body(payload, { id }));
          const again = new Promise((r) => { if (replay) wake = () => r("again"); });
          const out = await Promise.race([cancelled, again, Effect.runPromise(Fiber.join(fiber)).then((value) => ({ value }))]);
          if (out.cancelled) {
            await Effect.runPromise(Fiber.interrupt(fiber));
            await Effect.runPromise(flow.options.onEnd(payload, { id, outcome: "cancelled", reason: out.reason }));
            return null;
          }
          if (out !== "again") {
            const value = await decode(flow.options.returns, out.value);
            await Effect.runPromise(flow.options.onEnd(payload, { id, outcome: "completed" }));
            return value;
          }
          replays++;
          await Effect.runPromise(Fiber.interrupt(fiber));
        }
      } catch (e) {
        await Effect.runPromise(flow.options.onEnd(payload, { id, outcome: "stopped", reason: e.message }));
        throw e;
      }
    },
  };
}
