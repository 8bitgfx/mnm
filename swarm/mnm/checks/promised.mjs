// Does a hidden test hold the work to something that was promised? Each test file quotes the words it tests, and code looks them up.
// Whoever writes tests likes them, and a wrong one can never pass: before this, most hidden tests that failed were wrong themselves.
import fs from "node:fs";
import path from "node:path";
import { EVIL } from "../run/repo.mjs";

/** Only letters and digits, so that quotes, line breaks and markdown make no difference. */
const plain = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const COMMENT = /^\s*(?:\/\/+|#+|\/?\*+|--|;+|"""|''')\s?/;
/** A quote shorter than this fits anywhere. */
const LEAST = 10;

/** Every quote after "Promise:" in a file, each as written on its line and with the comment lines that follow it. */
export function quotes(text) {
  const rows = text.replace(/\r/g, "").split("\n");
  return rows.flatMap((row, i) => {
    const at = /\bPromise:\s*(.+)$/.exec(row);
    if (!at) return [];
    const more = [];
    for (const next of rows.slice(i + 1, i + 12)) {
      if (!COMMENT.test(next) || /\bPromise:/.test(next)) break;
      more.push(next.replace(COMMENT, ""));
    }
    // The quote may go on over some of the next lines, and nobody says over how many.
    return [more.map((_, n) => [at[1], ...more.slice(0, n + 1)].join(" ")).concat(at[1])];
  });
}

/** Files that hold tests. A helper, a list of inputs or a config beside them promises nothing. */
export const holdsTests = (file) => /(?:^|[._-])(?:tests?|spec)(?:[._-]|$)/i.test(path.basename(file)) || /[a-z0-9]Tests?\.\w+$/.test(file);

/** The hidden test files in `dir` that quote nothing out of `sources` (the goal, the contract, the promises). */
export function unpromised(dir, sources) {
  const at = path.join(dir, EVIL), said = sources.map(plain);
  if (!fs.existsSync(at)) return [];
  const there = (q) => { const p = plain(q); return p.length >= LEAST && said.some((s) => s.includes(p)); };
  return fs.readdirSync(at, { recursive: true }).map(String)
    .filter((f) => holdsTests(f) && !/(^|[\\/])(__pycache__|node_modules)[\\/]/.test(f) && fs.statSync(path.join(at, f)).isFile())
    .filter((f) => !quotes(fs.readFileSync(path.join(at, f), "utf8")).some((ways) => ways.some(there)))
    .map((f) => `${EVIL}/${f.replaceAll("\\", "/")}`);
}
