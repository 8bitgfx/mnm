// Starts an AI for a run in a copy of its own that holds its outfit. The only place that does, so nobody starts in the user's folder with the user's setup.
import path from "node:path";
import { contextView } from "../computer/context.mjs";
import { t3Home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { outfit, setupNote } from "./outfit.mjs";
import { busy, rest } from "./rest.mjs";
import { roleOf } from "./roles.mjs";
import { dressed } from "../run/repo.mjs";
import { note } from "../run/runs.mjs";

/** Somebody with two accounts at one provider has two instances of the same program. */
const driverOf = (id) => readJson(path.join(t3Home(), "userdata", "settings.json"))?.providerInstances?.[id]?.driver ?? id;

/** `hire(name, options)` as T3.agent.try. Somebody who goes on in their own thread is dressed already. `text`: what the run is for. */
export const hiring = ({ run, root, config, code, text, items = null }) => Effect.fn(function* (name, o) {
  const start = Effect.fn(function* (how) {
    busy(how.thread?.threadId);
    const turn = yield* T3.agent.try(name, how);
    rest(turn.thread?.threadId);
    return turn;
  });
  if (o.thread) return yield* start(o);
  const from = o.workspace?.baseRef ?? "HEAD", driver = driverOf(o.model?.instanceId ?? ""), worker = roleOf(o.title) === "Worker";
  const baseRef = yield* code(`outfit ${name}`, async () => {
    try { return await dressed(root, run, from, outfit(await (items ??= contextView(config).then((v) => v.items)), { who: o.title, driver, brief: o.brief, text: worker ? o.brief.split("\n\n# ")[0] : text })); } catch (e) {
      note(run, { type: "outfit", who: o.title, failed: true, plain: `${o.title} started with the user's own setup: ${String(e.message).slice(0, 200)}` });
      return from;
    }
  });
  return yield* start({ ...o, brief: o.brief + setupNote(driver), workspace: { type: "worktree", baseRef, startFromOrigin: false } });
});
