// What didn't work, in plain words: one sentence of what it means for you, the tests it was about, and the raw log kept apart. Pure.
import { kindOf, KINDS, type Kind } from "./proofs";
import type { Failure } from "./record";
import { listed, readable, type Readable } from "./testnames";

export interface Trouble {
  /** One sentence of what it means for the user. */
  readonly lead: string;
  /** The tests or problems it was about, readable. */
  readonly names: ReadonlyArray<Readable>;
  /** What an AI wrote about it, in markdown. Empty when there is nothing besides the log. */
  readonly text: string;
  /** What the tools printed, for the technical details. Empty when there is none. */
  readonly log: string;
}

const WHAT: Readonly<Record<Kind, string>> = {
  tests: "some of the project's tests failed",
  hidden: "some hidden tests failed, so the work didn't yet do everything your goal asks",
  lint: "the code style check found problems",
  types: "the type check found mistakes",
  build: "the project didn't build",
  claims: "a claim didn't hold when it was tested",
  setup: "what the project needs couldn't be installed",
  other: "one of the project's own checks failed",
};
/** Lines that only introduce a list of names. */
const INTRO = /^(These are new since this work started|In the files of this work|These were ruled wrong already, so leave them alone):$/;

/** The "### test failed (npm test)" sections a check's report is made of: which check, the names it lists, and the log. */
export function sections(text: string): { name: string; names: string[]; log: string }[] {
  const parts = text.split(/^### (.+?) failed(?: \(.*\))?\s*$/m);
  if (parts.length < 3) return [];
  const out = [];
  for (let i = 1; i < parts.length; i += 2) {
    const lines = (parts[i + 1] ?? "").replace(/^\n+/, "").split("\n"), names: string[] = [];
    while (lines.length && INTRO.test(lines[0]!.trim())) {
      lines.shift();
      while (lines.length && lines[0]!.trim()) names.push(lines.shift()!.trim());
      while (lines.length && !lines[0]!.trim()) lines.shift();
    }
    out.push({ name: parts[i]!.trim(), names, log: lines.join("\n").trim() });
  }
  return out;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const once = (xs: ReadonlyArray<Readable>) => [...new Map(xs.map((x) => [`${x.text} ${x.where}`, x])).values()];

export function explain(f: Failure): Trouble {
  const found = sections(f.why), before = f.why.split(/^### /m)[0]!.trim();
  const kinds = [...new Set(found.map((s) => kindOf(s.name)))];
  const names = once((f.names?.length ? f.names : found.flatMap((s) => s.names)).map(readable));
  const log = found.map((s) => `${KINDS[kindOf(s.name)].title}:\n${s.log}`).join("\n\n").trim();
  const what = kinds.length ? listed(kinds.map((k) => WHAT[k])) : "";
  const fixed = f.fixed ? " A later round fixed it." : "";
  switch (f.from) {
    case "checks":
      return { lead: `${capital(what || "some checks failed")}.${f.fixed ? " The team fixed it in a later round." : " It was still so at the end."}`, names, text: found.length ? before : "", log };
    case "part": {
      const how = f.again ? "The first try at this part didn't pass its checks, so another AI tried again." : "This part didn't pass its checks.";
      return { lead: `${how}${what ? ` In short, ${what}.` : ""}${f.fixed ? " It got done in the end." : ""}`, names, text: found.length ? before : f.why, log };
    }
    case "agent":
      return { lead: "This AI stopped before it was done. The others carried on without it.", names: [], text: f.why, log: "" };
    case "claim":
      return { lead: "This turned out false when it was tested, so the answer doesn't stand on it.", names: [], text: f.why, log: "" };
    case "option":
      return { lead: "The team weighed this option and chose against it.", names: [], text: f.why, log: "" };
    case "dropped": {
      const [, file, why] = /^(\S+\.[a-z]+)(?:\s+\S+)?:\s+([\s\S]*)$/i.exec(f.why) ?? [];
      return { lead: "The Checker ruled this hidden test wrong, so it didn't count against the work.", names: file ? [readable(file)] : [], text: capital(why ?? f.why), log: "" };
    }
    default:
      return { lead: what ? `${capital(what)}.${fixed}` : "", names, text: found.length ? before : f.why, log };
  }
}
