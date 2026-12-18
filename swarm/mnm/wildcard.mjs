// The Wildcard's prompt, and the plain code that says whether its build beats the safe one.
import fs from "node:fs";

export const WILDCARD_PROMPT = fs.readFileSync(new URL("./wildcard.md", import.meta.url), "utf8").replace(/\r/g, "").trim();

const said = (x) => typeof x === "string" && x.trim().length > 0;
/** Without an idea the Wildcard passed. */
export const hasIdea = (value) => Boolean(value && said(value.idea));

/** The bold idea as a point in the debate, for the Lead to rule on. */
export function formatPoint(value) {
  const parts = [["", value?.idea], ["Why it could be much better: ", value?.whyBetter], ["What would prove it wrong: ", value?.disprove], ["The cheapest test: ", value?.cheapTest]];
  return { from: "Wildcard", stance: "refine", about: "a bold alternative", text: parts.filter(([, x]) => said(x)).map(([label, x]) => label + x.trim()).join("\n") };
}

const fine = (r) => Boolean(r.ok || r.known);
/** The counts a gate read from the test runner's summary (gates.mjs `tally`), or null when it printed none. */
const passes = (r) => (Number.isInteger(r?.counts?.passed) ? r.counts.passed : null);
const fails = (r) => (r?.ok ? 0 : Number.isInteger(r?.counts?.failed) ? r.counts.failed : Array.isArray(r?.failing) ? r.failing.length : null);

/** What counts of a gate when two builds are compared. The numbers are null when nobody knows them. */
export function scoreGate(gate) {
  const results = gate?.results ?? [], harsh = results.find((r) => r.name === "harsh tests"), tests = results.filter((r) => r.name === "test");
  // A project in two languages has two checks called "test": their numbers count together, or not at all when one is missing.
  const sum = (count) => (tests.length && tests.every((r) => count(r) !== null) ? tests.reduce((n, r) => n + count(r), 0) : null);
  return {
    allOk: Boolean(gate?.ok),
    staticOk: results.filter((r) => r.name !== "test" && r.name !== "harsh tests").every(fine),
    testOk: tests.every(fine), testPassed: sum(passes), testFailed: sum(fails),
    hasHarsh: Boolean(harsh), harshOk: Boolean(harsh?.ok), harshPassed: passes(harsh), harshFailed: fails(harsh),
  };
}

const many = (n, what) => `${n} ${what}${n === 1 ? "" : "s"}`;

/**
 * Which build stays, by checks and counts alone. The safe one, unless the Wildcard's is strictly better and breaks nothing that the
 * safe one keeps whole. `tie`: both passed everything, so something else may still decide.
 */
export function compareBuild(safeGate, wildGate) {
  const safe = (reason, tie = false) => ({ winner: "safe", tie, reason }), wild = (reason) => ({ winner: "wildcard", tie: false, reason });
  if (!wildGate || !Array.isArray(wildGate.results)) return safe("Wildcard produced no checked build");
  const s = scoreGate(safeGate), w = scoreGate(wildGate);
  if (s.allOk && w.allOk) return safe("Both builds passed every check and hidden test", true);
  if (s.staticOk && !w.staticOk) return safe("Wildcard broke a lint, type or build check that the safe build passes");
  if (s.testOk && !w.testOk) return safe("Wildcard broke the project's own tests, which the safe build passes");
  const yes = (key, what) => (w[key] === s[key] ? null : w[key] ? wild(`Wildcard passed ${what} and the safe build didn't`) : safe(`The safe build passed ${what} and Wildcard didn't`));
  const count = (key, verb, what, sign) => {
    if (w[key] === null || s[key] === null || w[key] === s[key]) return null;
    return ((w[key] - s[key]) * sign > 0 ? wild : safe)(`Wildcard ${verb} ${many(w[key], what)} vs ${s[key]} for the safe build`);
  };
  return yes("allOk", "every check")
    ?? yes("staticOk", "the lint, type and build checks")
    ?? (s.hasHarsh && w.hasHarsh ? yes("harshOk", "the hidden tests") ?? count("harshPassed", "passed", "hidden test", 1) ?? count("harshFailed", "failed", "hidden test", -1) : null)
    ?? yes("testOk", "the project's own tests")
    ?? count("testPassed", "passed", "project test", 1) ?? count("testFailed", "failed", "project test", -1)
    ?? safe("Wildcard did no better than the safe build");
}
