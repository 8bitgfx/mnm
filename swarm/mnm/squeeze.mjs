// Long command output, cut to what matters: the failures with the lines around them, and the end.
const BAD = /\b(error|errors|fail(ed|ure|ures)?|exception|traceback|panicked|assert\w*|expected|received|actual|undefined|cannot|not found|denied|timed? ?out|unresolved)\b|^\s*(not ok|[✖✗✘×✕❌]|E\s{2,}|>\s)|\bTS\d{4}\b/i;
const DULL = /^\s*(ok \d|✔|✓|√|PASS\b|\.+$|npm (notice|warn)|added \d+|at .*node:internal|at .*node_modules)|\b0 (errors?|failed|failures)\b/i;

export function squeeze(out, max = 3500) {
  const text = out.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/[^\n]*\r(?!\n)/g, "").replace(/\r/g, "");
  if (text.length <= max) return text;
  const lines = text.split("\n").map((l) => (l.length > 400 ? `${l.slice(0, 300)} … ${l.slice(-80)}` : l));
  const end = []; // the summary most tools print last
  let left = Math.floor(max * 0.3);
  for (let i = lines.length - 1; i >= 0 && left > lines[i].length; i--) { end.unshift(i); left -= lines[i].length + 1; }
  const keep = new Set(end), seen = new Set();
  left = Math.floor(max * 0.65);
  for (let i = 0; i < (end[0] ?? lines.length) && left > 0; i++) {
    if (!BAD.test(lines[i]) || DULL.test(lines[i])) continue;
    const same = lines[i].replace(/\d+/g, "0").trim();
    if (seen.has(same)) continue; // the same complaint a hundred times is one complaint
    seen.add(same);
    for (let j = Math.max(0, i - 1); j <= Math.min(lines.length - 1, i + 3); j++) if (!keep.has(j) && !DULL.test(lines[j])) { keep.add(j); left -= lines[j].length + 1; }
  }
  const at = [...keep].sort((a, b) => a - b), res = [];
  for (const [k, i] of at.entries()) {
    const gap = i - (k ? at[k - 1] : -1) - 1;
    if (gap) res.push(`[… ${gap} lines]`);
    res.push(lines[i]);
  }
  return res.join("\n");
}

/**
 * A long list of matches ("file:line: text"). Every file is always named with its number of matches: an agent that
 * sees a shortened list as the whole list changes one file, and calls thirty done.
 */
export function matches(out, max = 12000) {
  const text = out.trimEnd();
  if (text.length <= max) return text;
  const by = new Map(), lines = text.split("\n").filter(Boolean);
  for (const l of lines) {
    const file = /^((?:[A-Za-z]:)?[^:\n]+?)(?::|-)\d+(?::|-)/.exec(l)?.[1] ?? /^((?:[A-Za-z]:)?[^:\n]+):/.exec(l)?.[1] ?? "";
    by.set(file, [...(by.get(file) ?? []), l.length > 240 ? `${l.slice(0, 240)} …` : l]);
  }
  const files = [...by], named = files.slice(0, 300), each = Math.max(1, Math.floor(max / 2 / named.length / 120));
  const head = `[TOO LONG TO SHOW ALL: ${lines.length} lines in ${files.length} files. Every file is listed, not every line.]`;
  const body = named.map(([f, xs]) => `${f || "(no file)"} (${xs.length})`);
  let left = max - head.length - body.join("\n").length;
  for (const [i, [, xs]] of named.entries()) for (const x of xs.slice(0, each)) if ((left -= x.length + 3) > 0) body[i] += `\n  ${x}`;
  return [head, ...body, ...(files.length > 300 ? [`… and ${files.length - 300} more files. Search one folder at a time.`] : [])].join("\n");
}

/** JSON too long to read: what it is made of, and its first rows. Null when it isn't JSON. */
export function outline(out) {
  let v; try { v = JSON.parse(out); } catch { return null; }
  if (!v || typeof v !== "object") return null;
  const brief = (x, deep) => Array.isArray(x) ? `list of ${x.length}${x.length && deep ? `: ${brief(x[0], deep - 1)}` : ""}`
    : x && typeof x === "object" ? `{ ${Object.entries(x).slice(0, 30).map(([k, y]) => `${k}: ${deep ? brief(y, deep - 1) : Array.isArray(y) ? "list" : typeof y}`).join(", ")}${Object.keys(x).length > 30 ? `, … ${Object.keys(x).length} keys in all` : ""} }` : typeof x === "string" ? "text" : String(x === null ? "null" : typeof x);
  const rows = Array.isArray(v) ? v : Object.values(v).find((x) => Array.isArray(x) && x.length) ?? [];
  return `JSON, ${out.length} characters. ${brief(v, 3).slice(0, 1500)}${rows.length ? `\nFirst ${Math.min(3, rows.length)} of ${rows.length} rows:\n${rows.slice(0, 3).map((r) => JSON.stringify(r).slice(0, 400)).join("\n")}` : ""}`;
}

/** The lines of a log that fit the words best, in their own order. A line with rarer words, or more of them, wins. */
export function seek(text, words, max = 4000) {
  const lines = text.split("\n"), low = lines.map((l) => l.toLowerCase()), want = [...new Set(words.map((w) => w.toLowerCase()).filter(Boolean))];
  const weight = want.map((w) => { const n = low.filter((l) => l.includes(w)).length; return n ? Math.log(1 + lines.length / n) : 0; });
  const hits = low.map((l, i) => ({ i, score: want.reduce((s, w, k) => s + (l.includes(w) ? weight[k] : 0), 0) })).filter((x) => x.score > 0);
  if (!hits.length) return "No line has any of those words.";
  const keep = [];
  let left = max;
  for (const h of hits.sort((a, b) => b.score - a.score || a.i - b.i)) {
    const l = `${h.i + 1}: ${lines[h.i].slice(0, 400)}`;
    if ((left -= l.length + 1) < 0) break;
    keep.push([h.i, l]);
  }
  return [...keep.sort((a, b) => a[0] - b[0]).map((x) => x[1]), ...(keep.length < hits.length ? [`[${hits.length} lines have one of those words; these ${keep.length} fit best. Use rarer words for others.]`] : [])].join("\n");
}
