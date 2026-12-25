// What a command printed, shorter, with nothing lost that an agent would act on. Goes by the shape of the lines and not by the command, because most calls are chains of several.
// The rules for diffs, listings, search hits and test runs follow RTK (github.com/rtk-ai/rtk, Apache-2.0, src/cmds), rewritten here in JavaScript.

/** These print a file. What is in it may be needed to the letter, so only absurdly long lines are cut. */
const READS = /(?:^|[;&(]\s*|\bdo\s+)(?:cat|sed|head|tail|nl|bat|awk|less|type|Get-Content)\b(?!\s*<<)/;
const HIT = /^((?:[A-Za-z]:)?[^\s:]+\.\w{1,8}|(?:[A-Za-z]:)?[^\s:]*[\\/][^\s:]+)([:-])(\d+)\2/;
const ENTRY = /^([-dl])[rwxsStT-]{9}[+.@]?\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(?:\w{3}\s+\d+\s+[\d:]+|\d{4}-\d\d-\d\d[ T][\d:.]+(?: [+-]\d{4})?)\s+(.+)$/;
const PASSED = /^\s*(?:✔|✓|√|ok \d+\b|PASS\b|\S+ PASSED\b|test .+ \.\.\. ok$)/;
const INNER = /^\s+at .*(?:\(node:|node_modules[\\/]|[\\/]site-packages[\\/])/;
const LINE = 300, READ_LINE = 1500, RUN = 4, CONTEXT = 1;

const cut = (l, n) => (l.length > n ? `${l.slice(0, Math.floor(n * 0.75))} … ${l.slice(-Math.floor(n * 0.15))} [${l.length} characters]` : l);
const size = (n) => (n < 1024 ? `${n}B` : n < 1048576 ? `${Math.round(n / 1024)}K` : `${(n / 1048576).toFixed(1)}M`);
/** Two lines that say the same about another number, time or id. */
const shape = (l) => l.replace(/\b[0-9a-f]{7,}\b|\d+(?:[.,:]\d+)*/gi, "0").trim();

/** The lines from `at` on that `fits` takes, up to the first it doesn't. */
const stretch = (lines, at, fits) => { let n = at; while (n < lines.length && fits(lines[n], n)) n++; return n; };

/** Hits of one file under its name, once. Every hit stays. */
function hits(lines, at) {
  const [head, file, mark] = HIT.exec(lines[at]), out = [file];
  const end = stretch(lines, at, (l) => { const m = HIT.exec(l); return m?.[1] === file; });
  if (end - at < 2 || !head) return null;
  for (let i = at; i < end; i++) out.push(` ${cut(lines[i].slice(file.length + mark.length), LINE)}`);
  return { end, out };
}

/** A diff without index lines, and with one line around each change. */
function diff(lines, at) {
  const end = stretch(lines, at + 1, (l) => /^(?:diff --git |index |@@ |[ +\-\\]|(?:new|deleted) file|old mode|new mode|similarity|rename|Binary|$)/.test(l)), out = [];
  const changed = (i) => i > at && i < end && /^[+-]/.test(lines[i]);
  for (let i = at; i < end; i++) {
    const l = lines[i];
    if (/^(?:index |--- |\+\+\+ )/.test(l) && !/^\+\+\+ \/dev|^--- \/dev/.test(l) && /^(?:index |--- [ab"]|\+\+\+ [ab"])/.test(l)) continue;
    if (/^ |^$/.test(l) && ![...Array(CONTEXT * 2 + 1).keys()].some((d) => changed(i + d - CONTEXT))) { if (out.at(-1) !== " …") out.push(" …"); continue; }
    out.push(cut(l, LINE * 2));
  }
  return { end, out };
}

/** Name and size of each entry. A folder ends in /. */
function listing(lines, at) {
  const end = stretch(lines, at, (l) => ENTRY.test(l));
  if (end - at < 3) return null;
  return { end, out: lines.slice(at, end).flatMap((l) => { const [, t, n, name] = ENTRY.exec(l); return /^\.\.?$/.test(name) ? [] : [t === "d" ? `${name}/` : `${name}  ${size(Number(n))}`]; }) };
}

/** `run`: at least so many lines in a row that fit become one that counts them. */
function many(lines, at, fits, say, run) {
  const end = stretch(lines, at, fits);
  return end - at >= run ? { end, out: say(lines.slice(at, end)) } : null;
}

export function shrink(text, command = "") {
  // Colours, and what a progress bar wrote over itself.
  const lines = text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\r\n/g, "\n").replace(/[^\n]*\r(?!\n)/g, "").split("\n"), out = [];
  if (READS.test(command)) return lines.map((l) => cut(l, READ_LINE)).join("\n");
  for (let i = 0; i < lines.length;) {
    const l = lines[i], same = shape(l);
    const part = l.startsWith("diff --git ") ? diff(lines, i) : HIT.test(l) ? hits(lines, i) : ENTRY.test(l) ? listing(lines, i)
      : PASSED.test(l) ? many(lines, i, (x) => PASSED.test(x), (xs) => [`[${xs.length} passed]`], RUN)
        : INNER.test(l) ? many(lines, i, (x) => INNER.test(x), (xs) => [`    [${xs.length} lines inside packages]`], 2)
          : same.length > 12 && /0/.test(same) ? many(lines, i, (x) => shape(x) === same, (xs) => [cut(xs[0], LINE), `[${xs.length - 2} more like it]`, cut(xs.at(-1), LINE)], RUN) : null;
    if (part) { out.push(...part.out); i = part.end; } else { if (l.trim() || out.at(-1)?.trim()) out.push(cut(l, LINE * 2)); i++; }
  }
  return out.join("\n");
}
