// The parts of a contract that one job needs. The contract of a big build is longer than everything else a worker is told, and most of it is
// about other people's files. Plain code picks, word for word: nothing is summed up, so nothing can get lost on the way without being named.
import path from "node:path";

const LONG = 5000; // shorter than this, everybody gets all of it
const HEAD = /^(#{1,3}) +(.+)$/;

/** [{ title, text }]: what stands before the first heading has no title. Split at the level that has the most headings, not inside code. */
export function sections(contract) {
  const lines = contract.split("\n"), heads = [];
  let code = false;
  for (const [i, l] of lines.entries()) {
    if (/^\s*```/.test(l)) code = !code;
    const m = !code && HEAD.exec(l);
    if (m) heads.push({ i, level: m[1].length, title: m[2].trim() });
  }
  const per = [1, 2, 3].map((n) => heads.filter((h) => h.level === n).length), level = per.findIndex((n) => n > 1) + 1;
  const cuts = level ? heads.filter((h) => h.level <= level) : [];
  const at = [{ i: 0, title: "" }, ...cuts];
  return at.map((h, k) => ({ title: h.title, text: lines.slice(h.i, at[k + 1]?.i).join("\n").trim() })).filter((s) => s.text);
}

const FILE = /[\w./-]*\w\.(?:[a-z]{1,5}|\{[\w,]+\})\b/i;
const NAME = /`([A-Za-z_$][\w$.]{4,})(?:\(|`)/g;
const has = (text, word) => new RegExp(`(^|[^\\w$])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w$])`).test(text);

/**
 * { text, rest }: what this job needs to know of the contract, and the titles of what was left out. It gets the parts that name its files or
 * those of the jobs it builds on, that define a name its instructions use, that the instructions point to, and those for everybody.
 */
export function forJob(contract, { files = [], instructions = "" }, near = []) {
  const all = sections(contract), whole = { text: contract, rest: [] };
  if (contract.length < LONG || all.length < 4) return whole;
  // By its last name, unless several parts are about files of that name (eight times solve.py): then with the folder it is in.
  const mine = [...files, ...near].map((f) => f.replace(/\\/g, "/").replace(/^\.?\//, "")).filter((f) => path.posix.basename(f).includes(".")).map((f) => {
    const last = path.posix.basename(f), two = f.split("/").slice(-2).join("/"), hits = (name) => all.filter((s) => has(s.text, name)).length;
    return two !== last && hits(last) > 2 && hits(two) ? two : last;
  });
  const names = [...new Set([...instructions.matchAll(NAME)].map((m) => m[1]))].filter((n) => all.filter((s) => has(s.text, n)).length <= 2);
  const asked = new Set([...instructions.matchAll(/(?:§|\b(?:sections?|parts?|contract)\s+§?)(\d+)/gi)].map((m) => m[1]));
  const keep = all.map((s) => !s.title || !FILE.test(s.title) && !/^\d+[.)]/.test(s.title) || mine.some((f) => has(s.text, f)) || names.some((n) => has(s.text, n)) || asked.has(/^(?:§|part |section )?(\d+)\b/i.exec(s.title)?.[1]));
  const rest = all.flatMap((s, i) => (keep[i] ? [] : [{ n: i + 1, title: s.title }]));
  return rest.length ? { text: all.filter((_, i) => keep[i]).map((s) => s.text).join("\n\n"), rest } : whole;
}
