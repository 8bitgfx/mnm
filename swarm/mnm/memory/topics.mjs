// What is known about a project, sorted by subject: one page for each, with what holds, what failed and what is open, and behind every line
// the notes it stands on. The Librarian sorts (librarian.mjs). Code numbers the notes, marks what it can't find in them, and never throws a line away.
import fs from "node:fs";
import path from "node:path";
import { readJson } from "../basics/files.mjs";
import { all, bookFile, doubts, ENDS, flat, fullText, idOf, KINDS, stands } from "./notes.mjs";

const at = (root) => path.join(path.dirname(bookFile(root)), "topics.json");
/** { topics: [{ title, short, at, lines: [{ text, from: [ids], mark }] }], sorted: [ids] } */
const load = (root) => { const t = readJson(at(root)); return { topics: t?.topics ?? [], sorted: t?.sorted ?? [] }; };

const KNOWS = new Set(["finding", "experiment", "deadend", "result", "decision", "source", "gotcha", "open", "mistake"]);
const ENOUGH = 10, MOST = 70, EACH = 900, SHOWN = 14; // new notes worth a sorting, notes at once, characters of one, topics in a brief

/** The notes nobody sorted yet, oldest first, as { id, line }. None while there are too few to be worth somebody's time. */
export function unsorted(root) {
  const { sorted } = load(root), done = new Set(sorted);
  const news = all(root).filter((n) => KNOWS.has(n.kind) && stands(n, root) && !done.has(n.id));
  return news.length < ENOUGH ? [] : news.slice(0, MOST).map((n) => ({ id: n.id, line: lineOf(root, n) }));
}
const lineOf = (root, n) => `[${[KINDS[n.kind], n.end && ENDS[n.end], !n.proven && "unchecked", doubts(n).trim(), n.at.slice(0, 10)].filter(Boolean).join(", ")}] ${flat(`${fullText(root, n) || n.text}${n.why && !n.full && !n.body ? ` Why: ${n.why}` : ""}`, EACH)}`;

/** The pages there are, in the numbers of this sorting: what the Librarian may go on from. `asked`: the new notes. Returns { pages, ids }, where number n is ids[n - 1]. */
export function numbered(root, asked) {
  const ids = asked.map((a) => a.id), num = (id) => { if (!ids.includes(id)) ids.push(id); return ids.indexOf(id) + 1; };
  const pages = load(root).topics.map((t) => `${t.title}: ${t.short}\n${t.lines.map((l) => `- ${l.text} [${l.from.map(num).join(", ")}]`).join("\n")}`);
  return { pages: pages.join("\n\n"), ids };
}

const key = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const figures = (s) => [...String(s).replace(/(\d),(?=\d{3})/g, "$1").matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => String(Number(m[0].replace(",", "."))));

/** Takes the pages that came back over the old ones. Returns how many were written. */
export function keepTopics(root, asked, ids, back) {
  const store = load(root), notes = new Map(all(root).map((n) => [n.id, n])), now = new Date().toISOString();
  // "note 12" means nothing once the list is gone.
  const named = (s) => String(s ?? "").replace(/\bnotes? (\d+)\b/gi, (all, i) => ids[i - 1] ?? all);
  let n = 0;
  for (const t of back ?? []) {
    const title = flat(t.title, 80), old = store.topics.find((x) => key(x.title) === key(title));
    const lines = (t.lines ?? []).flatMap((l) => {
      const text = flat(named(l.text), 500), from = [...new Set((l.from ?? []).map((i) => ids[i - 1]).filter(Boolean))];
      if (!text) return [];
      const there = new Set(from.flatMap((id) => (notes.has(id) ? figures(`${notes.get(id).text} ${notes.get(id).why ?? ""} ${fullText(root, notes.get(id))}`) : [])));
      const odd = from.length ? [...new Set(figures(text.replace(/\bn_[0-9a-f]+/g, "")).filter((f) => f.length > 1 && !there.has(f)))] : [];
      return [{ text, from, mark: !from.length ? "no note says this" : odd.length ? `not in its notes: ${odd.slice(0, 4).join(", ")}` : "" }];
    });
    if (!title || !lines.length) continue;
    // Whatever an earlier page said and this one forgot stays.
    const cited = new Set(lines.flatMap((l) => l.from)), lost = (old?.lines ?? []).filter((l) => l.from.length && !l.from.some((id) => cited.has(id)));
    const page = { title: old?.title ?? title, short: flat(named(t.short), 240), at: now, lines: [...lines, ...lost] };
    if (old) Object.assign(old, page); else store.topics.push(page);
    n++;
  }
  if (!n) return 0;
  store.sorted = [...new Set([...store.sorted, ...asked.map((a) => a.id)])];
  fs.mkdirSync(path.dirname(at(root)), { recursive: true });
  const tmp = `${at(root)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, at(root));
  return n;
}

/** The pages as notes, so that they are found, suggested and opened like any other. `notes`: those that still stand, to say what was taken back since. */
export function topics(root, notes) {
  const by = new Map(notes.flatMap((n) => [n, ...(n.also ?? [])].map((x) => [x.id, n])));
  return load(root).topics.map((t) => {
    const lines = t.lines.filter((l) => !l.from.length || l.from.some((id) => by.has(id))), from = [...new Set(lines.flatMap((l) => l.from))].flatMap((id) => (by.has(id) ? [by.get(id).id] : []));
    const wrong = (l) => { return l.from.map((id) => by.get(id) && doubts(by.get(id))).find(Boolean) ?? ""; };
    return {
      id: idOf("topic", key(t.title)), at: t.at, kind: "topic", text: flat(`${t.title}: ${t.short}`, 400), files: [], from: [...new Set(from)], by: "the Librarian", run: undefined, runs: [], seen: 1, proven: false,
      body: lines.map((l) => `- ${l.text}${l.mark ? ` (${l.mark})` : ""}${wrong(l)} [${l.from.join(", ")}]`).join("\n"),
    };
  }).filter((t) => t.body);
}

/** For whoever plans: which subjects there are, newest first. "" without any. */
export function subjects(root) {
  const pages = all(root).filter((n) => n.kind === "topic").reverse().slice(0, SHOWN);
  return pages.length ? `\n\n# What is known about this project, by subject (sorted by a cheap AI; open a page with library read <id>, and from there the note behind each line)\n${pages.map((t) => `- ${t.id} ${t.text} (${t.from.length} notes)`).join("\n")}` : "";
}
