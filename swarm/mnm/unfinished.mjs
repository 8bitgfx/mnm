// Work that is only not finished yet, and work that can be done side by side: what keeps a build from starting over and from standing in line.

/** Their time was up, or something they started themselves was still going. More time helps there, unlike with a real dead end. */
const TIME = /\b(?:(?:out of|ran out of|no) time\b(?! ?zones?)|time (?:ran|is|was|has run) (?:out|up)|time[- ]?(?:limit|budget|expired)|(?:turn|session) (?:has )?ended (?:early|before))/i;
const OWN = /\b(?:in the background|background (?:\w+ )?(?:task|job|command|process|run|benchmark|script)s?|still running|kit (?:run|check)|(?:sweep|benchmark|command|suite|script|run) (?:has|have|had)(?:n't| not)(?: yet)? (?:finished|ended|completed)|within this (?:session|turn))\b/i;
/** Is this `blocked` only about time, or about their own command that hadn't ended? `late`: code stopped them at the limit. */
export const onlyUnfinished = (blocked, late = false) => !!blocked && (late || TIME.test(blocked) || OWN.test(blocked));

const norm = (f) => String(f).replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/?\**$/, "").toLowerCase();
const touch = (a, b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);
/**
 * Splits what is broken into groups that share no file, so that each can be repaired at the same time. `where`: [{ n, files }], the files a
 * repair of number n touches. One without files could be anywhere, so then it all stays with one worker. At most `most` groups.
 */
export function groups(broken, where, most = 3) {
  const files = broken.map((_, i) => (where ?? []).filter((w) => w.n === i + 1).flatMap((w) => w.files).map(norm));
  if (broken.length < 2 || files.some((fs) => !fs.length || fs.some((f) => !f || f === "."))) return broken.length ? [broken] : [];
  let out = [];
  for (const [i, fs] of files.entries()) {
    const with_ = out.filter((g) => g.files.some((a) => fs.some((b) => touch(a, b))));
    out = [...out.filter((g) => !with_.includes(g)), { is: [...with_.flatMap((g) => g.is), i], files: [...with_.flatMap((g) => g.files), ...fs] }];
  }
  while (out.length > Math.max(1, most)) {
    const [a, b, ...rest] = out.sort((x, y) => x.is.length - y.is.length);
    out = [...rest, { is: [...a.is, ...b.is], files: [...a.files, ...b.files] }];
  }
  return out.map((g) => g.is.sort((x, y) => x - y)).sort((x, y) => x[0] - y[0]).map((is) => is.map((i) => broken[i]));
}
