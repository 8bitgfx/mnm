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
