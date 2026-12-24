// Which notes no longer hold because another one shows it. The Librarian says which (librarian.mjs), and code looks whether she may: only what is
// at least as well shown takes a place, and nothing is deleted. Take it back with `notes --restore <id>`.
import { all, byId, clash, fullText, replace, sameThing, stale, stands, weakenedMap, words } from "./notes.mjs";
import { KNOWS, lineOf } from "./topics.mjs";

const SHOWN = 12, EACH = 400, AT_ONCE = 8; // older notes in doubt for her to look at, characters of one, notes that may lose their place in one sorting

/** Per note what code found against it, or "": what it stands on fell, or its files (`blobs`: file -> git id now) or packages changed since. */
export function doubtOf(root, blobs) {
  const weak = weakenedMap(root);
  return (n) => weak.get(n.id) ?? stale(root, n, blobs);
}

/** Older notes with something against them, as { id, line }. First those that a new one (`asked`) is about, then the newest. */
export function doubtful(root, asked, doubt) {
  const notes = all(root), news = asked.flatMap((a) => byId(notes, a.id) ?? []), skip = new Set(news.map((n) => n.id));
  const near = (n) => (news.some((x) => clash(x, n)) ? 2 : news.some((x) => sameThing(x.text, n.text)) ? 1 : 0);
  return notes.filter((n) => KNOWS.has(n.kind) && !n.replaced && !skip.has(n.id) && stands(n, root) && (n.disputed || n.contra || doubt(n))).reverse()
    .map((n) => ({ n, fit: near(n) })).sort((a, b) => b.fit - a.fit).slice(0, SHOWN).map(({ n }) => ({ id: n.id, line: lineOf(root, n, doubt(n), EACH) }));
}

const shown = (n) => !!n.proven && n.end !== "thin";
/** Why `by` can't take the place of `old`, or "". `weak`: notes whose ground fell. */
export function refused(root, old, by, weak = new Map()) {
  if (!old || !by || old.id === by.id) return "one of them isn't there";
  if (![old, by].every((n) => KNOWS.has(n.kind))) return "not something that was found out";
  if (old.by === "the user") return "the user said it";
  if (by.shared && !old.shared) return "anybody may have written it in the repo";
  if (by.replaced || by.disputed || by.contra || weak.has(by.id)) return "it is in doubt itself";
  if (shown(old) && !shown(by)) return "it is less well shown";
  if (shown(old) === shown(by) && !(by.at > old.at)) return "it is older";
  // A wrong number in the list names a note about something else.
  const mine = words(`${old.text} ${old.why ?? ""} ${fullText(root, old)}`);
  return [...words(`${by.text} ${by.why ?? ""} ${fullText(root, by)}`)].filter((w) => mine.has(w)).length < 2 ? "they are about different things" : "";
}

/** Marks what the Librarian says no longer holds. `back`: [{ old, by, why }], where number n is ids[n - 1]. Returns how many were marked. */
export function keepOutdated(root, ids, back) {
  let n = 0;
  for (const o of (back ?? []).slice(0, AT_ONCE)) {
    const notes = all(root), old = byId(notes, ids[o.old - 1]), by = byId(notes, ids[o.by - 1]); // read again each time: the one before may have changed it
    if (old?.replaced || refused(root, old, by, weakenedMap(root, notes))) continue;
    replace(root, old.id, by.id, o.why, "the Librarian");
    n++;
  }
  return n;
}
