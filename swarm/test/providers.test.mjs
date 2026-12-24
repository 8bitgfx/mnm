import assert from "node:assert/strict";
import { test } from "node:test";
import { isLimit, pause, paused, quotaFor, readModels, resetIn, usageNote } from "../mnm/models/providers.mjs";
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
  for (const place of ["    at run (src/app.js:429:3)", "tests/test_a.py:429: AssertionError", "error on line 429"]) assert.ok(!isLimit(place), `${place}: a place in a file is no limit, and must not pause a provider`);
  for (const said of ["API Error: 429", '{"status":429,"error":"slow down"}', "HTTP/1.1 429"]) assert.ok(isLimit(said), said);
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

test("Claude's own words for a limit are understood, with the moment it ends", () => {
  const at = (text, now = "2026-12-15T12:00:00Z") => { const t = resetIn(text, Date.parse(now)); return t && new Date(t).toISOString(); };
  for (const [text, ends] of [
    ["You've hit your weekly limit \u00b7 resets 6am (Europe/Paris)", "2026-12-16T05:00:00.000Z"],
    ["You've hit your 5-hour limit \u00b7 resets 5:30pm (Europe/Paris)", "2026-12-15T16:30:00.000Z"],
    ["You've hit your weekly limit \u00b7 resets Dec 23, 12am (America/New_York)", "2026-12-23T05:00:00.000Z"],
    ["You've hit your Fable limit \u00b7 resets Jan 2, 6am (Asia/Kolkata). Switch to another model to continue.", "2027-01-02T00:30:00.000Z"],
    ["You've reached your Fable limit. Run /usage-credits to continue or switch models with /model.", null],
    ["You've hit your weekly limit \u00b7 resets 6am (Nowhere/Land)", null],
  ]) { assert.ok(isLimit(text), text); assert.equal(at(text), ends, text); }
  assert.equal(at("You've hit your 5-hour limit \u00b7 resets 11am (UTC)"), null, "heard an hour late: over already, not tomorrow");
  assert.equal(at("You've hit your weekly limit \u00b7 resets 6am (Europe/Paris)", "2027-03-27T12:00:00Z"), "2027-03-28T04:00:00.000Z", "the clocks change that night");
  assert.equal(at("You've hit your session limit \u00b7 resets 11am (UTC)"), null, "the same limit by another name");
  for (const s of ["context window", "output token", "max turns"]) assert.ok(!isLimit(`You've reached your ${s} limit`), `${s}: another AI or an hour's wait doesn't help`);
  assert.ok(!isLimit("The page hit your speed goal") && !isLimit("Keep to the limit of 200 lines"));
});

test("a limit of one model leaves the provider's other models at work", () => withHome({}, () => {
  const slugs = ["claude-fable-5-2", "claude-opus-5-5"], d = folder({ "claude.json": { enabled: true, status: "ready", instanceId: "claude", models: slugs.map((slug) => ({ slug })) } });
  const left = (now) => readModels({ dir: d, now }).map((m) => m.model), reason = "You've hit your Fable limit \u00b7 resets Dec 18, 6am (UTC). Switch to another model to continue.";
  pause("claude:claude-fable-5-2", { now: NOW, reason, until: resetIn(reason, NOW) });
  assert.deepEqual(left(NOW + 1000), ["claude-opus-5-5"]);
  assert.equal(readModels({ dir: d, now: NOW + 1000, used: true })[0].until, Date.parse("2026-12-18T06:00:00Z"), "and says when it is back");
  assert.deepEqual(left(Date.parse("2026-12-18T06:01:00Z")), slugs);
  pause("claude:claude-opus-5-5", { now: NOW, reason: "You've hit your weekly limit" });
  assert.deepEqual(left(NOW + 1000), [], "a limit of the whole plan still stops them all");
  assert.deepEqual(Object.keys(paused(NOW + 1000)).sort(), ["claude", "claude:fable"]);
}));

test("a later 'too many requests' doesn't cut short a pause that is known to last longer", () => withHome({}, () => {
  const day = 86400000;
  pause("claude:claude-opus-5-5", { now: NOW, until: NOW + 3 * day, reason: "You've hit your weekly limit" });
  pause("claude:claude-opus-5-5", { now: NOW + 1000, reason: "429 Too Many Requests" }); // a job that started before
  assert.equal(paused(NOW + 2000).claude, NOW + 3 * day);
  pause("claude:claude-opus-5-5", { now: NOW + 3000, until: NOW + day, reason: "usage limit reached" }); // somebody says when
  assert.equal(paused(NOW + 4000).claude, NOW + day);
}));

test("without T3 Code it says what to do", () => {
  assert.throws(() => readModels({ dir: "/nowhere/caches" }), /T3 Code isn't on this computer, or it was never opened: open it/);
});
