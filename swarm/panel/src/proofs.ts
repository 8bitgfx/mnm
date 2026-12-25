// The checks behind a result, grouped by kind: how each one stands on the final work, and how it went round by round. Pure.
import { listed, readable, type Readable } from "./testnames";
import type { GateResult, SwarmEvent } from "./types";

export type Kind = "tests" | "hidden" | "lint" | "types" | "build" | "claims" | "setup" | "other";
/** `known`: it failed before this work began too, so it isn't counted against it. `broken`: a check of a mod that could not run, so it says nothing. */
export type Outcome = "passed" | "failed" | "known" | "broken";

export const KINDS: Readonly<Record<Kind, { title: string; about: string; unit: string }>> = {
  tests: { title: "Tests", about: "The project's own tests: small programs that check the code does what it should.", unit: "tests" },
  hidden: {
    title: "Hidden tests",
    about: "Tests another AI wrote from your goal while the work was built. The builders couldn't see them, so they couldn't write code just to pass them.",
    unit: "hidden tests",
  },
  lint: { title: "Code style", about: "A tool reads the code for mistakes and untidy spots, without running it.", unit: "problems" },
  types: { title: "Type check", about: "Checks that every piece of code is handed the kind of data it expects.", unit: "mistakes" },
  build: { title: "Build", about: "Puts the project together the way it ships, to see that it still does.", unit: "problems" },
  claims: { title: "Claims", about: "Each claim the answer stands on, checked by running a small program.", unit: "claims" },
  setup: { title: "Setup", about: "Installs what the project needs before anything else can run.", unit: "problems" },
  other: { title: "Other checks", about: "A check of the project's own, or one that a mod brought for this field.", unit: "problems" },
};
const ORDER: ReadonlyArray<Kind> = ["tests", "hidden", "claims", "lint", "types", "build", "setup", "other"];
const KIND_OF: Record<string, Kind> = { test: "tests", tests: "tests", "harsh tests": "hidden", lint: "lint", types: "types", build: "build", install: "setup" };
export const kindOf = (name: string, claims = false): Kind => (claims ? "claims" : (KIND_OF[name] ?? "other"));

/** One command that ran, for the technical details. */
export interface Ran {
  readonly name: string;
  readonly cmd: string;
  readonly ok: boolean;
  readonly known: boolean;
  /** Passed on the same files before, so it didn't run again. */
  readonly again: boolean;
  readonly said: string;
  readonly failing: ReadonlyArray<string>;
}
export interface Check {
  readonly kind: Kind;
  readonly title: string;
  readonly about: string;
  /** How it stands on the final work. */
  readonly outcome: Outcome;
  /** Its outcome in each round, oldest first. */
  readonly rounds: ReadonlyArray<Outcome>;
  /** The latest round's counts, where the runner said them. */
  readonly counts: { readonly passed: number; readonly failed: number } | null;
  readonly failing: ReadonlyArray<Readable>;
  /** Hidden tests the Checker ruled wrong. */
  readonly excused: ReadonlyArray<Readable>;
  readonly ran: ReadonlyArray<Ran>;
  /** Claims, one by one, with what their test printed. */
  readonly items: ReadonlyArray<{ readonly text: string; readonly ok: boolean; readonly said: string }>;
}
export interface Part {
  readonly label: string;
  /** Each try's checks, oldest first. */
  readonly tries: ReadonlyArray<Outcome>;
}
export interface Proof {
  readonly checks: ReadonlyArray<Check>;
  /** How many rounds of checks ran on the whole work. */
  readonly rounds: number;
  /** For each round: how many kinds passed and failed. */
  readonly tally: ReadonlyArray<{ readonly passed: number; readonly failed: number }>;
  readonly parts: ReadonlyArray<Part>;
  readonly summary: string;
}

const outcomeOf = (rs: ReadonlyArray<GateResult>): Outcome =>
  rs.some((r) => !r.ok && !r.known) ? "failed" : rs.some((r) => !r.ok && !r.broken) ? "known" : rs.some((r) => !r.ok) ? "broken" : "passed";
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
function countsOf(rs: ReadonlyArray<GateResult>) {
  const all = rs.map((r) => ({ passed: num(r.counts?.passed), failed: num(r.counts?.failed) }));
  if (!all.length || all.some((c) => c.passed === null || c.failed === null)) return null;
  return all.reduce<{ passed: number; failed: number }>((a, c) => ({ passed: a.passed + c.passed!, failed: a.failed + c.failed! }), { passed: 0, failed: 0 });
}
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);

/** The headline of one check: "46 of 48 tests pass", "No problems found". */
export function headlineOf(c: Check): string {
  const { unit } = KINDS[c.kind];
  if (c.kind === "claims") {
    const held = c.items.filter((i) => i.ok).length;
    return held === c.items.length ? (held === 1 ? "The claim held" : `All ${held} claims held`) : `${held} of ${c.items.length} claims held`;
  }
  if (c.outcome === "known") return "Failed before this work too";
  if (c.outcome === "broken") return "Could not run";
  const n = c.counts;
  if (n && n.passed + n.failed > 0 && (c.kind === "tests" || c.kind === "hidden"))
    return n.failed && c.outcome === "failed" ? `${n.passed} of ${n.passed + n.failed} ${unit} pass` : `All ${n.passed} ${unit} pass`;
  if (c.outcome === "passed") return c.kind === "build" ? "Builds" : c.kind === "tests" || c.kind === "hidden" ? "All pass" : "No problems found";
  if (c.kind === "build") return "Doesn't build";
  const bad = c.failing.length;
  if (!bad) return "Failed";
  return c.kind === "tests" || c.kind === "hidden" ? `${bad} ${bad === 1 ? unit.replace(/s$/, "") : unit} fail` : `${bad} ${bad === 1 ? unit.replace(/s$/, "") : unit} found`;
}

/** What ran, in words: "Ran the project's tests (npm test): 46 passed, 2 failed." */
export function ranLine(c: Check): string {
  const n = c.counts, again = c.ran.length > 0 && c.ran.every((r) => r.again);
  const what = c.kind === "hidden" ? "the hidden tests" : c.kind === "tests" ? "the project's tests" : c.kind === "claims" ? "a test for each claim" : `the ${KINDS[c.kind].title.toLowerCase()} check`;
  const counted = n && (c.kind === "tests" || c.kind === "hidden") ? `: ${n.passed} passed, ${n.failed} failed` : c.outcome === "passed" ? ": it passed" : c.outcome === "known" ? ": it failed, as it did before this work" : c.outcome === "broken" ? ": it could not run, so it says nothing about the work" : ": it failed";
  return `${again ? "Passed on the very same files in the round before, so it didn't run again. " : ""}Ran ${what}${c.ran.length > 1 ? ` (${c.ran.length} commands)` : ""}${counted}.`;
}

export function proofOf(events: ReadonlyArray<SwarmEvent>): Proof {
  const gates = events.filter((e) => e.type === "gate");
  // A plan's answer is tested by claim checks; a build's work by the project's checks. Both have rounds of their own.
  const whole = gates.filter((g) => !g.name.startsWith("claims ")), claims = gates.filter((g) => g.name.startsWith("claims "));
  const checks: Check[] = [];
  const add = (rounds: typeof gates, claim: boolean) => {
    const kinds = [...new Set(rounds.flatMap((g) => (g.results ?? []).map((r) => kindOf(r.name, claim))))];
    for (const kind of kinds) {
      const per = rounds.map((g) => (g.results ?? []).filter((r) => kindOf(r.name, claim) === kind)).filter((rs) => rs.length);
      const last = per.at(-1)!;
      checks.push({
        kind, title: KINDS[kind].title, about: KINDS[kind].about,
        outcome: outcomeOf(last), rounds: per.map(outcomeOf), counts: countsOf(last),
        failing: last.filter((r) => !r.ok).flatMap((r) => texts(r.failing)).map(readable),
        excused: last.flatMap((r) => texts(r.excused)).map(readable),
        ran: last.map((r) => ({ name: r.name, cmd: r.cmd ?? "", ok: r.ok, known: !!r.known, again: !!(r.reused || r.cached), said: typeof r.said === "string" ? r.said : "", failing: texts(r.failing) })),
        items: claim ? last.map((r) => ({ text: r.name, ok: r.ok, said: typeof r.said === "string" ? r.said : "" })) : [],
      });
    }
  };
  add(whole, false);
  add(claims, true);
  checks.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const main = whole.length ? whole : claims;
  const tally = main.map((g) => {
    const by = new Map<Kind, GateResult[]>();
    for (const r of g.results ?? []) by.set(kindOf(r.name, g.name.startsWith("claims ")), [...(by.get(kindOf(r.name, g.name.startsWith("claims "))) ?? []), r]);
    const outs = [...by.values()].map(outcomeOf);
    return { passed: outs.filter((o) => o !== "failed").length, failed: outs.filter((o) => o === "failed").length };
  });
  const parts = new Map<string, Outcome[]>();
  for (const e of events)
    if (e.type === "job" && e.checks?.length) parts.set(e.label ?? e.job, [...(parts.get(e.label ?? e.job) ?? []), outcomeOf(e.checks)]);
  return { checks, rounds: main.length, tally, parts: [...parts].map(([label, tries]) => ({ label, tries })), summary: summaryOf(checks, main.length) };
}

function summaryOf(checks: ReadonlyArray<Check>, rounds: number): string {
  if (!checks.length) return "Nothing was checked on the whole work yet.";
  const bad = checks.filter((c) => c.outcome === "failed"), old = checks.filter((c) => c.outcome === "known"), mute = checks.filter((c) => c.outcome === "broken");
  const took = rounds > 1 ? ` It took ${rounds} rounds: in between, the team fixed what had failed.` : "";
  if (bad.length) return `${bad.length} of ${checks.length} kinds of check still fail at the end: ${listed(bad.map((c) => c.title.toLowerCase()))}.`;
  if (old.length) return `Everything passed, apart from ${listed(old.map((c) => c.title.toLowerCase()))}, which failed before this work began too.${took}`;
  if (mute.length) return `Everything that could run passed. Not all of these could: ${listed(mute.map((c) => c.title.toLowerCase()))}.${took}`;
  return `Everything passed on the finished work.${took}`;
}
