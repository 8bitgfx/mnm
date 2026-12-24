// What we know about each model: public benchmarks (fetched once a day or when asked, several sources) and our own record of jobs passed.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { arenaMetrics, mergeRows, parseAA, parseArena, parseOpenRouter, parseVectara } from "./benchmarks.mjs";
import { home } from "../basics/config.mjs";
import { jsonLines, readJson, readText } from "../basics/files.mjs";

const DAY = 86400000, HOUR = 3600000;
/** Goes up when a source is read in another way: copies made the old way are then fetched again at once. */
const READING = 2;
const old = (s, now) => now - s.at >= DAY || s.v !== READING;
const benchFile = () => path.join(home(), "benchmarks.json");
const recordFile = () => path.join(home(), "scoreboard.jsonl");
/** Turns that ended because their time was over. A file of its own: whoever counts passed and failed jobs must not take them for failures. */
const lateFile = () => path.join(home(), "late.jsonl");

const HF = "https://datasets-server.huggingface.co/filter?dataset=lmarena-ai%2Fleaderboard-dataset&split=latest";
const ARENA = [["text", "coding"], ["text", "instruction_following"], ["text", "hard_prompts"], ["webdev", "overall"], ["agent", "overall"]];

/** These rows with nothing but these measures. */
const only = (rows, metrics) => Object.fromEntries(Object.entries(rows ?? {}).map(([k, r]) => [k, { name: r.name, m: Object.fromEntries(Object.entries(r.m).filter(([metric]) => metrics.includes(metric))) }]).filter(([, r]) => Object.keys(r.m).length));

/** Where the numbers come from. Data credit is shown wherever the numbers are. */
const SOURCES = [
  {
    id: "aa", key: "AA_API_KEY", credit: "Artificial Analysis, https://artificialanalysis.ai (free API, attribution required)",
    async load({ get, key }) {
      const rows = {};
      for (let page = 1; page <= 5; page++) { // 200 models a page; one request each, of the 100 a day the free key gets
        const body = await get(`https://artificialanalysis.ai/api/v2/language/models/free?page=${page}`, { "x-api-key": key });
        parseAA(body, rows);
        if (!body.pagination?.has_more) break;
      }
      return rows;
    },
  },
  {
    id: "arena", credit: "LMArena leaderboard dataset, https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset (CC BY 4.0)",
    async load({ get, had }) {
      const rows = {};
      let failed = 0;
      await Promise.all(ARENA.map(async ([config, category]) => {
        const board = {};
        try {
          for (let offset = 0; offset < 200; offset += 100) { // ranked best first: the top 200 cover the models worth picking
            const where = encodeURIComponent(`"category"='${category}'`);
            const body = await get(`${HF}&config=${config}&where=${where}&offset=${offset}&length=100`);
            const list = (body.rows ?? []).map((r) => r.row);
            parseArena(config, category, list, board);
            if (list.length < 100) break;
          }
          mergeRows(rows, board);
        } catch { // one slow board must not cost us the others, and half of one is worse than all of it from last time
          failed++;
          mergeRows(rows, only(had, arenaMetrics(config, category)));
        }
      }));
      if (failed === ARENA.length) throw new Error("LMArena unreachable");
      return rows;
    },
  },
  {
    id: "vectara", credit: "Vectara hallucination leaderboard (HHEM), https://github.com/vectara/hallucination-leaderboard (Apache-2.0)",
    async load({ text }) {
      return parseVectara(await text("https://raw.githubusercontent.com/vectara/hallucination-leaderboard/main/README.md"));
    },
  },
  {
    id: "openrouter", key: "OPENROUTER_API_KEY",
    credit: "OpenRouter benchmarks, https://openrouter.ai/docs/api/api-reference/benchmarks/list-benchmarks (needs an OpenRouter key)",
    async load({ get, key }) {
      return parseOpenRouter(await get("https://openrouter.ai/api/v1/benchmarks?source=openrouter", { authorization: `Bearer ${key}` }));
    },
  },
];

/** MnM's vault (encrypted by the operating system). A key goes in through stdin, never as an argument others can see. */
function vault(args, input) {
  const file = fileURLToPath(new URL("../basics/vault.py", import.meta.url));
  const run = (python) => execFileSync(python, [file, ...args], {
    encoding: "utf8", windowsHide: true, input: input ?? "", stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, MNM_CONFIG: path.join(home(), "config.json") },
  });
  try { return run("python"); } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return run("python3"); // what it is called on a Mac
  }
}

/** Whether there is a key, without opening it. */
export const hasKey = (name) => !!process.env[name] || !!readJson(path.join(home(), "vault", "index.json"))?.[name];

/** A key from the environment, or from the vault. */
function vaultKey(name) {
  if (process.env[name]) return process.env[name];
  if (!hasKey(name)) return null;
  try { return vault(["get", name]).trim() || null; } catch { return null; }
}

/** Puts the Artificial Analysis key in the vault and tries it. False when no scores came back. */
export async function saveScoresKey(value, options = {}) {
  try { vault(["set", "AA_API_KEY"], value); } catch { throw new Error("The key could not be saved. MnM's vault needs Python 3"); }
  const { aa, ...sources } = cached();
  // Try this key now. What an older one brought in stays, but doesn't speak for this one.
  if (aa) fs.writeFileSync(benchFile(), JSON.stringify({ sources: { ...sources, aa: { at: 0, rows: aa.rows } } }));
  await loadBenchmarks({ ...options, sources: SOURCES.filter((s) => s.id === "aa") });
  return cached().aa?.at > 0;
}

/** The last good copy of each source: { id: { at, rows, tried? } }. */
const cached = () => readJson(benchFile())?.sources ?? {};

/**
 * Merged benchmark rows from every source that answers. Never throws: a source that fails keeps its last good copy,
 * and with nothing at all the swarm still runs on its own record. Each source is fetched once a day, or now with `fresh`.
 */
export async function loadBenchmarks({ key, keys = {}, fetcher = fetch, now = Date.now(), sources = SOURCES, fresh = false } = {}) {
  const cache = cached();
  const load = async (url, headers) => {
    const r = await fetcher(url, { headers, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r;
  };
  const get = async (url, headers) => (await load(url, headers)).json();
  const text = async (url) => (await load(url)).text();
  let changed = false;
  await Promise.all(sources.map(async (s) => {
    const c = cache[s.id];
    if (c && !fresh && !old(c, now)) return;
    if (c && !fresh && now - (c.tried ?? 0) < HOUR) return; // failed lately: do not hammer it
    const k = s.key ? (s.id === "aa" ? key : keys[s.key]) ?? vaultKey(s.key) : null;
    if (s.key && !k) return;
    try {
      const rows = await s.load({ get, text, key: k, had: c?.rows });
      if (Object.keys(rows).length) { cache[s.id] = { at: now, v: READING, rows }; changed = true; return; }
      throw new Error("no rows");
    } catch {
      cache[s.id] = { at: 0, rows: {}, ...c, tried: now };
      changed = true;
    }
  }));
  if (changed) {
    try {
      fs.mkdirSync(home(), { recursive: true });
      fs.writeFileSync(benchFile(), JSON.stringify({ sources: cache }));
    } catch {}
  }
  return mergedOf(cache, sources);
}
const mergedOf = (cache, sources = SOURCES) => {
  const merged = {};
  for (const s of sources) if (cache[s.id]) mergeRows(merged, cache[s.id].rows);
  return merged;
};

let kept = { stamp: "", rows: null }, refreshing = null;
/**
 * The same rows for whoever picks a model in the middle of work: from the copy on this computer, so a pick takes milliseconds and
 * needs no network. A copy older than a day is renewed meanwhile, for the next pick. Only the very first time does anybody wait.
 */
export async function benchmarks(options = {}) {
  const stat = fs.statSync(benchFile(), { throwIfNoEntry: false }), sources = cached(), now = options.now ?? Date.now();
  if (!Object.values(sources).some((s) => Object.keys(s.rows ?? {}).length)) return loadBenchmarks(options);
  const stamp = `${benchFile()} ${stat.mtimeMs} ${stat.size}`;
  if (kept.stamp !== stamp) kept = { stamp, rows: mergedOf(sources) };
  if (Object.values(sources).some((s) => old(s, now))) refreshing ??= loadBenchmarks(options).catch(() => {}).finally(() => (refreshing = null));
  return kept.rows;
}

/** When each source last answered: { id: ms }. */
export const benchmarksAt = () => Object.fromEntries(Object.entries(cached()).filter(([, s]) => s.at > 0).map(([id, s]) => [id, s.at]));

/** Credit lines for the sources that have data right now. */
export function credits() {
  const cache = cached();
  return SOURCES.filter((s) => Object.keys(cache[s.id]?.rows ?? {}).length).map((s) => s.credit);
}

// ---- Our own record: one line for each job a model did ----

/** `late`: its time was over. That says how fast a model is, not how good, so it only counts as a job when the work was fine all the same. `project`: its folder. */
export function recordJob(job) {
  const line = JSON.stringify({ at: new Date().toISOString(), ...job }) + "\n";
  fs.mkdirSync(home(), { recursive: true });
  if (job.late) fs.appendFileSync(lateFile(), line);
  if (!job.late || job.ok) fs.appendFileSync(recordFile(), line);
}
const TIME_UP = 2680; // seconds. A job that took longer in all isn't one that was done in time
const HALF = 5; // days after which a turn counts half

/** The jobs of the last two weeks, counted. A model that did badly isn't asked again, so only time gives it another chance: { "model id|difficulty": { n, passed, seconds, levels } }, with `levels` the same count for each reasoning level that was written down.
 * Once anybody ran out of time there is also `turns`, newest first: who did or didn't, for lateness() in router.mjs. `here`: it was in `project`. */
export function readRecord(project) {
  const lines = (f) => jsonLines(readText(f).split("\n").filter(Boolean).slice(-2000).join("\n")).filter((j) => j.at >= since);
  const out = {}, since = new Date(Date.now() - 14 * DAY).toISOString(), turns = lines(lateFile()).map((j) => ({ ...j, late: true }));
  for (const j of lines(recordFile())) {
    const old = !j.ok && j.seconds >= TIME_UP && j.at < "2026-12-24"; // until then running out of time was written down as doing badly
    if (old || !(j.late || j.seconds >= TIME_UP)) turns.push({ ...j, late: old });
    if (old) continue;
    const r = (out[`${j.model}|${j.difficulty}`] ??= { n: 0, passed: 0, seconds: [] });
    r.n++;
    if (j.ok) r.passed++;
    if (j.seconds > 0) r.seconds.push(j.seconds);
    if (!j.effort) continue;
    const l = ((r.levels ??= {})[j.effort] ??= { n: 0, passed: 0 });
    l.n++;
    if (j.ok) l.passed++;
  }
  if (turns.some((t) => t.late)) {
    out.turns = turns.sort((a, b) => b.at.localeCompare(a.at)).map((t) => ({
      model: t.model.slice(t.model.indexOf(":") + 1), difficulty: t.difficulty, effort: t.effort ?? null, late: t.late, here: !!project && t.project === project, fresh: 0.5 ** ((Date.now() - Date.parse(t.at)) / DAY / HALF),
    }));
  }
  return out;
}
