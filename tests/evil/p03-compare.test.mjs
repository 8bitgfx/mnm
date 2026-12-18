// P3: who wins a build, decided by plain code.
import assert from "node:assert/strict";
import { test } from "node:test";
import { rng } from "./help.mjs";

const W = await import("../../swarm/mnm/wildcard.mjs").catch(() => ({}));
const ok = (name, passed) => ({ name, ok: true, ...(passed !== undefined && { passed }) });
const bad = (name, failing, passed, more) => ({ name, ok: false, failing, ...(passed !== undefined && { passed }), ...more });
const gate = (...results) => ({ ok: results.every((r) => r.ok || r.known), results });
const names = (n) => Array.from({ length: n }, (_, i) => `t${i}`);
const who = (s, w) => { const { winner, tie, reason } = W.compareBuild(s, w); assert.ok(typeof reason === "string" && reason.trim(), "a reason in words"); return `${winner}${tie ? " tie" : ""}`; };

test("P3 the counts of a gate: zero is a number, unknown is null, and a known failure is nobody's fault", () => {
  // "scoreGate(gate) returns { allOk, staticOk, testOk, testPassed, testFailed, harshOk, harshPassed, harshFailed, hasHarsh }"
  assert.deepEqual(W.scoreGate(gate(ok("lint"), bad("types", ["x"], undefined, { known: true }), bad("test", names(2), 0), bad("harsh tests", null))),
    { allOk: false, staticOk: true, testOk: false, testPassed: 0, testFailed: 2, harshOk: false, harshPassed: null, harshFailed: null, hasHarsh: true });
  // "true when no `test` check exists", "hasHarsh = Boolean(harsh)", "harshFailed = harsh?.ok ? 0 : Array.isArray(harsh?.failing) ? harsh.failing.length : null"
  assert.deepEqual(W.scoreGate(gate(bad("build", ["b"]))),
    { allOk: false, staticOk: false, testOk: true, testPassed: null, testFailed: null, harshOk: false, harshPassed: null, harshFailed: null, hasHarsh: false });
  // `known` excuses a project's own test ("has `ok || known`"); "harshPassed = Number.isInteger(harsh?.passed) ? harsh.passed : null"
  const s = W.scoreGate(gate(bad("test", names(1), 4, { known: true }), ok("harsh tests", "3")));
  assert.deepEqual([s.testOk, s.testPassed, s.testFailed, s.harshOk, s.harshPassed, s.harshFailed], [true, 4, 1, true, null, 0]);
});

test("P3 the named outcomes: a full pass is a tie, more hidden tests win, a broken check or no build loses", () => {
  const full = gate(ok("lint"), ok("test", 3), ok("harsh tests", 5)), half = gate(ok("lint"), ok("test", 3), bad("harsh tests", names(3), 2));
  // "returns { winner: 'safe', tie: true } when both pass every check and hidden test"
  assert.equal(who(full, full), "safe tie");
  // "returns { winner: 'wildcard', tie: false } when Wildcard passes all checks while safe fails"
  assert.equal(who(half, full), "wildcard"); assert.equal(who(full, half), "safe");
  // "Wildcard passes strictly more hidden tests", although more of them failed too
  assert.equal(who(half, gate(ok("lint"), ok("test", 3), bad("harsh tests", names(9), 3))), "wildcard");
  // "(or fails strictly fewer hidden tests when pass counts are unavailable/equal)"
  const blind = (n) => gate(ok("lint"), bad("harsh tests", names(n)));
  assert.equal(who(blind(3), blind(2)), "wildcard"); assert.equal(who(blind(2), blind(3)), "safe"); assert.equal(who(blind(2), blind(2)), "safe");
  // 0 passed is a known count, and 1 is more
  assert.equal(who(gate(bad("harsh tests", null, 0)), gate(bad("harsh tests", null, 1))), "wildcard");
  // "{ winner: 'safe', tie: false } when Wildcard breaks a static/project check that safe passed", whatever else it passes
  assert.equal(who(half, gate(bad("lint", ["x"]), ok("test", 3), ok("harsh tests", 5))), "safe");
  assert.equal(who(half, gate(ok("lint"), bad("test", names(1), 2), ok("harsh tests", 5))), "safe");
  // "or is invalid/empty": "If !wildGate || !Array.isArray(wildGate.results)"
  const failing = gate(bad("lint", ["x"]), bad("test", names(3), 0));
  for (const none of [null, undefined, {}, { ok: true }, { ok: true, results: "passed" }]) assert.equal(who(failing, none), "safe", JSON.stringify(none));
});

test("P3 the reason says the counts that decided it", () => {
  // "`reason` is a clear plain-English summary mentioning counts when applicable (e.g. "Wildcard passed 2 hidden tests vs 1 for the safe build")"
  const { reason } = W.compareBuild(gate(bad("harsh tests", names(40), 13)), gate(bad("harsh tests", names(26), 27)));
  assert.match(reason, /\b27\b/); assert.match(reason, /\b13\b/);
});

/** The contract's rules once more, as a list of columns to compare from left to right. */
function oracle(s, w) {
  const pass = (r) => !!(r.ok || r.known), of = (g, n) => g.results.filter((r) => r.name === n);
  const col = (g) => {
    const rest = g.results.filter((r) => !["test", "harsh tests"].includes(r.name)), t = of(g, "test"), [h] = of(g, "harsh tests");
    const failed = (r) => (!r ? null : r.ok ? 0 : r.failing ? -r.failing.length : null), n = (r) => (r && "passed" in r ? r.passed : null);
    return { all: +g.results.every(pass), stat: +rest.every(pass), h, hOk: h ? +!!h.ok : null, hn: n(h), hf: failed(h), tOk: +t.every(pass), tn: n(t[0]), tf: failed(t[0]) };
  };
  const a = col(s), b = col(w);
  if (a.all && b.all) return "safe tie";
  if (a.stat > b.stat || a.tOk > b.tOk) return "safe";
  for (const k of ["all", "stat", ...(a.h && b.h ? ["hOk", "hn", "hf"] : []), "tOk", "tn", "tf"]) if (a[k] !== null && b[k] !== null && a[k] !== b[k]) return b[k] > a[k] ? "wildcard" : "safe";
  return "safe";
}

test("P3 4000 pairs of gates come out as the rules say, in any order of results, and nothing wins against itself", () => {
  // The "Lexicographic decision (strict win required; non-allOk ties go to "safe" with `tie: false`)", worked out a second way
  const r = rng(20261218), seen = {};
  const check = (name) => {
    const good = r.bool();
    return { name, ok: good, ...(!good && { failing: r.bool() ? names(1 + r.int(3)) : null }), ...(!good && r.int(4) === 0 && { known: true }), ...(r.int(3) && { passed: r.int(3) }) };
  };
  const any = () => gate(...(r.int(3) ? [{ name: "lint", ok: r.int(4) > 0 }] : []), ...(r.int(4) ? [check("test")] : []), ...(r.int(5) ? [check("harsh tests")] : []), { name: "build", ok: r.int(6) > 0 });
  for (let i = 0; i < 4000; i++) {
    const s = any(), w = any(), want = oracle(s, w), told = JSON.stringify([s, w]);
    seen[want] = (seen[want] ?? 0) + 1;
    assert.equal(who(s, w), want, told);
    assert.equal(who(gate(...r.shuffle(s.results)), gate(...r.shuffle(w.results))), want, `shuffled ${told}`);
    assert.equal(who(s, s), s.ok ? "safe tie" : "safe", "a strict win is required");
    assert.equal(JSON.stringify([s, w]), told, "a pure comparison changes nothing");
  }
  assert.ok(seen.wildcard > 300 && seen.safe > 300 && seen["safe tie"] > 50, JSON.stringify(seen));
});
