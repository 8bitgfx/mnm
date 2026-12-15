import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { DEFAULTS, merge, userRules } from "../mnm/config.mjs";
import { ciFile, detect, dodges, failing, problems } from "../mnm/gates.mjs";
import { flips, survivors } from "../mnm/mutate.mjs";
import { familyOf, isLimit, pause, quotaFor, readModels, usageNote } from "../mnm/providers.mjs";
import { choose, menu, pickEffort, rank } from "../mnm/router.mjs";
import { aaFor, benchmarksFor, loadBenchmarks, parseAA } from "../mnm/scores.mjs";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const days = (n) => new Date(NOW + n * 86400000).toISOString();
const tmp = (files) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-t-"));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), typeof t === "string" ? t : JSON.stringify(t)); }
  return d;
};
const model = (id, left, extra = {}) => {
  const [instanceId, m] = id.split(":");
  return { id, instanceId, model: m, name: m, family: familyOf(m), effortId: "effort", efforts: ["low", "medium", "high", "xhigh", "max"], quota: left == null ? null : { left, ahead: 50 }, free: /-free$/.test(m), ...extra };
};
const go = (o) => rank({ config: DEFAULTS, aa: {}, record: {}, ...o });

test("Codex at 10% is not used for the council or managers, but may do small jobs", () => {
  const models = [model("codex:gpt-astra-6.3", 10), model("codex:gpt-sol", 10), model("claude:claude-opus-5-5", 80)];
  assert.ok(!go({ role: "council", models }).some((r) => r.instanceId === "codex"));
  assert.ok(!go({ role: "manager", models }).some((r) => r.instanceId === "codex"));
  const sol = go({ role: "worker", models }).find((r) => r.model === "gpt-sol");
  assert.ok(sol);
  assert.notEqual(sol.effort, "max");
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

test("quota: the tightest window counts, per-model windows only for that model, past resets are full", () => {
  const w = (id, usedPercent, reset) => ({ id, kind: "weekly", label: id, windowDurationMins: 10080, usedPercent, resetsAt: days(reset) });
  const limits = { windows: [w("seven_day", 20, 3), w("seven_day_fable", 95, 3)] };
  assert.equal(quotaFor(limits, "claude-fable-5-2", NOW).left, 5);
  assert.equal(quotaFor(limits, "claude-opus-5-5", NOW).left, 80);
  assert.equal(quotaFor({ windows: [w("seven_day", 99, -1)] }, "claude-opus-5-5", NOW).left, 100);
  assert.equal(quotaFor(undefined, "x", NOW), null);
});

test("quota: Antigravity's Gemini allowance and its Claude and GPT allowance stay apart", () => {
  const limits = { windows: [{ id: "gemini-weekly", usedPercent: 10 }, { id: "3p-weekly", usedPercent: 100 }] };
  assert.equal(quotaFor(limits, "gemini-4-neon", NOW).left, 90);
  assert.equal(quotaFor(limits, "claude-opus-5-5", NOW).left, 0);
});

test("a provider that says its limit is reached is skipped for an hour", () => {
  const before = process.env.MNM_HOME;
  process.env.MNM_HOME = tmp({});
  try {
    const p = (instanceId) => ({ enabled: true, status: "ready", instanceId, models: [{ slug: "m" }] });
    const d = tmp({ "a.json": p("a"), "b.json": p("b") });
    assert.ok(isLimit("429 Too Many Requests") && isLimit("You've hit your usage limit") && !isLimit("The tests failed on line 4290"));
    pause("a:m", NOW);
    assert.deepEqual(readModels(d, NOW + 60000).map((m) => m.id), ["b:m"]);
    assert.equal(readModels(d, NOW + 3600001).length, 2);
    assert.match(usageNote(p("a"), NOW), /limit/);
  } finally { if (before === undefined) delete process.env.MNM_HOME; else process.env.MNM_HOME = before; }
});

test("the user's rules reach the swarm, and a withdrawn one does not", () => {
  const before = process.env.MNM_HOME;
  const row = (o) => JSON.stringify(o);
  process.env.MNM_HOME = tmp({ "rules.jsonl": [row({ op: "add", id: "a", kind: "rule", text: "Always use tabs" }), row({ op: "add", id: "b", kind: "rule", text: "Old" }), row({ op: "retire", id: "b" })].join("\n") });
  try { assert.deepEqual(userRules(tmp({})), ["Always use tabs"]); }
  finally { if (before === undefined) delete process.env.MNM_HOME; else process.env.MNM_HOME = before; }
});

test("disabled, broken and signed-out providers are skipped", () => {
  const p = (o) => ({ enabled: true, status: "ready", models: [{ slug: "m" }], ...o });
  const d = tmp({ "a.json": p({ instanceId: "a" }), "b.json": p({ enabled: false }), "c.json": p({ auth: { status: "unauthenticated" } }), "d.json": "{broken" });
  assert.deepEqual(readModels(d, NOW).map((m) => m.id), ["a:m"]);
});

test("benchmark data: strongest listing wins and dated builds still match", () => {
  const row = (name, q) => ({ name, slug: name.toLowerCase().replace(/\W+/g, "-"), evaluations: { artificial_analysis_intelligence_index: q }, performance_v3: { mean_output_tokens_per_second: 100 }, artificial_analysis_intelligence_index_cost: { cost_per_task: { total_cost: 0.2 } } });
  const aa = parseAA({ data: [row("Claude Opus 5.5 (Low)", 40), row("Claude Opus 5.5 (Max)", 60), row("DeepSeek V4.1 Flash 1214", 45)] });
  assert.equal(aaFor(aa, "claude-opus-5-5").quality, 60);
  assert.equal(aaFor(aa, "opencode/deepseek-v4.1-flash-free").quality, 45);
  assert.equal(aaFor(aa, "claude-opus-5"), null);
});

test("several benchmarks, matched to the reasoning level, explain each pick; a source that fails is skipped", async () => {
  const ai = (name, eng, tps) => ({ name, slug: name.toLowerCase().replace(/\W+/g, "-"), evaluations: { artificial_analysis_intelligence_index: eng, artificial_analysis_engineering_index: eng }, performance_v3: { mean_output_tokens_per_second: tps }, artificial_analysis_intelligence_index_cost: { cost_per_task: { total_cost: 1 } } });
  const body = { data: [ai("Model A (Low)", 10, 200), ai("Model A (Max)", 50, 80), ...[1, 2, 3, 4, 5, 6].map((i) => ai(`Filler ${i}`, 10 + i * 5, 100))], pagination: { has_more: false } };
  process.env.MNM_HOME = tmp({});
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

test("dodging the checks is caught, honest work is not", () => {
  const diff = (file, line) => `+++ b/${file}\n+${line}`;
  for (const [f, l] of [["a.test.js", "it.skip('x', () => {})"], ["t.py", "@pytest.mark.skip"], ["a.ts", "// @ts-ignore"], ["a.js", "/* eslint-disable */"], ["package.json", '"test": "node --test || true"']])
    assert.equal(dodges(diff(f, l), "").length, 1, l);
  assert.equal(dodges("", "D\ttests/a.test.js").length, 1);
  assert.equal(dodges(diff("a.js", "const skip = list.skip(2);"), "M\ta.js\nD\tsrc/old.js").length, 0);
});

test("project checks are found, gaps are listed, and CI runs the same commands", () => {
  const d = tmp({ "package.json": { scripts: { test: "node --test", lint: "eslint ." }, devDependencies: { eslint: "1" } }, "package-lock.json": "{}" });
  const r = detect(d);
  assert.deepEqual(r.checks.map((c) => c.name), ["lint", "test"]);
  assert.deepEqual(r.missing, ["ci"]);
  assert.match(ciFile(d), /npm ci[\s\S]*npm run lint[\s\S]*npm run test/);
  assert.deepEqual(detect(tmp({ "a.txt": "" })).missing, ["test", "ci"]);
  assert.equal(ciFile(tmp({ "a.txt": "" })), null);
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

test("names of failed tests are read from the usual runners, and a flip never touches strings, comments or tests", () => {
  assert.deepEqual(failing("✖ adds (1.2ms)\nnot ok 3 - takes 2\nFAILED tests/test_a.py::test_x - boom\n✖ failing tests:\n--- FAIL: TestGo (0.00s)"), ["adds", "takes 2", "tests/test_a.py::test_x", "TestGo"]);
  const diff = (f, l) => `+++ b/${f}\n@@ -0,0 +7,1 @@\n+${l}`;
  assert.deepEqual(flips(diff("src/a.js", 'if (a > b) say("x > y"); // c < d')), [{ file: "src/a.js", n: 7, at: 5, from: " > ", to: " >= " }]);
  assert.deepEqual(flips(diff("test/a.test.js", "if (a > b) x();")), []);
  assert.equal(flips(diff("a.py", "return total // people  # a > b"))[0].to, " / ", "// divides in Python");
  assert.deepEqual(flips(diff("a.py", "return row * 1000")).map((f) => f.to), [" / "], "a number only when nothing else can change");
  assert.deepEqual(flips(diff("a.js", "const LIMIT = 20;")).map((f) => f.to), ["21"]);
});

test("a change a Python test does notice is never reported as unnoticed", async () => {
  const dir = tmp({ "area.py": "def area(w, h):\n    return 0\n", "check.py": "from area import area\nassert area(3, 2) == 6\n" }), g = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: dir });
  g("init", "-q"); g("add", "."); g("commit", "-qm", "a");
  fs.writeFileSync(path.join(dir, "area.py"), "def area(w, h):\n    big = w + 100\n    return w * h\n");
  g("commit", "-qam", "b");
  const seen = await survivors(dir, "HEAD~1", [{ cmd: "python check.py" }]);
  assert.deepEqual(seen.map((s) => s.split(" ")[0]), ["area.py:2"], "only the line nothing checks");
  assert.match(fs.readFileSync(path.join(dir, "area.py"), "utf8"), /w \+ 100\n    return w \* h/, "and the file is put back");
});

test("lint and type problems are told apart, so a new one is not excused by an old one", () => {
  const eslint = "/w/src/a.js\n  3:5   error    'x' is not defined  no-undef\n  9:5   error    'x' is not defined  no-undef\n  9:9   warning  odd  no-odd\n\n✖ 3 problems (2 errors, 1 warning)\n";
  assert.deepEqual(problems(eslint, "/w"), ["src/a.js: error 'x' is not defined no-undef", "src/a.js: error 'x' is not defined no-undef (2)"]);
  assert.deepEqual(problems("src/a.ts(3,5): error TS2322: Type 'a'.\nsrc/b.ts:9:1 - error TS1005: ';' expected.\n"), ["src/a.ts: error TS2322: Type 'a'.", "src/b.ts: error TS1005: ';' expected."]);
  assert.deepEqual(problems("error: unused variable: `x`\n  --> src/main.rs:3:5\nwarning: meh\n  --> src/main.rs:4:5\n"), ["src/main.rs: error: unused variable: `x`"]);
  assert.deepEqual(problems("F401 [*] `os` imported but unused\n --> a.py:1:8\n"), ["a.py: F401 [*] `os` imported but unused"]);
  assert.deepEqual(problems("everything is broken"), []);
});
