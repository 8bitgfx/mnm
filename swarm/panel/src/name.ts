// A job's short name, made from its goal: what the tabs, the history and the top bar call it. Its status is said apart from it. Pure.

/** At most this many words, and this many letters. */
const WORDS = 7, LETTERS = 52;
/** Words a cut name shouldn't end on. */
const LOOSE = /^(a|an|the|and|or|but|of|in|on|at|to|for|from|with|by|as|is|are|our|my|your|its|this|that|so|if|than|then)$/i;

/** The first words of the goal: its first sentence, without notes in brackets, markup or links, cut short where it runs on. Empty for no goal. */
export function jobName(goal: string | null | undefined): string {
  const line = (goal ?? "")
    .split("\n")
    .map((l) => l.replace(/^\s*(?:#+|[-*>]|\d+[.)])\s*/, "").trim())
    .find((l) => /\w/.test(l)) ?? "";
  const plain = line
    .replace(/`+/g, "")
    .replace(/\*\*|__/g, "")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\s*\([^)]*\)/g, "")
    // "Make MnM, the project in this folder, better" says the same without what stands between the commas.
    .replace(/,\s+(?:the|a|an|our|my|which|who|that)\s[^,]{0,60},/i, "")
    .replace(/\s+/g, " ")
    .trim();
  const sentence = (plain.match(/^.*?[^\s.][?!.:;](?=\s|$)/)?.[0] ?? plain).trim();
  const question = sentence.endsWith("?");
  const bare = sentence.replace(/[.:;!?]+$/, "");
  const words = bare.split(" ").filter(Boolean);
  if (words.length <= WORDS && bare.length <= LETTERS) return bare + (question ? "?" : "");
  const kept: string[] = [];
  for (const w of words) {
    if (kept.length === WORDS || [...kept, w].join(" ").length > LETTERS) break;
    kept.push(w);
  }
  if (!kept.length) return `${bare.slice(0, LETTERS - 1)}…`;
  // A clause that ends with a comma is a better place to stop than the middle of the next one.
  const clause = kept.findLastIndex((w, i) => i >= 2 && w.endsWith(","));
  if (clause >= 2) kept.splice(clause + 1);
  while (kept.length > 2 && LOOSE.test(kept.at(-1)!.replace(/\W+$/, ""))) kept.pop();
  return `${kept.join(" ").replace(/[,.:;!?-]+$/, "")}…`;
}

/**
 * What the top bar says about a job: its name on top and how it stands below. Without a name, as before: the status
 * on top. `status` and `sub` come from `headline` in cast.ts.
 */
export function heading(name: string, status: { title: string; sub: string }): { title: string; sub: string } {
  return name ? { title: name, sub: `${status.title}. ${status.sub}` } : status;
}
