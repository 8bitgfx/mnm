// Evidence fingerprinting and recall: binds cached claim checks and the Checker's verdicts to claim fields and relevant file contents.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { git } from "../basics/shell.mjs";

const SMALL = 1e6, ALL = 5e7;
const SKIP_PROOF = /(^|[\\/])(__pycache__|node_modules)[\\/]/;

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

const FILE_TOKEN = /(?:^|[\s"'=(])([\w./-]+\.\w+)(?=$|[\s"'),:;])/g;
/** The files inside `dir` that these claims' checks name. Git says nothing about an ignored one, such as a data file. */
function named(dir, claims) {
  const root = path.resolve(dir), all = claims.flatMap((c) => [...String(c.check ?? "").matchAll(FILE_TOKEN)].map((m) => path.resolve(root, m[1])));
  return [...new Set(all)].filter((f) => f.startsWith(root + path.sep) && fs.existsSync(f)).map((f) => path.relative(root, f)).sort();
}

/**
 * Fingerprint of what the claims' checks stand on: the commit's tree, the contents of changed and new files, `mnm-proof/`, and the files
 * the checks name. Not only those: `pytest test_a.py` also stands on the code that test imports. An ignored file that no check names isn't seen.
 */
export async function evidenceRev(dir, claims = []) {
  if (!dir) return "";
  const h = crypto.createHash("sha256");
  const budget = { total: 0 };
  h.update(`tree:${await git(dir, "rev-parse", "HEAD^{tree}").catch(() => "")}\n`);
  // With -z names come as they are. Otherwise git puts quotes around a name with a space or an accent, and no such file is found.
  const raw = (await git(dir, "status", "--porcelain", "-z", "-uall").catch(() => "")).split("\0"), dirty = [];
  for (let i = 0; i < raw.length; i++) {
    if (!raw[i]) continue;
    dirty.push(raw[i].slice(3));
    if (/^[RC]|^.[RC]/.test(raw[i])) dirty.push(raw[++i]); // the old name comes after it, as an entry of its own
  }
  for (const rel of dirty.filter((f) => !SKIP_PROOF.test(f)).sort()) {
    const at = path.resolve(dir, rel);
    if (fs.existsSync(path.join(at, ".git"))) h.update(`repo:${rel}:${await evidenceRev(at)}\n`); // a submodule: git names only its folder
    else hashFile(h, at, `dirty:${rel}`, budget);
  }
  for (const rel of named(dir, claims)) hashFile(h, path.resolve(dir, rel), `named:${rel}`, budget);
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
