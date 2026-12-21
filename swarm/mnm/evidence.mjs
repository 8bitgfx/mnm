// Evidence fingerprinting and recall: binds cached claim checks and Referee verdicts to claim fields and relevant file contents.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { git } from "./shell.mjs";

const SMALL = 1e6, ALL = 5e7;
const SKIP_PROOF = /(^|[\\/])(__pycache__|node_modules)[\\/]/;
const FILE_TOKEN = /(?:^|[\s"'=(])([\w./-]+\.(?:[cm]?[jt]sx?|py|rs|go|json|ya?ml|toml|csv|tsv|txt|sh|sql))(?=$|[\s"'),:;])/g;

/** Extracts candidate relative file paths referenced by a claim's check command that exist inside `dir`. */
export function filesInCheck(dir, check = "") {
  if (!dir || !check) return [];
  const root = path.resolve(dir), found = new Set();
  for (const m of String(check).matchAll(FILE_TOKEN)) {
    const rel = m[1].replace(/^\.\//, "");
    const abs = path.resolve(root, rel);
    if (!abs.startsWith(root + path.sep)) continue;
    try { if (fs.statSync(abs).isFile()) found.add(path.relative(root, abs).replace(/\\/g, "/")); } catch {}
  }
  return [...found].sort();
}

function hashFile(h, abs, label, budget) {
  let stat;
  try { stat = fs.statSync(abs); } catch { h.update(`${label}:missing\n`); return; }
  if (!stat.isFile()) return;
  h.update(`${label}:${stat.size}:`);
  if (stat.size <= SMALL && budget.total + stat.size <= ALL) {
    h.update(fs.readFileSync(abs));
    budget.total += stat.size;
  } else {
    h.update(String(stat.mtimeMs));
  }
  h.update("\n");
}

/**
 * Deterministic content fingerprint of the relevant files for a check (plus `mnm-proof/`).
 * - When `files` are provided, hashes ONLY those files + `mnm-proof/` so unrelated repo changes don't invalidate evidence.
 * - Otherwise hashes `HEAD^{tree}`, the actual **contents** of any dirty/untracked files (not just porcelain names), and `mnm-proof/`.
 */
export async function evidenceRev(dir, files = []) {
  if (!dir) return "";
  const h = crypto.createHash("sha256");
  const budget = { total: 0 };
  const scoped = [...new Set(files)].filter(Boolean).sort();
  if (scoped.length) {
    h.update("scope:files\n");
    for (const rel of scoped) hashFile(h, path.resolve(dir, rel), `file:${rel}`, budget);
  } else {
    const tree = await git(dir, "rev-parse", "HEAD^{tree}").catch(() => "");
    h.update(`tree:${tree}\n`);
    // Hash actual contents of modified/untracked files instead of status text alone.
    const raw = await git(dir, "status", "--porcelain", "-uall").catch(() => "");
    const dirty = raw.split("\n").filter(Boolean).map((line) => {
      const rest = line.slice(3).trim();
      const arrow = rest.indexOf(" -> ");
      return arrow >= 0 ? rest.slice(arrow + 4) : rest;
    }).sort();
    for (const rel of dirty) hashFile(h, path.resolve(dir, rel), `dirty:${rel}`, budget);
  }
  const proof = path.join(dir, "mnm-proof");
  if (fs.existsSync(proof)) {
    const entries = fs.readdirSync(proof, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => {
        const full = path.join(f.parentPath, f.name);
        return { full, rel: path.relative(proof, full).replace(/\\/g, "/") };
      })
      .filter((f) => !SKIP_PROOF.test(f.rel))
      .sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
    for (const f of entries) hashFile(h, f.full, `proof:${f.rel}`, budget);
  }
  return h.digest("hex").slice(0, 16);
}

/** Evidence cache key for a claim: binds text, check command, stated method/basis, and relevant content revision. */
export const claimKey = (c, rev = "") => `${c.text}\n${c.check ?? ""}\n${c.how ?? ""}\n${c.basis ?? ""}\n${rev}`;

/**
 * The verdicts that count for these claims. One from an earlier round still counts only when the claim's text, check, method,
 * basis and underlying content revision (`rev`) didn't change, and this round has none or ran out of time before it.
 */
export function recall(known, claims, { value, cut }, rev = "") {
  return claims.flatMap((c, i) => {
    const key = claimKey(c, rev);
    const now = value?.verdicts.find((v) => v.n === i + 1), old = known.get(key);
    if (old && (!now || (cut && now.state === "unclear"))) return [{ ...old, n: i + 1, how: `Tested in an earlier round: ${old.how}` }];
    if (now && now.state !== "unclear") known.set(key, now);
    else if (now) known.delete(key);
    return now ? [now] : [];
  });
}
