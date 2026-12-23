// The workflow in T3 Code's folder, in as many versions as there are runs that need one. T3 Code replays a run with the version
// it started with, so a new MnM goes next to the old one instead of over it: a run never sees other code, and an update needn't wait.
//   mnm-swarm.ts       the newest, which every new run gets     mnm-swarm-v6.ts   an earlier one, until no run needs it
//   mnm-<print>/       its helpers, named after what is in them, so they never change      mnm/   those of before there were versions
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { parseJson, readText } from "../basics/files.mjs";

const NAME = "mnm-swarm", FLOW = `${NAME}.ts`, EARLIER = /^mnm-swarm-v(\d+)\.ts$/, FOLDER = /^mnm(-[0-9a-f]{12})?$/;
const IMPORTS = /(from ")\.\/(mnm(?:-[0-9a-f]{12})?)\//g, VERSION = /(workflow\("mnm-swarm", \{ version: )(\d+)/;
const versionOf = (text) => Number(VERSION.exec(text)?.[2] ?? 0), helpersOf = (text) => [...text.matchAll(IMPORTS)][0]?.[2] ?? null;
const gone = (at) => fs.rmSync(at, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
const list = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

/** In one go, so that T3 Code never reads half of it. It leaves files with a dot in front alone. */
function write(dir, name, text) {
  const tmp = path.join(dir, `.${name}.tmp`);
  fs.writeFileSync(tmp, text);
  for (let n = 0; ; n++) try { return fs.renameSync(tmp, path.join(dir, name)); } catch (e) {
    if (n >= 20) { gone(tmp); throw e; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100); // somebody reads it right now
  }
}

/** Runs of MnM that haven't ended, as T3 Code lists them. Throws when it can't be asked. */
export async function unfinished(t3, states = ["running", "waiting", "paused"]) {
  const runs = [];
  for (const status of states) runs.push(...JSON.parse(await t3(["workflow", "list", "--json", "--status", status, "--limit", "200"])));
  return runs.filter((r) => r.workflow === NAME);
}

/**
 * Puts the workflow `flow` with its `helpers` ({ name: file }) in T3 Code's folder `dir`. Does nothing when exactly that is there.
 * Returns what takes it back. An earlier version goes once T3 Code says that no run needs it; the last one always stays, because a run
 * may start on it at this very moment.
 */
export async function place(dir, { flow, helpers }, t3) {
  const source = fs.readFileSync(flow, "utf8"), files = Object.entries(helpers).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, at]) => [name, fs.readFileSync(at)]);
  if (!versionOf(source) || helpersOf(source) !== "mnm") throw new Error(`${flow} isn't written the way MnM's installer expects`);
  const hash = crypto.createHash("sha256").update(source);
  for (const [name, data] of files) hash.update(`\0${name}\0${data.length}\0`).update(data);
  const own = `mnm-${hash.digest("hex").slice(0, 12)}`, at = path.join(dir, own), before = readText(path.join(dir, FLOW));

  fs.mkdirSync(dir, { recursive: true });
  // Helpers first: T3 Code loads the workflow as soon as it appears.
  if (!files.every(([name, data]) => { try { return data.equals(fs.readFileSync(path.join(at, name))); } catch { return false; } })) {
    for (const [name, data] of files) { fs.mkdirSync(path.dirname(path.join(at, name)), { recursive: true }); fs.writeFileSync(path.join(at, name), data); }
  }
  if (helpersOf(before) === own) return () => {};

  const had = versionOf(before), kept = list(dir).flatMap((f) => EARLIER.exec(f)?.[1] ?? []).map(Number), last = had && `${NAME}-v${had}.ts`;
  const next = Math.max(versionOf(source), ...[had, ...kept].map((v) => v + 1));
  // The old one gets its other name first. Until the new one is there T3 Code sees it twice, and stays with what it has.
  if (last) write(dir, last, before);
  write(dir, FLOW, source.replace(IMPORTS, `$1./${own}/`).replace(VERSION, `$1${next}`));
  try { await tidy(dir, t3, had); } catch {} // what is left over does no harm
  return () => {
    if (!before) return gone(path.join(dir, FLOW));
    write(dir, FLOW, before);
    if (last) gone(path.join(dir, last));
  };
}

/** Takes away the versions no run needs, apart from `last`, and helpers without a workflow. */
async function tidy(dir, t3, last) {
  const runs = await unfinished(t3).catch(() => null), needed = runs?.every((r) => Number.isInteger(r.version)) ? runs.map((r) => r.version) : null;
  for (const f of needed ? list(dir) : []) {
    const v = Number(EARLIER.exec(f)?.[1] ?? 0);
    if (v && v !== last && !needed.includes(v)) gone(path.join(dir, f));
  }
  const used = list(dir).filter((f) => f === FLOW || EARLIER.test(f)).map((f) => helpersOf(readText(path.join(dir, f))));
  for (const f of list(dir)) if (FOLDER.test(f) && !used.includes(f)) gone(path.join(dir, f));
}

/** Takes every version away. */
export function clear(dir) {
  for (const f of list(dir)) if (f === FLOW || EARLIER.test(f) || FOLDER.test(f)) gone(path.join(dir, f));
}

/**
 * Is a run's own code at work, such as a project's tests? When its workflows change T3 Code starts such a step again if it takes longer
 * than 15 seconds, and the first one may still be going. An AI at work or a question is left alone. `null` when T3 Code can't be asked.
 */
export async function atWork(t3) {
  try {
    for (const { runId } of await unfinished(t3, ["running", "waiting"])) {
      const { steps = [] } = parseJson(await t3(["workflow", "show", runId, "--json"])) ?? {};
      if (steps.some((s) => s.kind === "step" && s.status === "running")) return true;
    }
    return false;
  } catch { return null; }
}
