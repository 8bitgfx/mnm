// The failure-first headline (what failed, the lead, how strong, the next check) and the outcome the Explainer reads.
// Zero T3 globals and no imports: the panel bundles this same file (swarm/panel/src/lead.ts).

const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "over", "under", "about",
  "next", "check", "lead", "shows", "show", "suggestive", "established", "thin", "not", "are", "was", "were",
]);

const cleanBit = (v) => String(v ?? "").trim().replace(/[.!?]+(?=\s)/g, ";").replace(/[.!?]+$/g, "").trim();

const ALWAYS_ABBR_RE = /(?:^|[\s(,"'[])(?:(?:[a-z]\.){2,}|(?:vs|cf|ca|approx|et\s+al|dr|mr|mrs|ms|prof|st|eg|ie)\.)$/i;
const DATE_ABBR_RE = /(?:^|[\s(,"'[])(?:jan|feb|mar|apr|aug|sep|sept|oct|nov|dec|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)\.$/i;
const NUM_ABBR_RE = /(?:^|[\s(,"'[])(?:fig|eq|ref|vol|ch|sec|pp|p|art|par|para|ext|tel)\.$/i;
const CORP_ABBR_RE = /(?:^|[\s(,"'[])(?:inc|ltd|jr|sr|co|corp|dept|bros)\.$/i;

/** Splits text at the first sentence-ending punctuation, skipping decimals and common abbreviations. */
export const splitFirst = (text) => {
  const s = String(text ?? "").trim();
  if (!s) return { first: "", rest: "" };
  for (const m of s.matchAll(/[.!?](?=\s|$)/g)) {
    const i = m.index + 1;
    if (m[0] === "." && i < s.length) {
      const before = s.slice(0, i);
      const after = s.slice(i).trimStart();
      if (
        ALWAYS_ABBR_RE.test(before) ||
        (DATE_ABBR_RE.test(before) && /^(?:\d|[a-z])/u.test(after)) ||
        (NUM_ABBR_RE.test(before) && /^(?:\d|#|№|[a-z]|[A-Z](?=[\s,.;:)]|$))/u.test(after)) ||
        (/(?:^|[\s(,"'[])no\.$/i.test(before) && !/\b(?:is|was|are|were|be|answered|said)\s+no\.$/i.test(before) && /^(?:#|№|\d+(?:\.\d+)?[a-z]?(?![%\p{L}]))/u.test(after)) ||
        (CORP_ABBR_RE.test(before) && /^(?:\d|[a-z([,])/u.test(after)) ||
        (/(?:^|[\s(,"'[])etc\.$/i.test(before) && /^[a-z,]/u.test(after))
      ) continue;
    }
    return { first: s.slice(0, i).trim(), rest: s.slice(i).trim() };
  }
  return { first: s, rest: "" };
};

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const BOUNDARY_RE = /(?:,\s+|;\s+|—|\s+-\s+|\s+(?:but|though|although|however|yet|while)\s+)/i;
const OUTCOME_FAIL_RE = /\b(?:no|not|never|neither|nor|nothing|none|nowhere|without|lack(?:s|ed|ing)?|cannot|can't|fail(?:s|ed|ing|ure)?|brok(?:e|en)|break(?:s|ing)?|wrong|false|unsuccessful|ineffective|useless|worthless|worse|worsen(?:ed|s|ing)?|degrad(?:ed|es|ing)|deteriorat(?:ed|es|ing)|slower|slow(?:ed|er|s)?\s+down|regress(?:ed|es|ion|ions)?|hurt(?:s|ing)?|harm(?:ed|s|ing)?|lost|lose(?:s|ing)?|missed|misses|drop(?:ped|s|ping)|fell|fall(?:s|ing)?|shr[au]nk|shrink(?:s|ing)?|declin(?:ed|es|ing)|dipp?(?:ed|s|ping)|tank(?:ed|s|ing)?|plummet(?:ed|s|ing)?|abandoned|rejected|discarded|reverted|disprov(?:e|ed|es|ing)|refut(?:e|ed|es|ing)|inconclusive|unproven|unconfirmed|insufficient|unable|impossible|buggy|crash(?:ed|es|ing)?|error(?:ed|s|ing)?|panic(?:ked|s|ing)?|tim(?:ed?|es|ing)\s+out|time-?out|hung|deadlock(?:ed|s|ing)?|stall(?:ed|s|ing)?|stagnat(?:ed?|es|ing)|plateau(?:ed|s|ing)?|flatlin(?:ed?|es|ing)|unchanged|backfir(?:ed|es|ing)?|underperform(?:ed|s|ing)?|came\s+up\s+short|fell\s+short|hit\s+a\s+wall|dead\s+end|was\s+a\s+wash|(?:made|had|showed)\s+zero|(?:stay(?:ed|s|ing)?|remain(?:ed|s|ing)?|held|kept|was|were|is|are|went|turned\s+out)\s+(?:largely\s+|mostly\s+|completely\s+|essentially\s+|virtually\s+|nearly\s+|still\s+|pretty\s+)?(?:flat|the\s+same|identical|static|idle|stuck|unimproved|unhelpful|ineffective|neutral|inconclusive)|(?:cost|costs|latency|memory|cpu|ram|disk|errors?|failures?|overhead|size|time|p95|p99|load)\s+(?:rose|grew|climbed|spiked|jumped|doubled|tripled|increased|ballooned|bloated))\b|[a-z]+n['’]t\b/i;
const OUTCOME_MIXED_RE = /\b(?:mixed|partial(?:ly)?|half|incomplete|uneven|inconsistent|limited|fell\s+short|short\s+of|less\s+than|only\s+(?:part|some|half|helped|worked)|caveat|trade-?off)\b/i;
const ADVICE_PREFIX_RE = /^(?:(?:for\s+now|overall|instead|otherwise|still|simply|just|in\s+short|bottom\s+line)\s*,?\s*)*/i;
const IMPERATIVE_START_RE = /^(?:please\s+|let(?:'s|\s+us)\s+|(?:do\s+not|don['’]t)\s+|never\s+(?!(?:did|was|were|has|have|had|could|would|should)\b)[a-z]+|(?:keep|stay|stick|avoid|skip|drop|leave|revert|rollback|abandon|discard|reject|ignore|cancel|postpone|defer|prefer|follow|ship|deploy|merge|enable|disable|remove|delete|choose|pick|select|recommend|suggest|advise|use|try|switch|wait|stop|hold|continue|maintain|preserve|retain)\b)/i;
const RECOMMEND_RE = /^(?:(?:you|we|users?|teams?)\s+(?:should|ought\s+to|must|need\s+to|might\s+want\s+to)\b|(?:(?:it\s+is|it's)\s+)?(?:best|better|safer|advisable|recommended)\s+(?:not\s+)?to\b)/i;
const NON_REL_FAIL_VERB_RE = /\b(?:is|are|was|were|am|has|have|had|did|does|failed|broke|crashed|errored|hung|stalled|plateaued|stayed|remained|fell|dropped|hurt|harmed|worsened|degraded|timed\s+out|backfired)\b/i;
const PREP_START_RE = /^(?:on|in|at|by|for|with|without|under|over|from|into|during|before|after|across|among|between|through|despite|given|regarding|concerning|per|via|unlike|besides|except|instead\s+of|apart\s+from)\b/i;
const CLAUSE_VERB_RE = /\b(?:is|are|was|were|am|be|been|has|have|had|do|does|did|can|could|will|would|shall|should|may|might|must|failed|fails|broke|broken|helped|helps|worked|works|ran|runs|fell|falls|dropped|drops|stayed|stays|remained|remains|showed|shows|made|makes|gave|gives|hurt|hurts|harmed|harms|lost|loses|missed|misses|crashed|crashes|errored|errors|hung|hangs|stalled|stalls|plateaued|plateaus|timed|backfired|worsened|degraded|improved|passed|succeeded)\b/i;
const BENIGN_PHRASE_RE = /\b(?:(?:with|without|at|for)\s+(?:no|any)\s+(?:extra\s+\w+|additional\s+\w+|change|changes|cost|costs|problem|problems|issue|issues|trouble|downside|downsides|regression|regressions|overhead|harm|risk|risks|penalty|penalties|slowdown|delay|delays)|no\s+(?:problem|problems|issue|issues|trouble|downside|downsides|regression|regressions|extra\s+\w+|additional\s+\w+|harm|overhead|penalty|penalties|slowdown)|not\s+only|(?:on|for|in|at|with|under|over|across|among|from|to)\s+(?:the\s+|a\s+|an\s+|some\s+|many\s+|most\s+|our\s+|their\s+)?(?:slower|worse|smaller|older|weaker|lower|cheaper|less|fewer)\s+[a-z]+)\b/gi;
const escRe = (s) => String(s ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Words that fill a clause without naming anything, so "Nothing else to add" does not count as saying what failed.
const FILLER = new Set(["else", "add", "more", "say", "said", "note", "here", "there", "much", "report", "far", "yet", "now", "overall", "update", "news", "result", "results", "all", "everything", "anything", "something", "today"]);

const rawTokensOf = (text) =>
  String(text ?? "").toLowerCase().match(/[\p{L}\p{M}\p{N}]+(?:[.%-][\p{L}\p{M}\p{N}]+)*/gu) ?? [];

const tokensOf = (text) => {
  const raw = rawTokensOf(text);
  const kept = raw.filter((t) => ((/\p{N}/u.test(t) && t.length >= 2) || t.length >= 3 || CJK.test(t)) && !STOP.has(t));
  return [...new Set(kept.length ? kept : raw.filter((t) => !STOP.has(t)))];
};

/** How many of `needle`'s content words `haystack` has. */
const hits = (haystack, needle) => {
  const hTokens = new Set(rawTokensOf(haystack));
  const h = String(haystack ?? "").toLowerCase();
  return tokensOf(needle).filter((t) => ((!/\p{N}/u.test(t) && t.length >= 3) || CJK.test(t) ? h.includes(t) : hTokens.has(t))).length;
};
const hasOverlap = (haystack, needle) => {
  const n = tokensOf(needle).length;
  return n > 0 && hits(haystack, needle) >= Math.min(2, n);
};

const trimLeadBoundary = (text) => {
  let s = String(text ?? "").trim();
  for (let prev = ""; s !== prev;) {
    prev = s;
    s = s.replace(/\s+(?:a|an|the)$/i, "").replace(/(?:[,;:—]|\s-|\b(?:but|though|although|however|yet|while))$/i, "").trim();
  }
  return s;
};

const stripRelativeTail = (s) => String(s ?? "")
  .replace(/\b(?:that|which|who|whom|what)\s+(?:you|we|they|it)\s+(?:have|had|use|used|want|need|got|built|made)\b/gi, " ")
  .replace(/\b(?:you|we)\s+(?:have|had|use|used|want|need|got|built|made)\b/gi, " ");

const isAdvice = (text) => {
  const s = String(text ?? "").replace(ADVICE_PREFIX_RE, "").trim();
  if (!s) return false;
  if (/^(?:please\s+|let(?:'s|\s+us)\s+|(?:do\s+not|don['’]t)\s+|never\s+(?!(?:did|was|were|has|have|had|could|would|should)\b)[a-z]+)/i.test(s)) return true;
  if (RECOMMEND_RE.test(s)) return true;
  if (!IMPERATIVE_START_RE.test(s)) return false;
  return !NON_REL_FAIL_VERB_RE.test(stripRelativeTail(s));
};

/** Advice first ("Keep the present setup because the cache is not faster") is what to do, never what failed. */
const opensWithAdvice = (text) => {
  const s = String(text ?? "").replace(ADVICE_PREFIX_RE, "").trim();
  return isAdvice(s) || (IMPERATIVE_START_RE.test(s) && !/^\S+\s+of\b/i.test(s));
};

/** True when the clause has a failure (or, for mixed, a shortfall) word in its main clause. */
const statesOutcome = (text, askedStatus) => {
  let s = trimLeadBoundary(text);
  if (!s) return false;
  if (!/[a-z]/i.test(s)) return true;
  if (isAdvice(s)) return false;
  // Drop leading prepositional scope phrases (e.g., "On slower phones, ...") before checking the main clause.
  for (let m; PREP_START_RE.test(s) && (m = s.match(/^([^,]+),\s*/)) && !CLAUSE_VERB_RE.test(m[1]);) {
    s = s.slice(m[0].length).trim();
  }
  if (!s || (PREP_START_RE.test(s) && !CLAUSE_VERB_RE.test(s))) return false;
  const cleaned = s.replace(BENIGN_PHRASE_RE, " ").trim();
  if (!cleaned) return false;
  return OUTCOME_FAIL_RE.test(cleaned) || (askedStatus === "mixed" && OUTCOME_MIXED_RE.test(cleaned));
};

/**
 * True when the clause says what failed. With `bestLead.failure` (the run's own words for what failed) it must
 * carry most of those words; without it, it needs a failure word and something that failed, not just filler.
 */
const statesFailure = (clause, askedStatus, bestLead) => {
  const s = trimLeadBoundary(clause);
  if (!s || opensWithAdvice(s)) return false;
  const failure = cleanBit(bestLead?.failure);
  if (failure) {
    const n = tokensOf(failure).length;
    return n > 0 && hits(s, failure) >= Math.max(1, Math.min(2, n), Math.ceil(n / 2)) &&
      (statesOutcome(s, askedStatus) || !statesOutcome(failure, askedStatus));
  }
  if (!statesOutcome(s, askedStatus)) return false;
  const bare = s.replace(new RegExp(OUTCOME_FAIL_RE.source, "gi"), " ").replace(new RegExp(OUTCOME_MIXED_RE.source, "gi"), " ");
  return tokensOf(bare).some((t) => !FILLER.has(t));
};

/** Where the lead's strength word ("suggestive", "a suggestive lead") starts, skipping negated uses; -1 if absent. */
const leadStartIndex = (sentence, bestLead) => {
  const s = String(sentence ?? "");
  const strength = escRe(bestLead?.strength);
  if (!strength) return -1;
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])((?:(?:a|an|the)\\s+)?\\b${strength}\\b(?:\\s+(?:lead|result|signal|finding|effect))?)`, "giu");
  for (const m of s.matchAll(re)) {
    const idx = m.index + m[0].indexOf(m[1]);
    if (/\b(?:not|never|cannot|can't|[a-z]+n['’]t)\s+(?:be\s+)?$/i.test(s.slice(0, idx))) continue;
    return idx;
  }
  return -1;
};

/** The clause is the finding itself: it opens with the finding's first word and has most of its words. */
const opensWithFinding = (clause, bestLead) => {
  const f = tokensOf(bestLead?.finding);
  return f.length > 0 && tokensOf(clause)[0] === f[0] && hits(clause, bestLead.finding) >= Math.ceil((f.length * 2) / 3);
};

/**
 * Spin is good news first: the sentence opens with the lead (its strength word) or with the finding, and its first
 * clause does not say what failed. A failure clause that shares subject words with the finding is not spin.
 */
const opensWithLead = (sentence, bestLead, askedStatus) => {
  const s = String(sentence ?? "").trim().replace(ADVICE_PREFIX_RE, "");
  if (!s) return false;
  if (leadStartIndex(s, bestLead) === 0) return true;
  const boundary = s.match(BOUNDARY_RE);
  const head = boundary ? s.slice(0, boundary.index) : s;
  return opensWithFinding(head, bestLead) && !statesFailure(head, askedStatus, bestLead);
};

/** The first sentence says what failed, then the lead with its strength, the finding and the next check. */
const complies = (first, askedStatus, bestLead) => {
  const at = leadStartIndex(first, bestLead);
  if (at <= 0 || opensWithLead(first, bestLead, askedStatus)) return false;
  if (!statesFailure(first.slice(0, at), askedStatus, bestLead)) return false;
  const after = first.slice(at);
  return (hasOverlap(after, bestLead.finding) || Boolean(bestLead.effect && hasOverlap(after, bestLead.effect))) &&
    hasOverlap(after, bestLead.verifyNext);
};

/** The specific failure a sentence states before any lead, in its own words; "" when it states none. */
const failureIn = (sentence, askedStatus, bestLead) => {
  const s = String(sentence ?? "").trim();
  if (!s || opensWithLead(s, bestLead, askedStatus)) return "";
  const at = leadStartIndex(s, bestLead);
  const base = trimLeadBoundary((at >= 0 ? s.slice(0, at) : s).replace(/[.!?]+$/, ""));
  return statesFailure(base, askedStatus, bestLead) ? base : "";
};

/** What the Explainer gets to read: the outcome, without the paths and scripts behind it. `work`: a build's parts and jobs, for Show & Tell. */
export const outcomeOf = (end, work) => (end.answer ? {
  decision: end.answer.decision, why: end.answer.why,
  reasons: end.answer.claims.map((c) => ({ text: c.text, tested: c.mark ?? c.state })),
  ...(end.openFindings?.length && { turnedOutFalse: end.openFindings }),
  rejected: end.answer.rejected, nobodyKnows: end.answer.unsure, next: end.answer.next, careful: end.unproven ?? [],
  notes: end.notes ?? [],
  ...(end.answer.askedStatus && { askedStatus: end.answer.askedStatus }),
  ...(end.answer.bestLead && { bestLead: end.answer.bestLead }),
} : {
  summary: end.summary, finished: end.ok, checks: end.checks ?? [], notDone: end.unfinished ?? [],
  problems: end.openFindings ?? [], notChecked: end.unproven ?? [], notes: end.notes ?? [],
  ...(work && { work }),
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
  const raw = cleanBit(bestLead.finding);
  const finding = /^\p{Lu}\p{Ll}/u.test(raw) ? raw.charAt(0).toLowerCase() + raw.slice(1) : raw;
  const effect = cleanBit(bestLead.effect);
  const scope = cleanBit(bestLead.scope);
  const strength = cleanBit(bestLead.strength);
  const verifyNext = cleanBit(bestLead.verifyNext);
  const lower = finding.toLowerCase();
  const bits = [];
  if (effect && !lower.includes(effect.toLowerCase())) bits.push(effect);
  if (scope && !lower.includes(scope.toLowerCase())) bits.push(scope);
  const extras = bits.length ? `, ${bits.join(", ")}` : "";
  const article = /^[aeiou]/i.test(strength) ? "an" : "a";
  return `${article} ${strength} lead shows ${finding}${extras}; next check: ${verifyNext}`;
};

/**
 * The headline from its fields, in this order: what failed, the lead, how strong it is, the next check.
 * `failure` is the specific failure; without one it says the main idea failed (or had mixed results).
 */
export const leadHeadline = (askedStatus, bestLead, failure = "") => {
  const what = String(failure ?? "").trim().replace(/[.!?]+$/, "") || cleanBit(bestLead?.failure) ||
    (askedStatus === "failed" ? "The main idea failed" : "The main idea had mixed results");
  return `${capital(what)}; however, ${formatLead(bestLead)}.`;
};

/**
 * Ensures the first sentence states the failed/mixed primary outcome first, then the lead, strength, and next check.
 * A first sentence that already does is kept. Otherwise the headline is built from fields: the run's own words for
 * what failed (`bestLead.failure`), else the failure the text or `primary` states, else the generic one. Advice the
 * text opened with ("Keep the present setup.") follows the headline and is never used as the failure.
 */
export const withLead = (text, askedStatus, bestLead, primary = "") => {
  if (!needsLeadHeadline(askedStatus, bestLead)) return String(text ?? "");
  const { first, rest } = splitFirst(String(text ?? "").trim());
  if (complies(first, askedStatus, bestLead)) return String(text);
  const failure = cleanBit(bestLead.failure) || failureIn(first, askedStatus, bestLead) ||
    failureIn(splitFirst(primary).first, askedStatus, bestLead);
  const at = leadStartIndex(first, bestLead);
  const pre = at >= 0 ? trimLeadBoundary(first.slice(0, at)) : first.replace(/[.!?]+$/, "");
  const keep = pre && (opensWithAdvice(pre) || (at < 0 && !opensWithLead(first, bestLead, askedStatus) &&
    !failureIn(first, askedStatus, bestLead))) ? `${capital(pre)}.` : "";
  const tail = [keep, rest].filter(Boolean).join(" ");
  return `${leadHeadline(askedStatus, bestLead, failure)}${tail ? ` ${tail}` : ""}`;
};

/** Enforces the two-part non-spin headline on an Explainer output and preserves askedStatus/bestLead. */
export const finalizeSimple = (value, outcome) => {
  const askedStatus = value.askedStatus ?? outcome?.askedStatus;
  const bestLead = value.bestLead ?? outcome?.bestLead;
  const primary = outcome?.decision ?? outcome?.summary ?? "";
  const answer = withLead(value.answer, askedStatus, bestLead, primary);
  return { ...value, answer, ...(askedStatus && { askedStatus }), ...(bestLead && { bestLead }) };
};
