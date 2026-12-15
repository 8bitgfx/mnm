import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { benchmarksFor, parseAA } from "../mnm/benchmarks.mjs";
import { DEFAULTS } from "../mnm/config.mjs";
import { menu, rank } from "../mnm/router.mjs";
import { hasKey, loadBenchmarks, saveScoresKey } from "../mnm/scores.mjs";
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

test("several benchmarks, matched to the reasoning level, explain each pick; a source that fails is skipped", async () => {
  const ai = (name, eng, tps) => ({ name, slug: name.toLowerCase().replace(/\W+/g, "-"), evaluations: { artificial_analysis_intelligence_index: eng, artificial_analysis_engineering_index: eng }, performance_v3: { mean_output_tokens_per_second: tps }, artificial_analysis_intelligence_index_cost: { cost_per_task: { total_cost: 1 } } });
  const body = { data: [ai("Model A (Low)", 10, 200), ai("Model A (Max)", 50, 80), ...[1, 2, 3, 4, 5, 6].map((i) => ai(`Filler ${i}`, 10 + i * 5, 100))], pagination: { has_more: false } };
  process.env.MNM_HOME = folder({});
  const fetcher = async (url) => (url.includes("artificialanalysis") ? { ok: true, json: async () => body } : { ok: false, status: 500 });
  const all = await loadBenchmarks({ key: "k", fetcher, now: NOW });
  assert.equal(benchmarksFor(all, "model-a", "low").m.eng, 10);
  assert.equal(benchmarksFor(all, "model-a", "max").m.eng, 50);
  assert.equal(benchmarksFor(all, "model-a").m.eng, 50);
  const rows = go({ role: "council", models: [model("c:claude-opus-5-5", 80)], aa: { ...all, claudeopus55: all.modela } });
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
