// The Librarian keeps the library useful for whoever comes next: a card for each long file the team had to read, and what was found out sorted
// by subject, with what no longer holds marked and what belongs together joined. A cheap model, next to the real work. Nobody waits for it to begin, and without it everything goes on as before.
// Part of the workflow: it uses the globals that T3 sets.
import * as B from "../agents/briefs.mjs";
import { keep, pageOf, wanted } from "./cards.mjs";
import { jsonLines, readText } from "../basics/files.mjs";
import { blobs } from "../run/repo.mjs";
import { part } from "../agents/roles.mjs";
import { note, runFile } from "../run/runs.mjs";
import * as Shape from "../agents/schemas.mjs";
import { doubtful, doubtOf, keepOutdated } from "./settle.mjs";
import { keepLinks, keepTopics, numbered, unsorted } from "./topics.mjs";

const LEAST = 3; // fewer files than this aren't worth somebody's start
const many = (n, one, more) => `${n} ${n === 1 ? one : more}`;

/** `pick(name)` returns a model or null. `dir`: the project as it was when the run began. */
export const librarian = (o) => Effect.all([files(o), subjects(o)], { concurrency: 2 });

const files = ({ run, goal, root, dir, project, workspace, code, pick, hire }) => Effect.gen(function* () {
  const asked = yield* code("files for the library", async () => {
    const threads = jsonLines(readText(runFile(run))).filter((e) => e.thread && ["thread", "said"].includes(e.type)).map((e) => e.thread);
    try { return await wanted(root, dir, await blobs(dir), [...new Set(threads)]); } catch { return []; }
  });
  if (asked.length < LEAST) return;
  const m = yield* pick("pick librarian");
  if (!m) return;
  const page = yield* code("page before", async () => pageOf(root));
  const brief = B.ours(B.librarian({ files: asked.map((a) => a.file), page, goal }) + part("Librarian"));
  const r = yield* hire("librarian", { project, model: m.model, title: "Librarian", brief, returns: Shape.Cards, timeout: "6 minutes", workspace });
  yield* code("file cards", async () => {
    let n = 0;
    try { if (r.outcome === "done") n = keep(root, dir, await blobs(dir), asked, r.value); } catch {} // a full disk is no reason to fail a run
    note(run, { type: "cards", who: "Librarian", model: m.id, thread: r.thread?.threadId, files: n, plain: n ? `The Librarian summed up ${many(n, "file", "files")}, so nobody has to read all of ${n === 1 ? "it" : "them"} again.` : "The Librarian has nothing new for the library." });
  });
});

const subjects = ({ run, root, dir, project, workspace, code, pick, hire }) => Effect.gen(function* () {
  const { asked, more, pages, ids } = yield* code("notes to sort", async () => {
    try {
      const doubt = doubtOf(root, await blobs(dir).catch(() => null)), asked = unsorted(root, doubt), more = asked.length ? doubtful(root, asked, doubt) : [];
      return { asked, more, ...numbered(root, asked, more) };
    } catch { return { asked: [] }; }
  });
  if (!asked.length) return;
  const m = yield* pick("pick librarian for notes");
  if (!m) return;
  const brief = B.ours(B.sorting({ notes: asked, pages, doubtful: more }) + part("Librarian"));
  const r = yield* hire("librarian sorts", { project, model: m.model, title: "Librarian", brief, returns: Shape.Topics, timeout: "8 minutes", workspace });
  yield* code("subjects", async () => {
    let n = 0, old = 0, links = 0;
    try { if (r.outcome === "done") { n = keepTopics(root, asked, ids, r.value.topics); old = keepOutdated(root, ids, r.value.outdated); links = keepLinks(root, ids, r.value.links); } } catch {}
    const also = `${old ? ` ${many(old, "older note was", "older notes were")} replaced by what is known now.` : ""}${links ? ` ${many(links, "pair of subjects belongs", "pairs of subjects belong")} together.` : ""}`;
    note(run, { type: "cards", who: "Librarian", model: m.id, thread: r.thread?.threadId, files: 0, notes: n ? asked.length : 0, ...(old && { replaced: old }), ...(links && { links }), plain: n ? `The Librarian sorted ${many(asked.length, "note", "notes")} into ${many(n, "subject", "subjects")}.${also}` : `The Librarian could not sort the notes this time.${also}` });
  });
});
