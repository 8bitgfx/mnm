// Aristotle: does the conclusion follow, also when every fact in it is true? Code finds statements that contradict each other.
// Aristotle, an AI that takes the facts as given, names steps that don't follow, and code keeps only those with a case where all facts hold and it is still false.
const words = (s) => String(s).toLowerCase().replace(/[’']/g, "'").replace(/\b(do|does|did|is|are|was|were|will|would|should|must|has|have)n't\b/g, "$1 not").replace(/\bcan't\b|\bcannot\b/g, "can not").replace(/\bwon't\b/g, "will not").match(/-?\d+(?:[.,]\d+)*%?|[\p{L}_][\p{L}\d_]*(?:\.[\p{L}\d_]+)*/gu) ?? [];
const NOT = new Set(["not", "never", "no", "without"]), SMALL = new Set(["the", "a", "an", "do", "does", "did", "is", "are", "it"]);
/** "is": the same thing said about the same thing. Its numbers and whether it is denied are kept apart. */
function form(s) {
  const all = words(s), number = (w) => /^-?\d/.test(w);
  return { is: all.filter((w) => !NOT.has(w) && !SMALL.has(w) && !number(w)).join(" "), not: all.filter((w) => NOT.has(w)).length % 2, numbers: all.filter(number).join(" ") };
}
const EXACT = /\b(?:exactly|is|are|equals?|returns?|takes?|has|have|at most|at least|limit|maximum|minimum)\b/i, CASE = /\b(?:when|if|for|with|after|before|on|in|from|between|per)\b/i;
/**
 * Pairs that can't both be true, as [i, j, why]. Only what is the same sentence, once denied, or once with another number: anything looser would
 * send people after contradictions that aren't there. Other numbers under a condition ("5 for add(2, 3)") are two cases.
 */
export function contradictions(texts) {
  const forms = texts.map(form), out = [];
  for (let i = 0; i < forms.length; i++) {
    for (let j = i + 1; j < forms.length; j++) {
      const a = forms[i], b = forms[j];
      if (a.is !== b.is || a.is.split(" ").length < 2) continue;
      if (a.not !== b.not && a.numbers === b.numbers) out.push([i, j, "one denies the other"]);
      else if (a.not === b.not && a.numbers && b.numbers && a.numbers !== b.numbers && EXACT.test(texts[i]) && !CASE.test(texts[i])) out.push([i, j, "they give different numbers for the same thing"]);
    }
  }
  return out;
}
/** Those as points the Lead has to rule on. */
export const clashes = (texts) => contradictions(texts).slice(0, 3).map(([i, j, why]) => ({ from: "Checker", stance: "dispute", about: "two statements that can't both be true", text: `"${texts[i]}" and "${texts[j]}": ${why}. Which one holds?` }));

const flat = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\d]+/gu, " ").trim();
/**
 * Steps that don't follow, as points for the Lead. Dropped: a step whose words aren't in the answer, one that rests on a claim that isn't there or is
 * wrong anyway (that has its own point), and one without a case that shows it.
 */
export function badSteps(gaps, { decision = "", why = "" }, claims = []) {
  const said = flat(`${decision} ${why} ${claims.map((c) => c.text).join(" ")}`);
  return (gaps ?? []).filter((g) => {
    const step = flat(g.step), from = g.from ?? [];
    return step.split(" ").length >= 3 && said.includes(step) && flat(g.unless).split(" ").length >= 4 && from.every((n) => claims[n - 1] && claims[n - 1].state !== "wrong");
  }).slice(0, 2).map((g) => ({
    from: "Aristotle", stance: "dispute", about: "whether the conclusion follows", claim: `step: ${flat(g.step)}`,
    text: `"${g.step}" doesn't follow${g.from?.length ? ` from claim ${g.from.join(" and ")}` : ""}, even if every fact is true (${g.flaw}). All of it could hold and this still be false: ${g.unless}`,
  }));
}
