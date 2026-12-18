// Non-spin two-part lead headline helpers for the panel (mirrors swarm/mnm/outcome.mjs so T3 Code builds keep no external imports).
import type { AskedStatus, BestLead } from "./types";

const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "over", "under", "about",
  "next", "check", "lead", "shows", "show", "suggestive", "established", "thin", "not", "are", "was", "were",
]);
const ABBR_RE = /(?:^|[\s(,"'[])(?:(?:[a-z]\.){2,}|(?:vs|cf|ca|approx|et\s+al|fig|eq|ref|no|vol|ch|sec|dr|mr|mrs|ms|prof|sr|jr|st|eg|ie|inc|ltd)\.)$/i;
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const BOUNDARY_RE = /(?:,\s+|;\s+|—|\s+-\s+|\s+(?:but|though|although|however|yet|while)\s+)/i;
const OUTCOME_FAIL_RE = /\b(?:no|not|never|neither|nor|nothing|none|nowhere|without|lack(?:s|ed|ing)?|cannot|can't|fail(?:s|ed|ing|ure)?|brok(?:e|en)|break(?:s|ing)?|wrong|false|unsuccessful|ineffective|useless|worthless|worse|slower|slow(?:ed|er)?\s+down|regress(?:ed|es|ion)?|hurt(?:s|ing)?|harm(?:ed|s|ing)?|lost|lose(?:s|ing)?|miss(?:ed|es|ing)?|drop(?:ped|s|ping)?|abandon(?:ed|s|ing)?|reject(?:ed|s|ing)?|discard(?:ed|s)?|revert(?:ed|s)?|disprov(?:e|ed|es)|refut(?:e|ed|es)|inconclusive|unproven|unconfirmed|insufficient|unable|impossible|buggy|crash(?:ed|es|ing)?)\b|[a-z]+n['’]t\b/i;
const OUTCOME_MIXED_RE = /\b(?:mixed|partial(?:ly)?|half|incomplete|uneven|inconsistent|limited|fell\s+short|short\s+of|less\s+than|only\s+(?:part|some|half|helped|worked)|caveat|trade-?off)\b/i;

const cleanBit = (v: unknown) => String(v ?? "").trim().replace(/[.!?]+(?=\s)/g, ";").replace(/[.!?]+$/g, "").trim();
const escRe = (s: unknown) => String(s ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function splitFirst(text: unknown): { first: string; rest: string } {
  const s = String(text ?? "").trim();
  if (!s) return { first: "", rest: "" };
  for (const m of s.matchAll(/[.!?](?=\s|$)/g)) {
    const i = m.index + 1;
    if (m[0] === "." && i < s.length) {
      const before = s.slice(0, i), after = s.slice(i).trimStart();
      if (ABBR_RE.test(before) || (/(?:^|[\s(,"'[])etc\.$/i.test(before) && /^[a-z,]/u.test(after))) continue;
    }
    return { first: s.slice(0, i).trim(), rest: s.slice(i).trim() };
  }
  return { first: s, rest: "" };
}

const rawTokensOf = (text: unknown) => String(text ?? "").toLowerCase().match(/[\p{L}\p{M}\p{N}]+(?:[.%-][\p{L}\p{M}\p{N}]+)*/gu) ?? [];

function tokensOf(text: unknown): string[] {
  const raw = rawTokensOf(text);
  const kept = raw.filter((t) => ((/\p{N}/u.test(t) && t.length >= 2) || t.length >= 3 || CJK.test(t)) && !STOP.has(t));
  return [...new Set(kept.length ? kept : raw.filter((t) => !STOP.has(t)))];
}

function hasOverlap(haystack: string, needle: string): boolean {
  const ts = tokensOf(needle);
  if (!ts.length) return false;
  const hTokens = new Set(rawTokensOf(haystack)), h = haystack.toLowerCase();
  const hits = ts.filter((t) => ((!/\p{N}/u.test(t) && t.length >= 3) || CJK.test(t) ? h.includes(t) : hTokens.has(t))).length;
  return hits >= Math.min(2, ts.length);
}

function statesOutcome(text: string, askedStatus: AskedStatus | undefined): boolean {
  const cleaned = text.replace(/\b(?:no\s+(?:problem|problems|issue|issues|trouble|downside|downsides|regression|regressions)|not\s+only)\b/gi, " ").trim();
  if (!cleaned) return false;
  if (!/[a-z]/i.test(cleaned)) return true;
  return OUTCOME_FAIL_RE.test(cleaned) || (askedStatus === "mixed" && OUTCOME_MIXED_RE.test(cleaned));
}

function leadStartIndex(sentence: string, bestLead: BestLead): number {
  const strength = escRe(bestLead.strength);
  if (!strength) return -1;
  const re = new RegExp(`(?:^|[^\\p{L}\\p{N}])((?:(?:a|an|the)\\s+)?\\b${strength}\\b(?:\\s+(?:lead|result|signal|finding|effect))?)`, "giu");
  for (const m of sentence.matchAll(re)) {
    const idx = m.index + m[0].indexOf(m[1]!);
    if (/\b(?:not|never|cannot|can't|[a-z]+n['’]t)\s+(?:be\s+)?$/i.test(sentence.slice(0, idx))) continue;
    return idx;
  }
  return -1;
}

function opensWithFinding(clause: string, bestLead: BestLead): boolean {
  const cRaw = rawTokensOf(clause), fTokens = tokensOf(bestLead.finding);
  if (!cRaw.length || !fTokens.length) return false;
  const cLower = clause.toLowerCase();
  if (fTokens.length === 1) {
    const w = fTokens[0]!;
    if (CJK.test(w)) return cLower.trimStart().startsWith(w);
    const fRaw = rawTokensOf(bestLead.finding);
    return cRaw[0] === w || (fRaw.length >= 2 && cRaw[0] === fRaw[0] && cRaw[1] === fRaw[1]);
  }
  if (CJK.test(fTokens[0]!)) return fTokens.slice(0, 2).every((t) => cLower.slice(0, 20).includes(t));
  const headWindow = cRaw.slice(0, 5), firstIdx = headWindow.indexOf(fTokens[0]!);
  return firstIdx >= 0 && headWindow.slice(firstIdx + 1).includes(fTokens[1]!);
}

function isSpun(sentence: string, bestLead: BestLead, askedStatus: AskedStatus | undefined): boolean {
  const s = sentence.trim();
  if (!s) return true;
  if (leadStartIndex(s, bestLead) === 0) return true;
  const boundary = s.match(BOUNDARY_RE);
  const head = boundary ? s.slice(0, boundary.index) : s;
  if (leadStartIndex(head, bestLead) >= 0) return true;
  return opensWithFinding(head, bestLead) && !statesOutcome(head, askedStatus);
}

function complies(first: string, askedStatus: AskedStatus | undefined, bestLead: BestLead): boolean {
  if (!first) return false;
  const leadAt = leadStartIndex(first, bestLead);
  if (leadAt <= 0 || !statesOutcome(first.slice(0, leadAt), askedStatus) || isSpun(first, bestLead, askedStatus)) return false;
  const hasFinding = hasOverlap(first, bestLead.finding) || (Boolean(bestLead.effect) && hasOverlap(first, bestLead.effect));
  return Boolean(hasFinding && hasOverlap(first, bestLead.verifyNext));
}

export const needsLeadHeadline = (askedStatus?: AskedStatus, bestLead?: BestLead): bestLead is BestLead =>
  (askedStatus === "failed" || askedStatus === "mixed") &&
  Boolean(bestLead && typeof bestLead === "object") &&
  (bestLead!.strength === "suggestive" || bestLead!.strength === "established") &&
  String(bestLead!.finding ?? "").trim().length > 0 &&
  String(bestLead!.verifyNext ?? "").trim().length > 0;

export function formatLead(bestLead: BestLead): string {
  const finding = cleanBit(bestLead.finding), effect = cleanBit(bestLead.effect), scope = cleanBit(bestLead.scope);
  const strength = cleanBit(bestLead.strength), verifyNext = cleanBit(bestLead.verifyNext), lower = finding.toLowerCase();
  const bits: string[] = [];
  if (effect && !lower.includes(effect.toLowerCase())) bits.push(effect);
  if (scope && !lower.includes(scope.toLowerCase())) bits.push(scope);
  const extras = bits.length ? `, ${bits.join(", ")}` : "";
  return `${/^[aeiou]/i.test(strength) ? "an" : "a"} ${strength} lead shows ${finding}${extras}; next check: ${verifyNext}`;
}

export function withLead(text: string | null | undefined, askedStatus?: AskedStatus, bestLead?: BestLead, primary = ""): string {
  if (!needsLeadHeadline(askedStatus, bestLead)) return String(text ?? "");
  const { first, rest } = splitFirst(String(text ?? "").trim());
  if (complies(first, askedStatus, bestLead)) return String(text);
  const cleanHead = (s: string) => s.replace(/[.!?]+$/g, "").trim();
  const validHead = (s: string) => {
    if (!s || isSpun(s, bestLead, askedStatus)) return false;
    const at = leadStartIndex(s, bestLead);
    return statesOutcome(at >= 0 ? s.slice(0, at) : s, askedStatus);
  };
  let head: string;
  if (validHead(first)) {
    head = cleanHead(first);
  } else {
    const pFirst = splitFirst(primary).first;
    head = validHead(pFirst) ? cleanHead(pFirst) : (askedStatus === "failed" ? "The main idea failed" : "The main idea had mixed results");
  }
  return `${head}; however, ${formatLead(bestLead)}.${rest ? ` ${rest}` : ""}`;
}
