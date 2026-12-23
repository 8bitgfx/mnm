// What a run used: from T3 Code's own database, with its price list, and from Claude's log for a turn that was cut off.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { note } from "../mnm/run/runs.mjs";
import { byModel, inWords, line, priceOf, spend, worth, owners } from "../mnm/reports/spend.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-spend-")), data = path.join(dir, "t3", "userdata");
Object.assign(process.env, { MNM_HOME: path.join(dir, "mnm"), T3CODE_HOME: path.join(dir, "t3"), CLAUDE_CONFIG_DIR: path.join(dir, "claude") });
fs.mkdirSync(data, { recursive: true });
after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
fs.writeFileSync(path.join(data, "usage-model-rates.json"), JSON.stringify({ document: {
  "big-1": { input_cost_per_token: 4e-6, output_cost_per_token: 2e-5, cache_read_input_token_cost: 4e-7, cache_creation_input_token_cost: 5e-6, cache_creation_input_token_cost_above_1hr: 8e-6 },
  "reseller/fast-2": { input_cost_per_token: 9, output_cost_per_token: 9 }, "gemini/fast-2": { input_cost_per_token: 1e-6, output_cost_per_token: 2e-6 }, "x/no-price": {},
} }));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test("a model is priced as what it is: its maker's price, whatever its reasoning level, and nothing when free", () => {
  assert.equal(priceOf("google:fast-2-xhigh").input_cost_per_token, 1e-6);
  assert.equal(priceOf("opencode/fast-2-free").output_cost_per_token, 0);
  assert.equal(priceOf("nobody-knows"), null); assert.equal(priceOf("no-price"), null);
  near(worth({ input: 1e6, cached: 1e6, written: 1e6, output: 1e6 }, priceOf("big-1"), true), 4 + 0.4 + 8 + 20);
});

test("every AI's tokens, worth and context, also of a turn that was cut off; what nobody counted is said", async (t) => {
  let sql;
  try { sql = await import("node:sqlite"); } catch { return t.skip("this Node has no SQLite"); }
  const db = new sql.DatabaseSync(path.join(data, "statev2.sqlite"));
  db.exec("CREATE TABLE workflow_steps (run_id, name, thread_id); CREATE TABLE orchestration_v2_projection_provider_turns (thread_id, started_at, payload_json); CREATE TABLE orchestration_v2_projection_provider_threads (thread_id, payload_json);");
  const turn = (thread, started, o) => db.prepare("INSERT INTO orchestration_v2_projection_provider_turns VALUES (?, ?, ?)").run(thread, started, JSON.stringify({ providerThreadId: `p-${thread}`, startedAt: started, completedAt: `${started.slice(0, -4)}999Z`, ...o }));
  const step = (name, thread, native) => {
    db.prepare("INSERT INTO workflow_steps VALUES ('wf1', ?, ?)").run(name, thread);
    db.prepare("INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?)").run(thread, JSON.stringify({ id: `p-${thread}`, nativeThreadRef: { nativeId: native }, contextUsage: { usedTokens: 500, maxTokens: 1000 } }));
  };
  const lost = { turnTokenUsage: { usageStatus: "unavailable" } }, claude = { nativeTurnRef: { driver: "claudeAgent" }, model: "big-1" };
  step("lead", "t1", "s1"); step("referee", "t2", "s2"); step("other", "t3", "s3");
  turn("t1", "2026-01-01T00:00:00.000Z", { model: "fast-2-high", turnTokenUsage: { usageStatus: "complete", inputTokens: 1000, cachedInputTokens: 600, outputTokens: 50 } });
  turn("t2", "2026-01-01T00:00:01.000Z", { ...claude, ...lost, tokenUsage: { usedTokens: 700, maxTokens: 1000 } });
  turn("t2", "2026-01-01T00:00:03.000Z", { ...claude, turnTokenUsage: { usageStatus: "complete", inputTokens: 10, cachedInputTokens: 0, cacheCreationTokens: 4, outputTokens: 1 } });
  turn("t3", "2026-01-01T00:00:05.000Z", { ...lost, model: "nobody-knows", nativeTurnRef: { driver: "codex" } });
  db.close();
  const said = (id, at, u) => JSON.stringify({ type: "assistant", timestamp: at, message: { id, usage: u } });
  fs.mkdirSync(path.join(dir, "claude/projects/p"), { recursive: true });
  fs.writeFileSync(path.join(dir, "claude/projects/p/s2.jsonl"), [
    said("m1", "2026-01-01T00:00:01.100Z", { input_tokens: 1, output_tokens: 2 }),
    said("m1", "2026-01-01T00:00:01.200Z", { input_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20, output_tokens: 7 }),
    said("m2", "2026-01-01T00:00:03.100Z", { input_tokens: 9999 }), // the next turn, which T3 Code counted itself
  ].join("\n"));
  note("r", { type: "start", runId: "wf1" });
  note("r", { type: "thinking", who: "Lead", model: "g:fast-2", step: "lead" });
  note("r", { type: "said", who: "Referee", model: "c:big-1", thread: "t2" });
  const s = await spend("r"), of = (who) => s.agents.find((a) => a.who === who);
  assert.deepEqual([of("Lead").input, of("Lead").cached, of("Lead").tokens], [400, 600, 1050]);
  near(of("Lead").usd, 1000e-6 + 50 * 2e-6); // no price for the cache, so it counts in full
  assert.deepEqual([of("Referee").input, of("Referee").cached, of("Referee").written, of("Referee").output], [11, 100, 24, 8]);
  assert.deepEqual([of("Referee").context.used, of("Lead").context.used], [700, 500]);
  assert.match(line(s.models.find((m) => m.tokens === 0)), /1 AI: tokens not counted$/); // not "0 tokens, $0.00"
  assert.equal(s.missing, 1); assert.equal(s.total.tokens, 1050 + 143);
  assert.match(inWords(s), /at least 1k tokens .*worth at least \$0\.00/); assert.match(line(s.models.find((m) => m.model === "c:big-1")), /^c:big-1, 1 AI: 143 tokens, \$0\.00$/);
});

test("what was used is added up for each model, whoever ran on it", () => {
  const a = (who, model, tokens, usd, missing = 0) => ({ who, model, tokens, cached: tokens / 2, usd, missing });
  assert.deepEqual(byModel([a("Lead", "fast", 100, 1), a("Part one", "big", 50, 4, 1), a("Part two", "fast", 300, 2), a("Part three", "odd", 10, null)]), [
    { model: "big", used: 1, tokens: 50, cached: 25, usd: 4, missing: 1 }, { model: "fast", used: 2, tokens: 400, cached: 200, usd: 3, missing: 0 }, { model: "odd", used: 1, tokens: 10, cached: 5, usd: null, missing: 0 },
  ]);
});

test("without T3 Code's database there are no numbers, and nothing breaks", async () => {
  process.env.T3CODE_HOME = path.join(dir, "gone");
  assert.equal(await spend("r"), null); assert.equal(await spend("no-such-run"), null);
});

test("the Librarian's tokens are the Librarian's, not those of an AI without a name or a price", () => {
  const who = owners([
    { type: "cards", who: "Librarian", model: "opencode:deepseek-flash-free", thread: "t1", files: 3 },
    { type: "job", label: "Add it", model: "claude:claude-opus-5-5", step: "1-core add 0" },
  ], new Map([["1-core add 0", "t2"]]));
  assert.deepEqual(who.get("t1"), { who: "Librarian", model: "opencode:deepseek-flash-free" });
  assert.equal(who.get("t2").who, "Add it");
  assert.equal(byModel([{ ...who.get("t1"), tokens: 5, cached: 0, usd: 0, missing: 0 }])[0].model, "opencode:deepseek-flash-free");
});
