// What the library shows: the server's entries made safe, sorted into a few groups, searched and linked. Pure.
export type End = "works" | "less" | "failed" | "thin" | "open";
export interface Entry {
  readonly id: string;
  readonly kind: string;
  readonly end: End | null;
  readonly text: string;
  readonly why: string;
  readonly by: string;
  readonly model: string | null;
  readonly run: string | null;
  readonly at: string | null;
  readonly files: ReadonlyArray<string>;
  readonly from: ReadonlyArray<string>;
  readonly shared: boolean;
  readonly disputed: string | null;
}

const KIND: Record<string, string> = {
  goal: "You asked", decision: "Decision", deadend: "Dead end", gotcha: "Watch out", result: "Result", open: "Left open",
  plan: "Plan", experiment: "Test", work: "Work", source: "Found", mistake: "Mistake", finding: "Finding", topic: "Subject",
};
const END: Record<End, string> = { works: "Works", less: "Works less than hoped", failed: "Didn't work", thin: "Too small a test to say", open: "Still open" };
export const kindName = (e: Entry) => KIND[e.kind] ?? "Note";
export const endName = (end: End) => END[end];

const text = (v: unknown) => (typeof v === "string" ? v : "");
const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : []);
/** Notes from before entries had an end: some kinds say it themselves. */
const IMPLIED: Record<string, End> = { deadend: "failed", open: "open" };

/** Newest first, as the server sends them. What lacks an id or a text is left out. */
export function tidyEntries(v: unknown): Entry[] {
  const list = v && typeof v === "object" ? (v as { entries?: unknown }).entries : null;
  return (Array.isArray(list) ? list : []).flatMap((x: Record<string, unknown> | null) => {
    if (!x || !text(x.id) || !text(x.text)) return [];
    const kind = text(x.kind), end = text(x.end);
    return [{
      id: text(x.id), kind, end: end in END ? (end as End) : (IMPLIED[kind] ?? null), text: text(x.text), why: text(x.why), by: text(x.by), model: text(x.model) || null,
      run: text(x.run) || null, at: text(x.at) || null, files: texts(x.files), from: texts(x.from), shared: x.shared === true, disputed: text(x.disputed) || null,
    }];
  });
}

const GROUPS: ReadonlyArray<{ name: string; has: (e: Entry) => boolean }> = [
  { name: "What is known, by subject", has: (e) => e.kind === "topic" },
  { name: "Findings", has: (e) => e.kind === "finding" },
  { name: "What works", has: (e) => e.end === "works" },
  { name: "What didn't", has: (e) => e.end === "failed" || e.end === "less" },
  { name: "Still open", has: (e) => e.end === "open" || e.end === "thin" },
  { name: "Plans and decisions", has: (e) => e.kind === "plan" || e.kind === "decision" },
  { name: "Tests", has: (e) => e.kind === "experiment" },
  { name: "Watch out", has: (e) => e.kind === "gotcha" || e.kind === "mistake" },
  { name: "Found by the Scout", has: (e) => e.kind === "source" },
];
/** The same entry can be in two: a test that failed is a test, and something that didn't work. */
export const groupsOf = (all: ReadonlyArray<Entry>) =>
  GROUPS.map((g) => ({ name: g.name, entries: all.filter(g.has) })).filter((g) => g.entries.length);

/** Every word must be somewhere in it, in any order. */
export function search(all: ReadonlyArray<Entry>, words: string): Entry[] {
  const want = words.toLowerCase().split(/\s+/).filter(Boolean);
  return all.filter((e) => {
    const all = [e.text, e.why, e.by, e.model ?? "", kindName(e), e.end ? endName(e.end) : "", ...e.files].join(" ").toLowerCase();
    return want.every((w) => all.includes(w));
  });
}

/** Where it came from, and what came of it. */
export const linksOf = (e: Entry, all: ReadonlyArray<Entry>) => ({
  from: all.filter((x) => e.from.includes(x.id)),
  led: all.filter((x) => x.from.includes(e.id)),
});

/** The full text without the title it begins with, which is on screen already. */
export const bodyOf = (e: Entry, full: string) => (full.startsWith(e.text) ? full.slice(e.text.length) : full).trim() || e.why;
