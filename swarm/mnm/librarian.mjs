// The Librarian: reads what the team had to read, so that the next one gets a short card instead. A cheap model, next to the real work. Nobody
// waits for it to begin, and without it everything goes on as before. Part of the workflow: it uses the globals that T3 sets.
import * as B from "./briefs.mjs";
import { keep, pageOf, wanted } from "./cards.mjs";
import { jsonLines, readText } from "./files.mjs";
import { blobs } from "./repo.mjs";
import { part } from "./roles.mjs";
import { note, runFile } from "./runs.mjs";
import * as Shape from "./schemas.mjs";

const LEAST = 3; // fewer files than this aren't worth somebody's start

/** `pick(name)` returns a model or null. `dir`: the project as it was when the run began. */
export const librarian = ({ run, goal, root, dir, project, workspace, code, pick }) => Effect.gen(function* () {
  const asked = yield* code("files for the library", async () => {
    const threads = jsonLines(readText(runFile(run))).filter((e) => e.thread && ["thread", "said"].includes(e.type)).map((e) => e.thread);
    try { return await wanted(root, dir, await blobs(dir), [...new Set(threads)]); } catch { return []; }
  });
  if (asked.length < LEAST) return;
  const m = yield* pick("pick librarian");
  if (!m) return;
  const page = yield* code("page before", async () => pageOf(root));
  const brief = B.ours(B.librarian({ files: asked.map((a) => a.file), page, goal }) + part("Librarian"));
  const r = yield* T3.agent.try("librarian", { project, model: m.model, title: "Librarian", brief, returns: Shape.Cards, timeout: "6 minutes", workspace });
  yield* code("file cards", async () => {
    let n = 0;
    try { if (r.outcome === "done") n = keep(root, dir, await blobs(dir), asked, r.value); } catch {} // a full disk is no reason to fail a run
    note(run, { type: "cards", who: "Librarian", model: m.id, thread: r.thread?.threadId, files: n, plain: n ? `The Librarian summed up ${n} ${n === 1 ? "file" : "files"}, so nobody has to read all of ${n === 1 ? "it" : "them"} again.` : "The Librarian has nothing new for the library." });
  });
});
