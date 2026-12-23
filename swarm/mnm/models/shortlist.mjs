// The five best models for one job, by what it needs: for an agent (kit models) or the user (swarm models --for) who asks. Code only, from what is on this computer, so it takes milliseconds.
import { FOCUS } from "./benchmarks.mjs";
import { awake } from "./local.mjs";
import { readModels } from "./providers.mjs";
import { menu, rank, routeWorker, weighOf } from "./router.mjs";
import { benchmarks, readRecord } from "./scores.mjs";

const KINDS = ["easy", "medium", "hard", "manager"];
export const USAGE = `models --for ${KINDS.join("|")} [--smart 1-5] [--fast 1-5] [--cheap 1-5] [--focus ${Object.keys(FOCUS).join(",")}]`;

/** { kind, weigh } from the words after the command. Throws on what it doesn't know: a typo would quietly give the usual list. */
export function parse(words) {
  const out = { kind: "medium", weigh: {} };
  for (let i = 0; i < words.length; i += 2) {
    const name = words[i].replace(/^--/, ""), value = words[i + 1] ?? "";
    if (name === "for" && KINDS.includes(value)) out.kind = value;
    else if (["smart", "fast", "cheap"].includes(name) && /^[1-5]$/.test(value)) out.weigh[name] = Number(value);
    else if (name === "focus" && value && value.split(",").every((f) => Object.hasOwn(FOCUS, f))) out.weigh.focus = value.split(",");
    else throw new Error(USAGE);
  }
  return out;
}

/** Ranked as the run itself will rank them, so the list and the pick agree. */
export async function shortlist({ kind, weigh, config }) {
  const route = kind === "manager" ? { role: "manager" } : routeWorker(kind, kind === "easy" ? ["one"] : []);
  const effort = route.effort ? { ...config.effort, manager: route.effort } : config.effort;
  const rows = rank({ role: route.role, need: route.need, difficulty: kind === "manager" ? "medium" : kind, weigh, config: { ...config, effort }, models: await awake(readModels()), aa: await benchmarks(), record: readRecord() });
  const w = weighOf(weigh) ?? weighOf(config.weigh);
  return `${w ? `smart ${w.smart}, fast ${w.fast}, cheap ${w.cheap}${w.focus.length ? `, focus on ${w.focus.join(", ")}` : ""}` : "The usual weights"}, ${kind} work:\n${menu(rows) || "No model is available for this."}`;
}
