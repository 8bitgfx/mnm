// P2: the pure helpers in wildcard.mjs, what the file may import, and where it is written down.
import assert from "node:assert/strict";
import { test } from "node:test";
import { read } from "./help.mjs";

const W = await import("../../swarm/mnm/wildcard.mjs").catch((e) => ({ missing: e.message }));

test("P2 the module has a first comment, only built-in imports, its exports and a line in the architecture", () => {
  const code = read("swarm/mnm/wildcard.mjs");
  // "starts with a top comment line"
  assert.match(code, /^\/\/ \S/);
  // "uses only Node 22+ built-ins"
  for (const [, from] of code.matchAll(/^\s*import\b[^"'\n]*["']([^"']+)["']/gm)) assert.match(from, /^(node:|\.\/)/, from);
  assert.equal(W.missing, undefined);
  // "exports WILDCARD_PROMPT, hasIdea, formatPoint, scoreGate, and compareBuild"
  for (const f of ["hasIdea", "formatPoint", "scoreGate", "compareBuild"]) assert.equal(typeof W[f], "function", f);
  // "string contents of wildcard.md trimmed with `\r` stripped"
  assert.equal(W.WILDCARD_PROMPT, read("swarm/mnm/wildcard.md").replace(/\r/g, "").trim());
  // "is documented in docs/ARCHITECTURE.md"
  assert.match(read("docs/ARCHITECTURE.md"), /`wildcard(`|\.)/);
});

test("P2 only words make an idea", () => {
  // "returns `true` iff value && typeof value.idea === 'string' && value.idea.trim().length > 0"
  for (const idea of ["x", "  x ", "🃏", "0"]) assert.equal(W.hasIdea({ idea }), true, idea);
  for (const v of [null, undefined, 0, "", "idea", [], {}, { idea: "" }, { idea: " \n\t\u00a0" }, { idea: 7 }, { idea: ["x"] }, { idea: { trim: 1 } }, { idea: null }, { whyBetter: "x" }]) assert.notEqual(W.hasIdea(v), true, JSON.stringify(v));
});

test("P2 a point carries every part that was given, and no trace of one that was not", () => {
  // "{ from: 'Wildcard', stance: 'refine', about: 'a bold alternative', text } where text cleanly combines idea, whyBetter, disprove, and cheapTest (omitting missing optional fields without throwing)"
  const all = { idea: "Überspring «x» $& `y`", whyBetter: "why-1", disprove: "wrong-2", cheapTest: "cheap-3" }, optional = ["whyBetter", "disprove", "cheapTest"];
  for (let mask = 0; mask < 8; mask++) {
    const has = optional.filter((_, i) => mask & (1 << i)), v = Object.fromEntries(["idea", ...has].map((k) => [k, all[k]]));
    const { text, ...rest } = W.formatPoint(v);
    assert.deepEqual(rest, { from: "Wildcard", stance: "refine", about: "a bold alternative" });
    assert.ok(text.includes(all.idea), text);
    for (const k of optional) assert.equal(text.includes(all[k]), has.includes(k), `${k} in: ${text}`);
    assert.doesNotMatch(text, /undefined|null|\[object/);
  }
});
