import assert from "node:assert/strict";
import { test } from "node:test";
import { isLimit, pause, quotaFor, readModels, usageNote } from "../mnm/providers.mjs";
import { folder, withHome } from "./helpers.mjs";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const days = (n) => new Date(NOW + n * 86400000).toISOString();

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

test("a provider that says its limit is reached is skipped for an hour", () => withHome({}, () => {
  const p = (instanceId) => ({ enabled: true, status: "ready", instanceId, models: [{ slug: "m" }] });
  const d = folder({ "a.json": p("a"), "b.json": p("b") });
  assert.ok(isLimit("429 Too Many Requests") && isLimit("You've hit your usage limit") && !isLimit("The tests failed on line 4290"));
  pause("a:m", { now: NOW });
  assert.deepEqual(readModels({ dir: d, now: NOW + 60000 }).map((m) => m.id), ["b:m"]);
  assert.equal(readModels({ dir: d, now: NOW + 3600001 }).length, 2);
  assert.match(usageNote(p("a"), NOW), /limit/);
}));

test("disabled, broken and signed-out providers are skipped", () => {
  const p = (o) => ({ enabled: true, status: "ready", models: [{ slug: "m" }], ...o });
  const d = folder({ "a.json": p({ instanceId: "a" }), "b.json": p({ enabled: false }), "c.json": p({ auth: { status: "unauthenticated" } }), "d.json": "{broken" });
  assert.deepEqual(readModels({ dir: d, now: NOW }).map((m) => m.id), ["a:m"]);
});
