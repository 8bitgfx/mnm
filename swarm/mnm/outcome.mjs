// Pure outcome shaping and non-spin two-part lead headline helpers. Zero T3 globals.

const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "over", "under", "about",
  "next", "check", "lead", "shows", "show", "suggestive", "established", "thin", "not", "are", "was", "were",
]);

const cleanBit = (v) => String(v ?? "").trim().replace(/[.!?]+(?=\s)/g, ";").replace(/[.!?]+$/g, "").trim();

const splitFirst = (text) => {
  const s = String(text ?? "").trim();
  if (!s) return { first: "", rest: "" };
  const m = s.match(/[.!?](?=\s|$)/);
  if (!m) return { first: s, rest: "" };
  const i = m.index + 1;
  return { first: s.slice(0, i).trim(), rest: s.slice(i).trim() };
};

const tokensOf = (text) => {
  const raw = String(text ?? "").toLowerCase().match(/[a-z0-9]+(?:[.%-][a-z0-9]+)*/g) ?? [];
  return [...new Set(raw.filter((t) => (/\d/.test(t) || t.length >= 3) && !STOP.has(t)))];
};

const hasOverlap = (haystack, needle) => {
  const ts = tokensOf(needle);
  if (!ts.length) return false;
  const h = haystack.toLowerCase();
  const hits = ts.filter((t) => h.includes(t)).length;
  return hits >= Math.min(2, ts.length);
};

const isSpun = (sentence, bestLead) => {
  const s = String(sentence ?? "").trim();
  if (!s) return true;
  const lower = s.toLowerCase();
  const positions = [];
  if (bestLead?.strength) {
    const m = lower.match(new RegExp(`\\b${bestLead.strength.toLowerCase()}\\b`));
    if (m) positions.push(m.index);
  }
  const fWords = tokensOf(bestLead?.finding).slice(0, 3);
  for (const w of fWords) {
    const idx = lower.indexOf(w);
    if (idx !== -1) { positions.push(idx); break; }
  }
  if (!positions.length) return false;
  const leadPos = Math.min(...positions);
  const boundary = s.match(/(?:,\s+|;\s+|—|\s+-\s+|\s+(?:but|though|although|however|yet|while)\s+)/i);
  return !boundary || boundary.index >= leadPos;
};

const complies = (first, bestLead) => {
  if (!first) return false;
  const strengthRe = new RegExp(`\\b${bestLead.strength}\\b`, "i");
  if (!strengthRe.test(first)) return false;
  const hasFinding = hasOverlap(first, bestLead.finding) || (bestLead.effect && hasOverlap(first, bestLead.effect));
  const hasNext = hasOverlap(first, bestLead.verifyNext);
  return hasFinding && hasNext && !isSpun(first, bestLead);
};

/** What the Explainer gets to read: the outcome, without the paths and scripts behind it. */
export const outcomeOf = (end) => (end.answer ? {
  decision: end.answer.decision, why: end.answer.why,
  reasons: end.answer.claims.map((c) => ({ text: c.text, tested: c.mark ?? c.state })),
  rejected: end.answer.rejected, nobodyKnows: end.answer.unsure, next: end.answer.next, careful: end.unproven ?? [],
  notes: end.notes ?? [],
  ...(end.answer.askedStatus && { askedStatus: end.answer.askedStatus }),
  ...(end.answer.bestLead && { bestLead: end.answer.bestLead }),
} : {
  summary: end.summary, finished: end.ok, checks: end.checks ?? [], notDone: end.unfinished ?? [],
  problems: end.openFindings ?? [], notChecked: end.unproven ?? [], notes: end.notes ?? [],
  ...(end.score && { score: end.score }),
  ...(end.askedStatus && { askedStatus: end.askedStatus }),
  ...(end.bestLead && { bestLead: end.bestLead }),
});

/** True only when the primary outcome failed/mixed and a suggestive or established lead has finding + next check. */
export const needsLeadHeadline = (askedStatus, bestLead) =>
  (askedStatus === "failed" || askedStatus === "mixed") &&
  Boolean(bestLead && typeof bestLead === "object") &&
  (bestLead.strength === "suggestive" || bestLead.strength === "established") &&
  String(bestLead.finding ?? "").trim().length > 0 &&
  String(bestLead.verifyNext ?? "").trim().length > 0;

/** Formats a bestLead into a single clause without sentence-breaking punctuation. */
export const formatLead = (bestLead) => {
  const finding = cleanBit(bestLead.finding);
  const effect = cleanBit(bestLead.effect);
  const scope = cleanBit(bestLead.scope);
  const strength = cleanBit(bestLead.strength);
  const verifyNext = cleanBit(bestLead.verifyNext);
  const lower = finding.toLowerCase();
  const bits = [];
  if (effect && !lower.includes(effect.toLowerCase())) bits.push(effect);
  if (scope && !lower.includes(scope.toLowerCase())) bits.push(scope);
  const extras = bits.length ? `, ${bits.join(", ")}` : "";
  return `a ${strength} lead shows ${finding}${extras}; next check: ${verifyNext}`;
};

/** Ensures the first sentence states the failed/mixed primary outcome first, then the lead, strength, and next check. */
export const withLead = (text, askedStatus, bestLead, primary = "") => {
  if (!needsLeadHeadline(askedStatus, bestLead)) return String(text ?? "");
  const raw = String(text ?? "").trim();
  const { first, rest } = splitFirst(raw);
  if (complies(first, bestLead)) return String(text);
  let head;
  if (!first || isSpun(first, bestLead)) {
    const pFirst = splitFirst(primary).first;
    head = pFirst && !isSpun(pFirst, bestLead)
      ? pFirst.replace(/[.!?]+$/g, "").trim()
      : (askedStatus === "failed" ? "The main idea failed" : "The main idea had mixed results");
  } else {
    head = first.replace(/[.!?]+$/g, "").trim();
  }
  return `${head}; however, ${formatLead(bestLead)}.${rest ? ` ${rest}` : ""}`;
};

/** Enforces the two-part non-spin headline on an Explainer output and preserves askedStatus/bestLead. */
export const finalizeSimple = (value, outcome) => {
  const askedStatus = value.askedStatus ?? outcome?.askedStatus;
  const bestLead = value.bestLead ?? outcome?.bestLead;
  const primary = outcome?.decision ?? outcome?.summary ?? "";
  const answer = withLead(value.answer, askedStatus, bestLead, primary);
  return { ...value, answer, ...(askedStatus && { askedStatus }), ...(bestLead && { bestLead }) };
};
