import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { benchmarksFor, parseAA } from "../mnm/models/benchmarks.mjs";
import { DEFAULTS, LEVELS, merge } from "../mnm/basics/config.mjs";
import { menu, rank } from "../mnm/models/router.mjs";
import { hasKey, loadBenchmarks, readRecord, recordJob, saveScoresKey } from "../mnm/models/scores.mjs";
import { folder, model } from "./helpers.mjs";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const go = (o) => rank({ config: DEFAULTS, aa: {}, record: {}, ...o });

test("benchmark data: strongest listing wins and dated builds still match", () => {
  const row = (name, q) => ({ name, slug: name.toLowerCase().replace(/\W+/g, "-"), evaluations: { artificial_analysis_intelligence_index: q }, performance_v3: { mean_output_tokens_per_second: 100 }, artificial_analysis_intelligence_index_cost: { cost_per_task: { total_cost: 0.2 } } });
  const aa = parseAA({ data: [row("Claude Opus 5.5 (Low)", 40), row("Claude Opus 5.5 (Max)", 60), row("DeepSeek V4.1 Flash 1214", 45)] });
  assert.equal(benchmarksFor(aa, "claude-opus-5-5").quality, 60);
  assert.equal(benchmarksFor(aa, "opencode/deepseek-v4.1-flash-free").quality, 45);
  assert.equal(benchmarksFor(aa, "claude-opus-5"), null);
});

test("a level is read also when the name says more after it", () => {
  const row = (name, q) => ({ name, evaluations: { artificial_analysis_intelligence_index: q } });
  const aa = parseAA({ data: [row("Claude Opus 5.6 (Medium, Default Fallback)", 58), row("Claude Opus 5.6 (Low, Default Fallback)", 57), row("Claude Opus 5.6 (Max, Opus 4.8 Fallback)", 65), row("Claude Opus 5.6 (Non-reasoning, High)", 30), row("GPT (Daybreak Blue, max)", 61)] });
  assert.deepEqual(aa.claudeopus56.m.intel, { medium: 58, low: 57, max: 65, none: 30 });
  assert.deepEqual(aa.gpt.m.intel, { "": 61 }, "another build, not the model at its highest");
});

test("several benchmarks, matched to the reasoning level, explain each pick; a source that fails is skipped", async () => {
  const ai = (name, eng, tps) => ({ name, slug: name.toLowerCase().replace(/\W+/g, "-"), evaluations: { artificial_analysis_intelligence_index: eng, artificial_analysis_engineering_index: eng }, performance_v3: { mean_output_tokens_per_second: tps }, artificial_analysis_intelligence_index_cost: { cost_per_task: { total_cost: 1 } } });
  const body = { data: [ai("Model A (Low)", 10, 200), ai("Model A (Max)", 50, 80), ...[1, 2, 3, 4, 5, 6].map((i) => ai(`Filler ${i}`, 10 + i * 5, 100))], pagination: { has_more: false } };
  process.env.MNM_HOME = folder({});
  const fetcher = async (url) => (url.includes("artificialanalysis") ? { ok: true, json: async () => body } : { ok: false, status: 500 });
  const all = await loadBenchmarks({ key: "k", fetcher, now: NOW });
  assert.equal(benchmarksFor(all, "model-a", "low").m.eng, 10);
  assert.equal(benchmarksFor(all, "model-a", "max").m.eng, 50);
  assert.equal(benchmarksFor(all, "model-a").m.eng, 50);
  const rows = go({ role: "council", config: merge(DEFAULTS, { effort: LEVELS.max }), models: [model("c:claude-opus-5-5", 80)], aa: { ...all, claudeopus55: all.modela } });
  assert.match(rows[0].why, /engineering index 50/);
  assert.match(menu(rows), /engineering index 50/);
  assert.deepEqual(await loadBenchmarks({ fetcher: async () => { throw new Error("offline"); }, now: NOW + 1 }), all); // cached copy
});

test("a key from the panel goes into the vault and is tried at once, also after one that failed", async () => {
  const old = process.env.AA_API_KEY;
  delete process.env.AA_API_KEY;
  // Not the computer's own key store: this is a test.
  Object.assign(process.env, { MNM_HOME: folder({}), MNM_VAULT_BACKEND: "file" });
  const row = { name: "Model A", slug: "model-a", evaluations: { artificial_analysis_intelligence_index: 50 } };
  const fetcher = async (url, { headers }) => (headers["x-api-key"] === "good-key-1" ? { ok: true, json: async () => ({ data: [row] }) } : { ok: false, status: 401 });
  try {
    assert.equal(hasKey("AA_API_KEY"), false);
    assert.equal(await saveScoresKey("bad-key-1", { fetcher }), false);
    assert.equal(await saveScoresKey("good-key-1", { fetcher }), true);
    assert.equal(hasKey("AA_API_KEY"), true);
    assert.equal(await saveScoresKey("bad-key-2", { fetcher }), false, "scores of the key before don't make this one right");
    for (const f of fs.readdirSync(process.env.MNM_HOME, { recursive: true }).map((f) => path.join(process.env.MNM_HOME, f)))
      if (fs.statSync(f).isFile()) assert.doesNotMatch(fs.readFileSync(f, "utf8"), /good-key-1/);
  } finally {
    delete process.env.MNM_VAULT_BACKEND;
    if (old !== undefined) process.env.AA_API_KEY = old;
  }
});

test("a plain name with only a speed takes its scores from its newest build, also when that names a year", () => {
  const aa = {
    deepseekv41flash: { name: "DeepSeek V4.1 Flash", m: { tps: { max: 258 } } },
    deepseekv41flash20251017: { name: "old", m: { intel: { max: 32 }, tps: { max: 100 } } },
    deepseekv41flash0110: { name: "new", m: { intel: { max: 41 } } },
  };
  const b = benchmarksFor(aa, "opencode/deepseek-v4.1-flash-free");
  assert.deepEqual([b.quality, b.speed], [41, 258]);
  assert.deepEqual(aa.deepseekv41flash.m, { tps: { max: 258 } }, "the source's own rows stay as they were");
});

test("a model listed only at its best is neither as good nor as dear with less thinking", () => {
  const both = (name) => [name, { name, m: { intel: { max: 60, low: 45 }, costTask: { max: 10, low: 2 } } }];
  const aa = { ...Object.fromEntries(["a", "b", "c"].map(both)), top: { name: "Top", m: { intel: { max: 80 }, costTask: { max: 5 }, arenaIF: { max: 1500 } } } };
  const at = (effort) => benchmarksFor(aa, "top", effort).m;
  assert.deepEqual([at("low").intel, at("low").costTask, at("low").arenaIF], [60, 1, 1500]);
  assert.deepEqual([at("max").intel, at("max").costTask], [80, 5]);
  assert.equal(benchmarksFor({ top: aa.top }, "top", "low").m.intel, 80); // nothing to go by
});

test("a board that breaks off halfway keeps its last whole copy", async () => {
  process.env.MNM_HOME = folder({});
  const page = (n, from) => ({ ok: true, json: async () => ({ rows: Array.from({ length: n }, (_, i) => ({ row: { category: "coding", model_name: `m${from + i}x`, rating: 1000 + from + i } })) }) });
  let breaks = false;
  const fetcher = async (url) => {
    if (!url.includes("config=text") || !decodeURIComponent(url).includes("'coding'")) return url.includes("huggingface") ? page(0, 0) : { ok: false, status: 500 };
    const second = url.includes("offset=100");
    if (second && breaks) throw new Error("timeout");
    return second ? page(50, 100) : page(100, 0);
  };
  const count = async (now) => Object.keys(await loadBenchmarks({ fetcher, now, fresh: true })).length;
  assert.equal(await count(NOW), 150);
  breaks = true;
  assert.equal(await count(NOW + 1), 150);
});

test("only the last two weeks count", () => {
  process.env.MNM_HOME = folder({});
  recordJob({ at: new Date(Date.now() - 15 * 86400000).toISOString(), model: "a:m", difficulty: "easy", ok: false, seconds: 5 });
  recordJob({ model: "a:m", difficulty: "easy", ok: true, seconds: 5, effort: "low" });
  assert.deepEqual(readRecord()["a:m|easy"], { n: 1, passed: 1, seconds: [5], levels: { low: { n: 1, passed: 1 } } });
});
