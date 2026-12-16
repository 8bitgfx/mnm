// Starts a run in T3 Code, and finds one there that never got far enough to write a log of its own.
import { runName } from "./plan.mjs";
import { homeOf } from "./repo.mjs";
import { t3Async } from "./t3.mjs";

/** T3 Code only lets agents work in folders that are on its list of projects. True when this one had to be added. */
async function register(folder, t3) {
  try {
    await t3(["project", "add", folder]);
    return true;
  } catch (e) {
    if (/already exists/i.test(e.message)) return false;
    throw new Error(e.message.split("\n")[0].replace(/^\[[\d:.]+\] \w+ \(#\d+\): (\w+Error: )?/, "")); // T3 Code's log line, without what is only for its makers
  }
}

/** `input` is what the workflow gets: { project, goal, options, notes, from }. `added`: the folder that T3 Code didn't have yet. */
export async function launch(input, { t3 = t3Async, key = `mnm-${Date.now()}` } = {}) {
  const folder = await homeOf(input.project), added = await register(folder, t3);
  const out = await t3(["workflow", "start", "mnm-swarm", "--json", "--key", key, "--input", JSON.stringify(input)]);
  const id = /"(?:runId|id)"\s*:\s*"([^"]+)"/.exec(out)?.[1];
  if (!id) throw new Error(`T3 Code did not say which run it started: ${out.trim().slice(0, 300)}`);
  return { id, run: runName(id), added: added ? folder : null };
}

/** What T3 Code knows about a run, by the start of our short name for it. Null when there is no such run, or more than one. */
export async function inT3(short, { t3 = t3Async } = {}) {
  let all = [];
  try { all = JSON.parse(await t3(["workflow", "list", "--json", "--limit", "200"])); } catch {}
  const hit = all.filter((r) => r.workflow === "mnm-swarm" && short && runName(r.runId).startsWith(short));
  return hit.length === 1 ? { id: hit[0].runId, run: runName(hit[0].runId), status: hit[0].status, detail: hit[0].detail } : null;
}
