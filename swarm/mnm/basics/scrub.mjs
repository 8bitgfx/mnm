// Takes folders of this computer and anything that looks like a key out of text that is about to leave it.
import os from "node:os";

/** What can only be a key, by its shape. */
const KEYS = [
  /\b(?:sk|pk|rk)[-_][\w-]{16,}/g, /\bgh[pousr]_\w{16,}/g, /\bgithub_pat_\w+/g, /\bglpat-[\w-]+/g, /\bxox[a-z]-[\w-]+/g, /\b(?:hf|npm)_\w{20,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, /\bAIza[\w-]{30,}/g, /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g,
];
const SECRETS = [
  /-----BEGIN [\s\S]*/g,
  ...KEYS,
  /\bbearer\s+[\w.~+/=-]{12,}/gi,
  // The name may go on, as in SECRET_KEY or PASSWORD_PROD, but not to say where or how much. A value in quotes may have spaces.
  // It is looked for once in each word with dashes, from its start: trying every part of one took minutes on a long "token-token-...".
  /\b(?<=(?<![\w-])-*)[\w-]*(?:password|passwd|secret|token|api[_-]?key)(?:[_-](?!(?:files?|filename|paths?|dirs?|urls?|names?|counts?|limits?|len|length|types?|ids|based|budget|usage|used|size|expiry|expires|ttl|reset|scanning)(?![A-Za-z0-9]))[A-Za-z0-9]+)*["']?\s*[:=]\s*(?:"[^"\r\n]*"|'[^'\r\n]*'|["']?[^\s"',;]+)/gi,
  /(?<=\bauthorization["']?\s*[:=]\s*["']?)basic\s+[\w+/=-]{8,}/gi,
  /(?<=:\/\/)[^\s/@]+@/g,
  /\b(?=\w*\d)(?=\w*[a-z])(?=\w*[A-Z])\w{32,}\b/g, // long and mixed: no word, no git id
];
const FOLDERS = [
  /(?<![A-Za-z])[A-Za-z]:[\\/][^\s"'`)\]]*/g, /\\\\[\w.-]+\\[^\s"'`)\]]+/g,
  /(?<![\w.:/])\/(?:[a-z]\/)?(?:Users|home|root|tmp|var|private|mnt|opt|srv|Volumes)\/[^\s"'`)\]]+/g,
];
const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\\|\//g, "[\\\\/]+");

// A whole private key, or its first line with what follows it. A file that only names that line, such as a reader of keys, stays as it is.
const PRIVATE = /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----(?:[\w+/=\s:,.\\-]{0,20000}?-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|(?:(?:\s|\\[nr])*[A-Za-z0-9+/=]{24,})+)/g;
/** Only what can't be anything but a key. For code that an AI has to judge: there `token = next()` has to stay as it is. */
export const dropKeys = (text) => [PRIVATE, ...KEYS].reduce((s, re) => s.replace(re, "[removed]"), String(text));

/** Words that show that a key is made up, as in a test or a manual. */
const MADE_UP = /example|fake|dummy|sample|placeholder|test|your|xxx|1234|abcd|secret/i;
/** What can only be a real key in this text. Stricter than what is taken out of a chat: finished work must not fail over a class name or a made-up key. */
export const keysIn = (text) => [...(String(text).match(PRIVATE) ?? []), ...KEYS.flatMap((re) => String(text).match(re) ?? []).filter((k) => /\d/.test(k) && /[a-z]/i.test(k) && new Set(k).size > 11 && !MADE_UP.test(k))];

/** `root`: the project's folder, whose files are written relative to it. */
export function scrub(text, root) {
  let out = String(text);
  // By name first: these may have spaces in them.
  if (root) out = out.replace(new RegExp(`${literal(root)}(?![\\w-])`, "gi"), ".");
  out = out.replace(new RegExp(`${literal(os.homedir())}(?:[\\\\/][^\\s"'\`)\\]]*)?(?![\\w-])`, "gi"), "[folder]");
  for (const r of FOLDERS) out = out.replace(r, "[folder]");
  for (const r of SECRETS) out = out.replace(r, "[removed]");
  return out;
}
