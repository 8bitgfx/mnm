// What we know about each model: public benchmarks (refreshed daily, several sources) and our own record of jobs passed.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { home } from "./config.mjs";
import { benchmarksFor, mergeRows, parseAA, parseArena, parseOpenRouter, parseVectara } from "./benchmarks.mjs";

export { benchmarksFor, parseAA };
/** Old name, same data: the row for one model with `quality`, `speed` and `costPerTask` plus every other measure in `m`. */
export const aaFor = benchmarksFor;

const DAY = 86400000, HOUR = 3600000;
const benchFile = () => path.join(home(), "benchmarks.json");
const recordFile = () => path.join(home(), "scoreboard.jsonl");

const HF = "https://datasets-server.huggingface.co/filter?dataset=lmarena-ai%2Fleaderboard-dataset&split=latest";
const ARENA = [["text", "coding"], ["text", "instruction_following"], ["text", "hard_prompts"], ["webdev", "overall"], ["agent", "overall"]];

/** Where the numbers come from. Data credit is shown wherever the numbers are. */
export const SOURCES = [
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
    async load({ get }) {
      const rows = {};
      let failed = 0;
      await Promise.all(ARENA.map(async ([config, category]) => {
        try {
          for (let offset = 0; offset < 200; offset += 100) { // ranked best first: the top 200 cover the models worth picking
            const where = encodeURIComponent(`"category"='${category}'`);
            const body = await get(`${HF}&config=${config}&where=${where}&offset=${offset}&length=100`);
            const list = (body.rows ?? []).map((r) => r.row);
            parseArena(config, category, list, rows);
            if (list.length < 100) break;
          }
        } catch { failed++; } // one slow board must not cost us the others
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
    id: "openrouter", key: "OPENROUTER_API_KEY", credit: "OpenRouter benchmarks, https://openrouter.ai/docs/api/api-reference/benchmarks/list-benchmarks (needs an OpenRouter key)",
    async load({ get, key }) {
      return parseOpenRouter(await get("https://openrouter.ai/api/v1/benchmarks?source=openrouter", { authorization: `Bearer ${key}` }));
    },
  },
];

/** A key from the environment, or from MnM's vault (encrypted by the operating system). */
export function vaultKey(name) {
  if (process.env[name]) return process.env[name];
  if (!fs.existsSync(path.join(home(), "vault", "index.json"))) return null;
  const here = path.dirname(fileURLToPath(import.meta.url));
  const vault = [path.join(here, "vault.py"), path.join(here, "../../skills/mnm/scripts/vault.py")].find((f) => fs.existsSync(f));
  try {
    return execFileSync("python", [vault, "get", name], { encoding: "utf8", windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }).trim() || null;
  } catch { return null; }
}
export const aaKey = () => vaultKey("AA_API_KEY");

/**
 * Merged benchmark rows from every source that answers. Never throws: a source that fails keeps its last good copy,
 * and with nothing at all the swarm still runs on its own record. Each source is fetched at most once a day.
 */
export async function loadBenchmarks({ key, keys = {}, fetcher = fetch, now = Date.now(), sources = SOURCES } = {}) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(benchFile(), "utf8")).sources ?? {}; } catch {}
  const get = async (url, headers) => {
    const r = await fetcher(url, { headers, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  };
  const text = async (url) => {
    const r = await fetcher(url, { signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.text();
  };
  let changed = false;
  await Promise.all(sources.map(async (s) => {
    const c = cache[s.id];
    if (c && now - c.at < DAY) return;
    if (c && now - (c.tried ?? 0) < HOUR) return; // failed lately: do not hammer it
    const k = s.key ? (s.id === "aa" ? key : keys[s.key]) ?? vaultKey(s.key) : null;
    if (s.key && !k) return;
    try {
      const rows = await s.load({ get, text, key: k });
      if (Object.keys(rows).length) { cache[s.id] = { at: now, rows }; changed = true; return; }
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
  const merged = {};
  for (const s of sources) if (cache[s.id]) mergeRows(merged, cache[s.id].rows);
  return merged;
}

/** Same merged data under the old name, so callers need not change. */
export const loadAA = loadBenchmarks;

/** Credit lines for the sources that have data right now. */
export function credits() {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(benchFile(), "utf8")).sources ?? {}; } catch {}
  return SOURCES.filter((s) => Object.keys(cache[s.id]?.rows ?? {}).length).map((s) => s.credit);
}

export function recordJob(job) {
  fs.mkdirSync(home(), { recursive: true });
  fs.appendFileSync(recordFile(), JSON.stringify({ at: new Date().toISOString(), ...job }) + "\n");
}

export function readRecord() {
  let text = "";
  try { text = fs.readFileSync(recordFile(), "utf8"); } catch {}
  const out = {};
  for (const line of text.split("\n").filter(Boolean).slice(-2000)) {
    let j; try { j = JSON.parse(line); } catch { continue; }
    const r = (out[`${j.model}|${j.difficulty}`] ??= { n: 0, passed: 0, seconds: [] });
    r.n++; if (j.ok) r.passed++; if (j.seconds > 0) r.seconds.push(j.seconds);
  }
  return out;
}
