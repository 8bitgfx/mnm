import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { parseAA } from "../mnm/models/benchmarks.mjs";
import { DEFAULTS, LEVELS, merge, withLevel } from "../mnm/basics/config.mjs";
import { choose, kindOf, lateness, menu, pickEffort, rank, reason, routeWorker, thinking } from "../mnm/models/router.mjs";
import { askDirect, usual } from "../mnm/models/direct.mjs";
import { readRecord, recordJob } from "../mnm/models/scores.mjs";
import { folder, model, withHome } from "./helpers.mjs";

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

test("every setup has somebody for the Scout: a cheap model where there is one, else whoever the user allows", () => {
  const all = { opus: model("c:claude-opus-5-5"), sonnet: model("c:claude-sonnet-5-5"), neon: model("g:gemini-4-neon"), hydrogen: model("g:gemini-4-hydrogen"), astra: model("x:gpt-astra-6.3"), sol: model("x:gpt-sol"), free: model("o:deepseek-flash-free") };
  const scout = (names, config = {}, o = {}) => go({ role: "worker", need: "search", models: names.map((n) => all[n]), config: { ...DEFAULTS, ...config }, ...o })[0]?.model;
  assert.equal(scout(["opus", "sonnet"]), "claude-sonnet-5-5"); // only Claude
  assert.equal(scout(["neon", "hydrogen"]), "gemini-4-hydrogen"); // only Google
  assert.equal(scout(["astra", "sol"]), "gpt-sol"); // only Codex
  assert.equal(scout(["free"]), "deepseek-flash-free");
  assert.equal(scout(["opus"]), "claude-opus-5-5"); // nothing cheap
  assert.equal(scout(["opus", "sonnet"], { off: ["claude-sonnet-5-5"] }), "claude-opus-5-5");
  assert.equal(scout(["opus", "sonnet", "neon"], { only: ["gemini-4-neon"] }), "gemini-4-neon"); // picked for this run
  assert.equal(scout(["opus", "free"], { freeModels: false }), "claude-opus-5-5");
  assert.equal(scout(["neon", "sonnet"], { providers: { c: false } }), "gemini-4-neon");
  // The helpers of a question too, but code for the project is only written by workers.
  assert.equal(go({ role: "worker", difficulty: "hard", models: [all.opus], config: { ...DEFAULTS, mode: "plan" } }).length, 1);
  assert.equal(go({ role: "worker", difficulty: "hard", models: [all.opus], config: { ...DEFAULTS, mode: "build" } }).length, 0);
});

test("low quota also lowers the reasoning level", () => {
  const at = (left) => go({ role: "council", config: merge(DEFAULTS, { effort: LEVELS.max }), models: [model("claude:claude-opus-5-5", left)] })[0].effort;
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

test("a plus means that version or a newer one, so a new model counts from the day it is there; an exact name stays exact", () => {
  const ids = (list, ...models) => go({ role: "council", config: merge(DEFAULTS, { roles: { council: list } }), models: models.map((m) => model(`c:${m}`)) }).map((r) => r.model).sort();
  const all = ["claude-opus-4-8", "claude-opus-5-5", "claude-opus-5-6", "claude-opus-6", "claude-sonnet-5-6"];
  assert.deepEqual(ids(["claude-opus-5-5+"], ...all), ["claude-opus-5-5", "claude-opus-5-6", "claude-opus-6"]);
  assert.deepEqual(ids(["claude-opus-5-5"], ...all), ["claude-opus-5-5"]);
  assert.deepEqual(ids(["gemini-4-neon+"], "gemini-3-neon", "gemini-4-neon", "gemini-4.5-neon", "gemini-5-neon", "gemini-5-carbon"), ["gemini-4-neon", "gemini-4.5-neon", "gemini-5-neon"]);
  for (const list of [DEFAULTS.roles.council, DEFAULTS.roles.manager, DEFAULTS.roles.worker]) for (const p of list) assert.match(p, /[*+]$/, "no default list names one version only");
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

/** Benchmark rows as the sources give them: { "model-a": { intel: { high: 50 } } }. */
const bench = (o) => Object.fromEntries(Object.entries(o).map(([name, m]) => [name.replace(/[^a-z0-9]/g, ""), { name, m }]));
const same = (q) => ({ intel: { high: q }, eng: { high: q }, arenaIF: { "": 1400 + q }, agentWin: { high: q / 100 } });

test("$2 and $10 a task are far apart, also when most models in the lists cost cents", () => {
  const cents = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`small-${i}`, { ...same(i), costTask: { high: 0.01 + i / 1000 } }]));
  const aa = bench({ ...cents, "claude-opus-5-5": { ...same(55), costTask: { high: 10 } }, "claude-sonnet-5-5": { ...same(54), costTask: { high: 2 } } });
  const rows = go({ role: "manager", aa, models: [model("c:claude-opus-5-5"), model("c:claude-sonnet-5-5")] });
  assert.equal(rows[0].model, "claude-sonnet-5-5");
  assert.ok(rows[0].parts.cheap - rows[1].parts.cheap > 0.3);
});

test("a near tie goes to the cheaper model, but a model that is clearly less good doesn't win on price", () => {
  const first = (q) => go({ role: "manager", difficulty: "hard", need: "worker/hard", models: [model("c:claude-opus-5-5"), model("c:claude-sonnet-5-5")],
    aa: bench({ low: same(5), mid: same(30), also: same(45), "claude-opus-5-5": { ...same(60), costTask: { high: 5 } }, "claude-sonnet-5-5": { ...same(q), costTask: { high: 2.5 } } }) })[0].model;
  assert.equal(first(58), "claude-sonnet-5-5");
  assert.equal(first(40), "claude-opus-5-5");
});

test("a measure only one of them has doesn't count against that one", () => {
  const many = Object.fromEntries([5, 20, 30, 40].map((q) => [`m${q}x`, { ...same(q), hallu: { "": 20 - q / 4 } }]));
  const aa = bench({ ...many, "claude-opus-5-5": { ...same(61), hallu: { "": 19 } }, "gemini-4-neon": same(60) });
  assert.equal(go({ role: "council", aa, models: [model("c:claude-opus-5-5"), model("g:gemini-4-neon")] })[0].model, "claude-opus-5-5");
});

test("a level asked for holds while the others are still left to MnM", () => {
  const auto = { council: "auto", manager: "auto", worker: { easy: "auto", medium: "auto", hard: "auto" } };
  const effort = (e) => rank({ role: "manager", need: "quick", config: merge(DEFAULTS, { effort: { ...auto, ...e } }), models: [model("c:claude-opus-5-5")] })[0].effort;
  assert.equal(effort({ manager: "medium" }), "medium");
  assert.equal(effort({}), "high");
  assert.deepEqual(withLevel(merge(DEFAULTS, { effort: auto }), "low").effort, LEVELS.low);
});

test("a second try is building: it thinks as hard as hard work needs and goes by the record of hard work", () => {
  const record = { "a:claude-opus-5-5|hard": { n: 4, passed: 4, seconds: [] }, "b:claude-opus-5-5|review": { n: 9, passed: 0, seconds: [] } };
  const config = merge(DEFAULTS, { effort: { manager: "low" } });
  const [r] = go({ role: "manager", difficulty: "hard", need: "worker/hard", config, record, models: [model("b:claude-opus-5-5")] });
  assert.deepEqual([r.effort, r.own.n, r.own.passed], ["high", 4, 4]); // also from another account
  assert.equal(go({ role: "manager", record, models: [model("b:claude-opus-5-5")] })[0].own, null);
});

test("having worked for us doesn't make a model slow: its time is held against what such a job usually takes", () => {
  const at = (seconds, other) => go({ role: "worker", difficulty: "hard", models: [model("c:claude-sonnet-5-5")], record: {
    "c:claude-sonnet-5-5|hard": { n: 3, passed: 3, seconds }, "g:gemini-4-neon|hard": { n: 3, passed: 3, seconds: other } } })[0].parts.speed;
  assert.equal(at([600, 600, 600], [600, 600, 600]), 0.5);
  assert.ok(at([300, 300, 300], [1200, 1200, 1200]) > 0.5);
  assert.ok(at([1200, 1200, 1200], [300, 300, 300, 300]) < 0.5);
});

test("a busy hour is no reason to switch while more than half of a limit is left", () => {
  const s = (left, ahead) => go({ role: "manager", models: [{ ...model("c:claude-opus-5-5"), quota: { left, ahead } }] })[0].parts.pace;
  assert.equal(s(60, 99), s(100, 99));
  assert.ok(s(25, 99) < s(60, 99));
});

test("a free model without the level asked for thinks longer, not shorter", () => {
  const free = { ...model("o:deepseek-a-free", null), free: true, efforts: ["low", "high", "max"] };
  const at = (difficulty) => go({ role: "worker", difficulty, models: [free] })[0].effort;
  assert.deepEqual([at("easy"), at("medium"), at("hard")], ["low", "high", "high"]);
});

test("another model is another model, not the same one on a second account", () => {
  const models = [model("a:claude-opus-5-5"), model("b:claude-opus-5-5"), model("a:claude-sonnet-5-5")];
  assert.deepEqual(go({ role: "manager", models, exclude: ["a:claude-opus-5-5"] }).map((r) => r.model), ["claude-sonnet-5-5"]);
});

test("what the planner chose isn't taken when that model turned out much worse", () => {
  const models = [model("o:deepseek-a-free", null), model("c:claude-sonnet-5-5", 80)];
  const at = (passed) => choose(go({ role: "worker", difficulty: "easy", models, record: { "o:deepseek-a-free|easy": { n: 6, passed, seconds: [] } } }), "o:deepseek-a-free").model.model;
  assert.equal(at(6), "deepseek-a-free");
  assert.equal(at(0), "claude-sonnet-5-5");
});

test("the account with more quota left gets the routine work, though the other model is a little stronger", () => {
  const aa = bench({ low: same(5), mid: same(30), "claude-opus-5-5": { ...same(50), costTask: { high: 1 } }, "gemini-4-neon": { ...same(54), costTask: { high: 1 } } });
  const models = [{ ...model("c:claude-opus-5-5"), quota: { left: 90, ahead: 5 } }, { ...model("g:gemini-4-neon"), quota: { left: 32, ahead: 5 } }];
  const rows = go({ role: "manager", aa, models });
  assert.equal(rows[0].model, "claude-opus-5-5");
  assert.match(reason(rows), /more quota left \(90% against 32%\)/);
  // The council gets the strongest: a little quota matters little there.
  assert.equal(go({ role: "council", aa, models })[0].model, "gemini-4-neon");
});

test("one run spreads its jobs: a model that already has work gives the next job to another, the council excepted", () => {
  const aa = bench({ low: same(5), "a-one": { ...same(40), costTask: { high: 0.5 } }, "b-two": { ...same(38), costTask: { high: 0.5 } }, "c-three": { ...same(37), costTask: { high: 0.5 } } });
  const models = [model("x:a-one", 80, { family: "x" }), model("y:b-two", 80, { family: "y" }), model("z:c-three", 80, { family: "z" })];
  const first = (busy, role = "worker") => go({ role, difficulty: "easy", models, aa, busy, config: { ...DEFAULTS, only: ["*"] } })[0].model;
  assert.equal(first([]), "a-one");
  const one = { model: "a-one", family: "x" };
  assert.equal(first([one, one]), "b-two");
  assert.equal(first([one, one, { model: "b-two", family: "y" }, { model: "b-two", family: "y" }]), "c-three");
  assert.equal(first([one, one, one], "council"), "a-one");
  assert.match(reason(go({ role: "worker", difficulty: "easy", models, aa, busy: [one, one], config: { ...DEFAULTS, only: ["*"] } })), /a-one is already busy in this run/);
});

test("price counts by role: the frontier model leads the council, a cheaper one that is nearly as good manages", () => {
  const aa = bench({ low: same(5), mid: same(30), "claude-opus-5-5": { ...same(60), costTask: { high: 6 } }, "claude-sonnet-5-5": { ...same(56), costTask: { high: 1.2 } } });
  const models = [model("c:claude-opus-5-5", 80), model("c:claude-sonnet-5-5", 80)];
  assert.equal(go({ role: "council", aa, models })[0].model, "claude-opus-5-5");
  const rows = go({ role: "manager", aa, models });
  assert.equal(rows[0].model, "claude-sonnet-5-5");
  assert.match(reason(rows), /^claude-sonnet-5-5 over the stronger claude-opus-5-5: cheaper.*; routine work for a strong model/);
  assert.doesNotMatch(reason(rows), /\n/);
});

test("the user's own picks still decide who may work: spreading never brings in a model they left out", () => {
  const models = [model("c:claude-opus-5-5", 80), model("c:claude-sonnet-5-5", 80), model("g:gemini-4-neon", 80)];
  const busy = Array(6).fill({ model: "claude-opus-5-5", family: "anthropic" });
  assert.deepEqual(go({ role: "manager", models, busy, config: { ...DEFAULTS, only: ["claude-opus-5-5"] } }).map((r) => r.model), ["claude-opus-5-5"]);
  assert.ok(!go({ role: "manager", models, busy, config: { ...DEFAULTS, off: ["gemini-4-neon"] } }).some((r) => r.model === "gemini-4-neon"));
});

test("the Wildcard is one of the council until somebody is picked for it, and best another family than the Lead", () => {
  const all = [model("c:claude-opus-5-5"), model("g:gemini-4-neon"), model("c:claude-haiku-5-5")];
  const bold = (o = {}, config = {}) => go({ role: "wildcard", models: all, config: merge(DEFAULTS, config), ...o }), ids = (rows) => rows.map((r) => r.model);
  assert.equal(kindOf("wildcard"), "council");
  assert.deepEqual(ids(bold()).sort(), ["claude-opus-5-5", "gemini-4-neon"]);
  assert.deepEqual([bold()[0].need, bold()[0].role], ["wildcard", "council"]);
  assert.equal(bold({ avoidFamilies: ["anthropic"] })[0].model, "gemini-4-neon");
  assert.equal(bold({ avoidFamilies: ["google"] })[0].model, "claude-opus-5-5");
  // No Gemini on this computer: nobody names one, and the Lead's own family is better than nobody.
  assert.deepEqual(ids(bold({ models: [all[0]], avoidFamilies: ["anthropic"] })), ["claude-opus-5-5"]);
  assert.deepEqual(ids(bold({ models: [] })), []);
  assert.deepEqual(ids(bold({}, { roles: { wildcard: ["claude-haiku-5-5"] } })), ["claude-haiku-5-5"]);
  assert.deepEqual(ids(bold({}, { only: ["claude-haiku-5-5"] })), ["claude-haiku-5-5"]);
  assert.equal(bold({}, { effort: { council: "medium" } })[0].effort, "medium");
  const { wildcard, ...old } = DEFAULTS.roles;
  assert.equal(go({ role: "wildcard", models: all, config: { ...DEFAULTS, roles: old } }).length, 2, "settings from before there was one");
});

test("a tiny sample of failures doesn't slash a model by 60%, and easy failures don't tank proven medium performance", () => {
  const models = [model("c:claude-sonnet-5-5", 80), model("o:deepseek-flash-free", null, { free: true })];
  const noRecord = go({ role: "worker", difficulty: "hard", models }).find((r) => r.model === "claude-sonnet-5-5");
  const threeFails = go({ role: "worker", difficulty: "hard", models, record: { "c:claude-sonnet-5-5|hard": { n: 3, passed: 0, seconds: [] } } }).find((r) => r.model === "claude-sonnet-5-5");
  // Previously n>=3 slapped a 0.4x cliff multiplier on top of the Bayesian prior drop; Wilson upper-bound damping is gentler.
  assert.ok(threeFails.parts.ci.high > 0.4 && threeFails.parts.ci.high < 0.6);
  const wilsonFactor = 0.55 + 0.45 * threeFails.parts.ci.high;
  assert.ok(wilsonFactor > 0.7, `expected Wilson damping factor > 0.7, got ${wilsonFactor}`);
  assert.ok(threeFails.score > noRecord.score * 0.4, `0/3 should stay above old 0.4x cliff, got ${threeFails.score} vs ${noRecord.score}`);

  // Easy 0/4 must not outweigh strong direct medium 5/6 evidence.
  const medClean = go({ role: "worker", difficulty: "medium", models, record: { "o:deepseek-flash-free|medium": { n: 6, passed: 5, seconds: [] } } }).find((r) => r.model === "deepseek-flash-free");
  const medWithEasyFails = go({ role: "worker", difficulty: "medium", models, record: { "o:deepseek-flash-free|medium": { n: 6, passed: 5, seconds: [] }, "o:deepseek-flash-free|easy": { n: 4, passed: 0, seconds: [] } } }).find((r) => r.model === "deepseek-flash-free");
  assert.ok(medWithEasyFails.parts.quality > 0.6, `expected direct medium evidence to dominate, got ${medWithEasyFails.parts.quality}`);
  assert.ok(medWithEasyFails.score >= medClean.score * 0.7, `easy noise dropped medium score too sharply: ${medWithEasyFails.score} vs ${medClean.score}`);

  // Deterministic exploration bonus applies to under-sampled promising non-council models once peers have real data.
  const explored = go({ role: "worker", difficulty: "hard", models, record: { "c:claude-sonnet-5-5|hard": { n: 10, passed: 8, seconds: [] } } }).find((r) => r.model === "deepseek-flash-free");
  assert.ok(explored.parts.explore > 0);
  const councilNoExplore = go({ role: "council", models, record: { "c:claude-sonnet-5-5|review": { n: 10, passed: 8, seconds: [] } } }).find((r) => r.model === "deepseek-flash-free");
  assert.equal(councilNoExplore?.parts.explore ?? 0, 0);
});

test("routeWorker sends only tiny isolated easy tasks to cheap workers, the rest to frontier models, and a second try at full strength", () => {
  const tiny = { role: "worker", need: "worker/easy", full: false, tiny: true }, medium = { role: "manager", need: "worker/medium", full: false, tiny: false };
  assert.deepEqual(routeWorker("easy", ["a.js"], 0), tiny);
  assert.deepEqual(routeWorker("easy", ["a.js", "b.js"], 0), tiny);
  // Broad or unscoped easy tasks go to a frontier model instead of a weak one.
  assert.deepEqual(routeWorker("easy", ["a.js", "b.js", "c.js"], 0), medium);
  assert.deepEqual(routeWorker("easy", [], 0), medium);
  assert.deepEqual(routeWorker("medium", ["a.js"], 0), medium);
  assert.deepEqual(routeWorker("hard", ["a.js"], 0), { ...medium, need: "worker/hard" });
  assert.deepEqual(routeWorker("easy", ["a.js"], 1), { ...medium, need: "worker/hard", full: true });
});

/** One model that is as good on low, and one that loses a third there. */
const LEVELLED = bench({
  "claude-opus-5-5": { intel: { low: 59, medium: 59, high: 61, max: 65 }, eng: { low: 64, medium: 64, high: 66, max: 70 }, costTask: { low: 1.4, medium: 1.6, high: 2.2, max: 11.5 } },
  "gemini-4-neon": { intel: { low: 39, medium: 51, high: 57 }, eng: { low: 46, medium: 56, high: 61 }, costTask: { low: 1, medium: 2.2, high: 4.4 } },
});
const levels = (o) => Object.fromEntries(go({ aa: LEVELLED, models: [model("c:claude-opus-5-5"), model("g:gemini-4-neon")], ...o }).map((r) => [r.family, r.effort]));

test("a model that is as good with less thinking thinks less, and one that isn't doesn't", () => {
  assert.deepEqual(levels({ role: "council" }), { anthropic: "low", google: "high" });
  assert.deepEqual(levels({ role: "manager", need: "worker/medium" }), { anthropic: "low", google: "medium" });
  assert.deepEqual(levels({ role: "manager", need: "worker/hard", difficulty: "hard" }), { anthropic: "low", google: "high" });
  assert.deepEqual(levels({ role: "council", config: withLevel(DEFAULTS, "max") }), { anthropic: "max", google: "max" }, "a proof gets everything where less isn't as good");
  const [r] = go({ role: "council", aa: LEVELLED, models: [model("c:claude-opus-5-5")] });
  assert.match(r.why, /low reasoning keeps 97% of its high score/);
  assert.equal(r.usd, 1.4, "reckoned with what it costs at that level");
});

test("a second try, a level the user picked and a model nobody measured keep the full level", () => {
  assert.equal(levels({ role: "manager", need: "worker/hard", difficulty: "hard", full: true }).anthropic, "high");
  assert.equal(levels({ role: "council", config: merge(DEFAULTS, { effort: LEVELS.high }) }).anthropic, "high");
  assert.equal(levels({ role: "council", aa: bench({ "claude-opus-5-5": { intel: { high: 61 } } }) }).anthropic, "high");
  // A level MnM asks for itself adapts too, unless the user picked one.
  assert.equal(levels({ role: "council", config: thinking(DEFAULTS, "council", "medium") }).anthropic, "low");
  assert.equal(levels({ role: "council", config: thinking(merge(DEFAULTS, { effort: LEVELS.high }), "council", "medium") }).anthropic, "medium");
});

test("where our own jobs mostly failed with less thinking, it thinks more again", () => {
  const at = (passed) => levels({ role: "manager", need: "worker/hard", difficulty: "hard", record: { "c:claude-opus-5-5|hard": { n: 4, passed, seconds: [], levels: { low: { n: 4, passed } } } } }).anthropic;
  assert.equal(at(4), "low");
  assert.equal(at(1), "medium");
});

test("whoever checks comes from another company than the Lead, also one short of quota, and from the same one only when nobody else is left", () => {
  const lead = model("c:claude-opus-5-5", 90), low = model("g:gemini-4-neon", 12), config = merge(DEFAULTS, { roles: { reviewer: ["claude-*", "gemini-*"] } });
  const who = (models) => go({ role: "reviewer", need: "council", config, models, other: lead.family }).map((r) => r.model);
  assert.ok(12 < DEFAULTS.quotaFloor.council && 12 >= DEFAULTS.quotaFloor.worker);
  assert.deepEqual(who([lead, low]), ["gemini-4-neon"]);
  assert.deepEqual(who([lead, model("g:gemini-4-neon", 2)]), ["claude-opus-5-5"], "nothing left there");
  assert.deepEqual(who([lead]), ["claude-opus-5-5"]);
});

// ---- Models that run out of time ----

/** Two that are about as good, the first a little better, and one that is much worse. */
const PAIR = bench({
  "claude-opus-5-5": { intel: { high: 62 }, eng: { high: 62 }, costTask: { high: 3 }, tps: { high: 80 } },
  "gemini-4-neon": { intel: { high: 60 }, eng: { high: 60 }, costTask: { high: 3 }, tps: { high: 80 } },
  "gemini-4-hydrogen": { intel: { high: 20 }, eng: { high: 20 }, costTask: { high: 3 }, tps: { high: 80 } },
});
const OPUS = model("c:claude-opus-5-5", 80), NEON = model("g:gemini-4-neon", 80), WEAK = model("g:gemini-4-hydrogen", 80);
/** The record after these turns of one model, oldest first: "late" or "ok", each `days` ago. Written and read as a run does it. */
const after = (turns, { days = 0, of = "c:claude-opus-5-5", project, ask = project, ...more } = {}) => withHome({}, () => {
  turns.forEach((t, i) => recordJob({ at: new Date(Date.now() - days * 86400000 - (turns.length - i) * 1000).toISOString(), model: of, role: "worker", difficulty: "hard", ok: t === "ok", seconds: t === "ok" ? 900 : 2720, ...(t === "late" && { late: true }), ...(project && { project }), ...more }));
  return readRecord(ask);
});
const EVEN = merge(DEFAULTS, { roles: { manager: ["*"] } }); // no order of the user's between them
const hard = (record, o = {}) => go({ config: EVEN, role: "manager", need: "worker/hard", difficulty: "hard", aa: PAIR, models: [OPUS, NEON], record, ...o });
const names = (rows) => rows.map((r) => r.model);

test("two turns out of time put a model below one that is about as good, one doesn't, and its quality stays the same", async () => {
  const clean = hard({}), one = hard(await after(["late"])), two = hard(await after(["late", "late"]));
  assert.deepEqual(names(clean), ["claude-opus-5-5", "gemini-4-neon"]);
  assert.deepEqual(names(one), names(clean));
  assert.deepEqual(names(two), ["gemini-4-neon", "claude-opus-5-5"]);
  assert.deepEqual([two[1].parts.quality, two[1].score, two[1].own], [clean[0].parts.quality, clean[0].score, null]);
  assert.equal(choose(two, OPUS.id).id, NEON.id, "the planner chose before the first job came back");
  assert.match(menu(two), /claude-opus-5-5: .*ran out of time in 2 of 2 long jobs$/m);
  assert.match(two[1].why, /ran out of time in 2 of 2 long jobs/);
  assert.match(reason(two), /claude-opus-5-5 ran out of time in 2 of 2/);
  // Two of six is an accident, and a hard job says nothing about an easier one.
  assert.deepEqual(names(hard(await after(["late", "late", "ok", "ok", "ok", "ok"]))), names(clean));
  assert.equal(lateness(await after(["late", "late"]), "claude-opus-5-5", "medium", "medium"), null);
  assert.equal(lateness(await after(["late", "late"], { difficulty: "easy" }), "claude-opus-5-5", "easy", "low"), null, "easy jobs are short");
});

test("a model that runs out of time keeps the job when it is the only good one, or the user picked it", async () => {
  const record = await after(["late", "late", "late"]);
  assert.deepEqual(names(hard(record, { models: [OPUS, WEAK] })), ["claude-opus-5-5", "gemini-4-hydrogen"]);
  assert.equal(choose(hard(record, { models: [OPUS, WEAK] }), OPUS.id).honoured, true);
  assert.deepEqual(names(hard(record, { config: { ...EVEN, only: ["claude-opus-5-5"] } })), ["claude-opus-5-5"]);
  const both = { ...record, turns: [...record.turns, ...(await after(["late", "late"], { of: NEON.id })).turns] };
  assert.deepEqual(names(hard(both)), ["claude-opus-5-5", "gemini-4-neon"], "nobody is in time, so the better one");
});

test("running out of time fades: with days, and sooner with turns that are in time again", async () => {
  const slow = async (...a) => !!lateness(await after(...a), "claude-opus-5-5", "hard", "high")?.slow;
  assert.equal(await slow(["late", "late"], { days: 4 }), true);
  assert.equal(await slow(["late", "late"], { days: 6 }), false);
  assert.equal(await slow(["late", "late", "late", "late"], { days: 6 }), true, "more of it lasts longer");
  assert.equal(await slow(["late", "late", "late", "late"], { days: 13 }), false);
  assert.equal(await slow(["late", "late", "late", "ok", "ok", "ok"]), false, "three each, and the new ones weigh more");
  assert.equal(await slow(["ok", "ok", "ok", "late", "late", "late"]), true);
});

test("this project counts alone once it has two turns, before that all of them do", async () => {
  const at = async (ask) => { const l = lateness(await after(["late", "late"], { project: "/a", ask }), "claude-opus-5-5", "hard", "high"); return [l.here, l.slow]; };
  assert.deepEqual(await at("/a"), [true, true]);
  assert.deepEqual(await at("/b"), [false, true]);
  // Two here, and then eight in time elsewhere: only over all projects that is an accident.
  const mixed = (ask) => withHome({}, () => {
    for (const [i, project] of ["/a", "/a", ...Array(8).fill("/b")].entries()) recordJob({ at: new Date(Date.now() - 60000 + i * 1000).toISOString(), model: OPUS.id, difficulty: "hard", ok: project !== "/a", seconds: 900, project, ...(project === "/a" && { late: true }) });
    return readRecord(ask);
  });
  assert.match(menu(hard(await mixed("/a"))), /ran out of time in 2 of 2 long jobs here/);
  assert.deepEqual([await mixed("/a"), await mixed()].map((r) => lateness(r, OPUS.model, "hard", "high").slow), [true, false]);
});

test("a late turn is no failed job, one whose work was fine all the same is a passed one, and older records are read as what they were", (t) => withHome({}, () => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-24T12:00:00Z") });
  recordJob({ model: OPUS.id, difficulty: "hard", ok: false, seconds: 2720, late: true });
  assert.deepEqual(Object.keys(readRecord()), ["turns"]);
  assert.equal(fs.existsSync(path.join(process.env.MNM_HOME, "scoreboard.jsonl")), false, "whoever counts failures there doesn't see it");
  recordJob({ model: OPUS.id, difficulty: "hard", ok: true, seconds: 2720, late: true });
  const { turns, ...rest } = readRecord();
  assert.deepEqual([rest[`${OPUS.id}|hard`].n, rest[`${OPUS.id}|hard`].passed, turns.map((x) => x.late)], [1, 1, [true, true]]);
  recordJob({ at: "2026-12-23T12:00:00.000Z", model: NEON.id, difficulty: "hard", ok: false, seconds: 2720 });
  assert.deepEqual([readRecord()[`${NEON.id}|hard`], readRecord().turns.filter((x) => x.late).length], [undefined, 3]);
}));

test("a model out of time first thinks less, where that is known to be faster and good enough, and the user's level holds", async () => {
  const at = (low, cost) => bench({ "claude-opus-5-5": { intel: { low, high: 60 }, eng: { low, high: 60 }, costTask: { low: cost, high: 3 }, tps: { high: 80 } }, "gemini-4-neon": { intel: { high: 60 }, eng: { high: 60 }, costTask: { high: 3 }, tps: { high: 80 } } });
  const record = await after(["late", "late"], { effort: "high" }), opus = (o) => hard(record, o).find((r) => r.model === "claude-opus-5-5");
  assert.equal(hard({}, { aa: at(50, 1) }).find((r) => r.model === "claude-opus-5-5").effort, "high");
  const eased = opus({ aa: at(50, 1) });
  assert.deepEqual([eased.effort, eased.yields, eased.late], ["low", undefined, null]);
  assert.match(eased.why, /low reasoning, because it ran out of time in 2 of 2 long jobs on high/);
  assert.deepEqual([opus({ aa: at(40, 1) }).effort, opus({ aa: at(40, 1) }).yields], ["high", true], "not good enough there");
  assert.equal(opus({ aa: at(50, 3) }).effort, "high", "not known to be faster");
  assert.equal(opus({ aa: at(50, 1), config: merge(EVEN, { effort: LEVELS.high }) }).effort, "high");
  const still = hard(await after(["late", "late"], { effort: "low" }), { aa: at(50, 1) }).find((r) => r.model === "claude-opus-5-5");
  assert.deepEqual([still.effort, still.yields], ["high", true], "late on low is late on high");
});

test("a second try after one that ran out of time never thinks harder than that one", () => {
  const second = (late, effort, config = EVEN) => { const { role, need, full } = routeWorker("hard", ["a.js"], 1, late, effort); return hard({}, { role, need, full, config })[0].effort; };
  assert.equal(second(false, "low"), "high");
  for (const effort of ["low", "medium", "high"]) assert.equal(second(true, effort), effort);
  assert.equal(second(true, "medium", merge(EVEN, { effort: LEVELS.high })), "medium");
  assert.equal(routeWorker("hard", [], 1, true).full, false);
});

test("without T3 Code Claude's own aliases stand for the newest models, and pass every list that takes newer ones", async () => {
  // A stand-in for the program: it answers with what it was started with.
  const dir = folder({ "p.cjs": 'console.log(JSON.stringify({ result: process.argv.slice(2).join(" ") }))', "claude.cmd": `@"${process.execPath}" "%~dp0p.cjs" %*\r\n` });
  fs.writeFileSync(path.join(dir, "claude"), `#!/bin/sh\nexec "${process.execPath}" "${dir}/p.cjs" "$@"\n`, { mode: 0o755 });
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH"), old = process.env[key];
  process.env[key] = dir + path.delimiter + old;
  let models;
  try {
    models = usual();
    assert.match((await askDirect(models[0], "x")).text, /--model haiku/);
  } finally { process.env[key] = old; }
  assert.deepEqual(models.map((m) => m.alias), ["haiku", "sonnet"]);
  assert.ok(!models.some((m) => /\d/.test(m.id)));
  const aa = bench({ "claude-haiku-4-5-20251001": { intel: { "": 20 } }, "claude-haiku-5-5": { intel: { "": 45 } }, "claude-sonnet-5-5": { intel: { "": 55 } } });
  const rows = go({ role: "worker", need: "quick", models, aa });
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r) => r.alias === "haiku").aa.quality, 45);
});
