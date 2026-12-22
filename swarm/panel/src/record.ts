// What stands behind a result: every check with its receipt, what failed, who disagreed, and what was looked up. Pure.
import type { RunState } from "./reducer";
import type { GateResult, SwarmEvent } from "./types";
import { trimmed as str } from "./tidy";

export interface Receipt extends GateResult {
  readonly at: string;
  /** What was checked: a builder's part, or the whole. */
  readonly of: string;
}
export interface Failure {
  readonly what: string;
  readonly why: string;
  /** Where it comes from: a round of checks on the whole, a part, an AI, a claim, an option, or a hidden test. */
  readonly from?: "checks" | "part" | "agent" | "claim" | "option" | "dropped";
  /** A part's first try failed and another one followed. */
  readonly again?: boolean;
  /** Something later made it right: a later round passed, or the part got done. */
  readonly fixed?: boolean;
  /** The tests or problems that failed, as the runner names them. */
  readonly names?: ReadonlyArray<string>;
}
export interface Dispute {
  readonly about: string;
  readonly from: string;
  readonly text: string;
  /** What the other side answered. Null when nobody did. */
  readonly reply: { readonly from: string; readonly text: string; readonly agreed: boolean } | null;
}
export interface RunRecord {
  readonly receipts: ReadonlyArray<Receipt>;
  readonly failures: ReadonlyArray<Failure>;
  readonly disputes: ReadonlyArray<Dispute>;
  /** Long outputs that were shortened before an agent had to read them, in characters. */
  readonly saved: { readonly times: number; readonly characters: number };
  readonly knowledge: ReadonlyArray<{ readonly who: string; readonly notes: ReadonlyArray<string>; readonly found: ReadonlyArray<string> }>;
  /** Checks that did not have to run again, because they had passed on exactly the same files. */
  readonly cached: number;
}

const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Every note once, with everyone who got it. One builder's id for it is left out. */
export function notesOnce(knowledge: RunRecord["knowledge"]): { note: string; who: string[] }[] {
  const by = new Map<string, Set<string>>();
  for (const k of knowledge)
    for (const n of k.notes) {
      const note = n.replace(/^- /, "").replace(/, n_[0-9a-f]+(?=\])/, "").replace(/; changed since, check first(?=\))/, "");
      by.set(note, (by.get(note) ?? new Set()).add(k.who));
    }
  return [...by].map(([note, who]) => ({ note, who: [...who] }));
}

export function recordOf(run: RunState, events: ReadonlyArray<SwarmEvent>): RunRecord {
  const receipts: Receipt[] = [];
  const failures: Failure[] = [];
  const disputes: Dispute[] = [];
  const knowledge: RunRecord["knowledge"][number][] = [];
  let times = 0;
  let characters = 0;
  for (const e of events) {
    switch (e.type) {
      case "gate": {
        const claims = e.name.startsWith("claims ");
        receipts.push(...(e.results ?? []).map((r) => ({ ...r, at: e.at, of: claims ? "The answer" : "The whole work" })));
        if (e.ok) break;
        const bad = (e.results ?? []).filter((r) => !r.ok && !r.known);
        const round = events.filter((x) => x.type === "gate" && x.name.startsWith("claims ") === claims && x.at <= e.at).length;
        failures.push({
          what: claims ? "A claim failed its own test" : `Checks on the finished work, round ${round}`, why: str(e.problem) || bad.map((r) => r.name).join(", "), from: "checks",
          fixed: events.some((x) => x.type === "gate" && x.ok && x.at > e.at && x.name.startsWith("claims ") === claims), names: bad.flatMap((r) => r.failing ?? []),
        });
        break;
      }
      case "job":
        receipts.push(...(e.checks ?? []).map((r) => ({ ...r, at: e.at, of: e.label ?? e.job })));
        if (e.state === "failed" || e.state === "retrying")
          failures.push({ what: e.label ?? e.job, why: str(e.text) || "No reason was given.", from: "part", again: e.state === "retrying", fixed: run.jobs.some((j) => j.id === e.job && j.status === "done") });
        break;
      case "said":
        if (e.ok === false) failures.push({ what: `${e.who} could not finish`, why: str(e.text), from: "agent" });
        break;
      case "debate": {
        if (e.push) break; // it asked for more, and nobody disagreed
        // An answer names the same point and goes back to whoever raised it.
        const i = disputes.findIndex((d) => !d.reply && d.about === (e.about ?? "") && d.from === e.to);
        if (i >= 0) disputes[i] = { ...disputes[i]!, reply: { from: e.from, text: str(e.text), agreed: e.stance !== "dispute" } };
        else if (e.stance !== "agree") disputes.push({ about: e.about ?? "", from: e.from, text: str(e.text), reply: null });
        break;
      }
      case "saved":
        times++;
        characters += Math.max(0, e.from - e.to);
        break;
      case "recall":
        knowledge.push({ who: e.who, notes: list(e.notes), found: list(e.found) });
        break;
    }
  }
  const { answer, droppedTests } = run.end ?? {};
  failures.push(
    ...(answer?.claims ?? []).filter((c) => c.state === "wrong").map((c) => ({ what: c.text, why: c.how, from: "claim" as const })),
    ...(answer?.rejected ?? []).map((r) => ({ what: `Not chosen: ${r.option}`, why: r.why, from: "option" as const })),
    ...list(droppedTests).map((why) => ({ what: "A hidden test was dropped", why, from: "dropped" as const })),
  );
  return { receipts, failures, disputes, knowledge, saved: { times, characters }, cached: receipts.filter((r) => r.cached).length };
}
