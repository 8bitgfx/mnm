import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAA } from "../mnm/benchmarks.mjs";
import { DEFAULTS, merge } from "../mnm/config.mjs";
import { choose, menu, pickEffort, rank } from "../mnm/router.mjs";
import { model } from "./helpers.mjs";

const go = (o) => rank({ config: DEFAULTS, aa: {}, record: {}, ...o });

test("Codex at 10% is not used for the council or managers, but may do small jobs", () => {
  const models = [model("codex:gpt-astra-6.3", 10), model("codex:gpt-sol", 10), model("claude:claude-opus-5-5", 80)];
  assert.ok(!go({ role: "council", models }).some((r) => r.instanceId === "codex"));
  assert.ok(!go({ role: "manager", models }).some((r) => r.instanceId === "codex"));
  const sol = go({ role: "worker", models }).find((r) => r.model === "gpt-sol");
  assert.ok(sol);
  assert.notEqual(sol.effort, "max");
});

test("each kind of work has its own weights: a quick look goes to a cheap model, and a worker that mostly fails loses its place", () => {
  const aa = {}; const put = (m, q, usd, tps) => { aa[m.replace(/[^a-z0-9]/g, "")] = { name: m, m: { intel: { "": q }, eng: { "": q }, arenaIF: { "": q }, costTask: { "": usd }, tps: { "": tps } } }; };
  put("claude-opus-5-5", 65, 10, 60); put("claude-sonnet-5-5", 50, 2, 120); put("gemini-4-carbon", 20, 0.5, 200);
  const models = [model("c:claude-opus-5-5"), model("c:claude-sonnet-5-5"), model("g:gemini-4-carbon")], first = (need) => go({ role: "manager", need, models, aa })[0].model;
  assert.notEqual(first("quick"), "claude-opus-5-5");
  assert.equal(go({ role: "council", models, aa })[0].model, "claude-opus-5-5");
  const workers = [model("o:deepseek-flash-free", null, { free: true }), model("c:claude-sonnet-5-5")];
  const best = (passed, n) => go({ role: "worker", difficulty: "easy", models: workers, aa, record: { "o:deepseek-flash-free|easy": { n, passed, seconds: [] } } })[0].model;
  assert.equal(best(20, 20), "deepseek-flash-free");
  assert.equal(best(0, 4), "claude-sonnet-5-5");
});

test("low quota also lowers the reasoning level", () => {
  const at = (left) => go({ role: "council", models: [model("claude:claude-opus-5-5", left)] })[0].effort;
  assert.equal(at(90), "max");
  assert.equal(at(40), "xhigh");
});

test("10% left is fine when the week is nearly over, and a problem when it has just begun", () => {
  const s = (ahead) => go({ role: "worker", models: [{ ...model("codex:gpt-sol", 10), quota: { left: 10, ahead } }] })[0].score;
  assert.ok(s(5) > s(95) * 1.5);
});

test("a model that keeps failing our own jobs drops below one that passes", () => {
  const models = [model("o:deepseek-a-free", null), model("c:claude-sonnet-5-5", 80)];
  assert.equal(go({ role: "worker", difficulty: "medium", models })[0].model, "deepseek-a-free");
  const record = { "o:deepseek-a-free|medium": { n: 30, passed: 2, seconds: [] }, "c:claude-sonnet-5-5|medium": { n: 30, passed: 29, seconds: [] } };
  assert.equal(go({ role: "worker", difficulty: "medium", models, record })[0].model, "claude-sonnet-5-5");
});

test("an AI can choose from the shortlist and nothing else", () => {
  const rows = go({ role: "worker", models: [model("o:deepseek-a-free", null), model("c:claude-sonnet-5-5", 80)] });
  assert.equal(choose(rows, "c:claude-sonnet-5-5").id, "c:claude-sonnet-5-5");
  const bad = choose(rows, "codex:gpt-astra-6.3");
  assert.equal(bad.id, rows[0].id);
  assert.equal(bad.honoured, false);
  assert.equal(choose([], "x"), null);
  assert.match(menu(rows), /quota left/);
});

test("without benchmark data a free model gets easy jobs, not hard ones", () => {
  const models = [model("o:deepseek-a-free", null), model("c:claude-sonnet-5-5", 80)];
  assert.equal(go({ role: "worker", difficulty: "easy", models })[0].free, true);
  assert.equal(go({ role: "worker", difficulty: "hard", models })[0].free, false);
});

test("speed data alone doesn't put a free model first on hard jobs; passing our jobs does", () => {
  const models = [model("o:deepseek-a-free", null), model("c:claude-sonnet-5-5", 80)];
  const aa = parseAA({ data: [{ name: "DeepSeek A", slug: "deepseek-a", performance_v3: { mean_output_tokens_per_second: 900 } }] });
  const first = (record) => go({ role: "worker", difficulty: "hard", models, aa, record })[0].model;
  assert.equal(first({}), "claude-sonnet-5-5");
  assert.equal(first({ "o:deepseek-a-free|hard": { n: 12, passed: 12, seconds: [] } }), "deepseek-a-free");
});

test("one model on two providers is listed once, on the one with more quota", () => {
  const rows = go({ role: "council", models: [model("a:claude-opus-5-5", 40), model("b:claude-opus-5-5", 90)] });
  assert.deepEqual(rows.map((r) => r.id), ["b:claude-opus-5-5"]);
});

test("free models can be turned off", () => {
  const config = merge(DEFAULTS, { freeModels: false });
  assert.equal(go({ role: "worker", config, models: [model("o:deepseek-a-free", null)] }).length, 0);
});

test("reviewers prefer another model family", () => {
  const models = [model("c:claude-fable-5-2", 80), model("a:gemini-4-neon", null)];
  assert.equal(go({ role: "council", models, avoidFamilies: ["anthropic"] })[0].family, "google");
  assert.equal(go({ role: "council", models: [models[0]], avoidFamilies: ["anthropic"] }).length, 1);
});

test("effort falls back to what the model has", () => {
  assert.equal(pickEffort(["low", "high"], "medium"), "low");
  assert.equal(pickEffort(["low", "medium", "high"], "max"), "high");
  assert.equal(pickEffort([], "max"), null);
});

test("models picked for one run win over the role lists, and nobody else is used", () => {
  const ids = (role, only, models) => rank({ role, models, config: { ...DEFAULTS, only } }).map((r) => r.model);
  const all = [model("c:claude-opus-5-5"), model("c:claude-haiku-5-5"), model("x:brand-new")];
  assert.deepEqual(ids("council", ["claude-haiku-5-5"], all), ["claude-haiku-5-5"]); // not a council model, but the only one allowed
  assert.deepEqual(ids("council", ["claude-opus-5-5", "claude-haiku-5-5"], all), ["claude-opus-5-5"]);
  assert.ok(ids("worker", ["claude-haiku-5-5", "brand-new"], all).includes("brand-new")); // no role lists it
  assert.deepEqual(ids("council", ["nobody"], all), []);
});

test("a model switched off is never used, on one provider or on all", () => {
  const models = [model("a:claude-opus-5-5"), model("b:claude-opus-5-5"), model("a:gemini-4-neon")];
  const ids = (off, only = []) => rank({ role: "council", models, config: { ...DEFAULTS, off, only } }).map((r) => r.id).sort();
  assert.deepEqual(ids(["claude-opus-5-5"]), ["a:gemini-4-neon"]);
  assert.deepEqual(ids(["a:claude-opus-5-5"]), ["a:gemini-4-neon", "b:claude-opus-5-5"]);
  assert.deepEqual(ids(["claude-opus-5-5"], ["claude-opus-5-5"]), []);
});
