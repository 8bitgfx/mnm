// Takes folders of this computer and anything that looks like a key out of text that is about to leave it.
import os from "node:os";

const SECRETS = [
  /-----BEGIN [\s\S]*/g,
  /\b(?:sk|pk|rk)[-_][\w-]{16,}/g, /\bgh[pousr]_\w{16,}/g, /\bgithub_pat_\w+/g, /\bglpat-[\w-]+/g, /\bxox[a-z]-[\w-]+/g, /\b(?:hf|npm)_\w{20,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, /\bAIza[\w-]{30,}/g, /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g,
  /\bbearer\s+[\w.~+/=-]{12,}/gi,
  /\b[\w-]*(?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*["']?[^\s"',;]+/gi,
  /(?<=:\/\/)[^\s/@]+@/g,
  /\b(?=\w*\d)(?=\w*[a-z])(?=\w*[A-Z])\w{32,}\b/g, // long and mixed: no word, no git id
];
const FOLDERS = [
  /(?<![A-Za-z])[A-Za-z]:[\\/][^\s"'`)\]]*/g, /\\\\[\w.-]+\\[^\s"'`)\]]+/g,
  /(?<![\w.:/])\/(?:[a-z]\/)?(?:Users|home|root|tmp|var|private|mnt|opt|srv|Volumes)\/[^\s"'`)\]]+/g,
];
const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\\|\//g, "[\\\\/]+");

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
