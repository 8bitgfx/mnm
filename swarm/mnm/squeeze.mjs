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
