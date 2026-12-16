// Matching text by its words: what the code search and the library lookup share.

/** The words of a text or a camelCase name, without their endings, so that "retries" fits "retry". */
export const stems = (text) =>
  (text.replace(/([a-z\d])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z]{2,}|\d+/g) ?? [])
    .map((w) => (w.length > 4 ? w.replace(/ies$/, "y").replace(/(ing|ed|es|s)$/, "") : w));

/** How much each wanted word says: a word that few of the bags (Maps of word to count) hold says a lot. */
export const rarity = (want, bags) => new Map(want.map((w) => {
  const having = bags.filter((b) => b.has(w)).length;
  return [w, Math.log(1 + (bags.length - having + 0.5) / (having + 0.5))];
}));

/** Coarser than `stems`: projection, projecting and projected are one word, and so are cache and caches. */
export function rootOf(word) {
  if (word.length < 5) return word.length === 4 && /[^s]s$/.test(word) ? word.slice(0, 3) : word;
  const w = word.replace(/ies$/, "y").replace(/(?<=.{3})(?:ions?|ing|ed|ors?|es|s|e)$/, "");
  return w.replace(/([^aeiouy])\1$/, "$1"); // running, run
}
const STOP = new Set(`about after all also an and any are as at be been before being but by can could did do does each every for from get had has have how if in
into is it its just like make made many may more most much must need new no not now of on one only or other our out over same should so some such take than that the their
them then there these they this those to too two use used user very via want was way we well were what when where which while who why will with work would you your`.split(/\s+/));
/** The parts of one word as written: viewProjection, view_projection and view-projection have the same two. Null for a part that says nothing. */
const partsOf = (w) => w.split(/[_$-]+|(?<=[\p{Ll}\d])(?=\p{Lu})|(?<=\p{Lu})(?=\p{Lu}\p{Ll})/u).filter(Boolean).map((p) => p.toLowerCase())
  .map((p) => (p.length < 2 || STOP.has(p) || /^\d+$/.test(p) ? null : rootOf(p)));
export const WORD = /[\p{L}_$][\p{L}\p{N}_$]*(?:-[\p{L}_$][\p{L}\p{N}_$]*)*/gu;
const pairs = (parts) => parts.flatMap((p, i) => (p && parts[i + 1] ? [`${p}+${parts[i + 1]}`] : []));
/** The terms of one word: its parts, and each two that stand together. */
export const termsOf = (word) => { const parts = partsOf(word); return [...parts.filter(Boolean), ...pairs(parts)]; };
/** The terms of a line or a text, where words that stand next to each other count as a pair too: "view projection" fits viewProjection. */
export const phrase = (text) => String(text).split(/[.,;:!?()[\]{}"\n]+/).flatMap((s) => {
  const parts = (s.match(WORD) ?? []).flatMap(partsOf);
  return [...parts.filter(Boolean), ...pairs(parts)];
});
