// P5: Two finished builds with one part each and the same first line of their goal,
// but different work, give different pictures of what is different now, with and without the Explainer's words.
import assert from "node:assert/strict";
import { test } from "node:test";
import { buildEvents, loadMnm, t } from "./_helper.mjs";

const pic = (rep) => rep.blocks.find((b) => b.kind === "flow" && b.title === "What is different now, and why");

// P5: "Two finished builds with one part each and the same first line of their goal, but different work, give different pictures of what is different now, with and without the Explainer's words."
test("P5 identical goal first line with different work yields different pictures without Explainer", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const goal = "Improve search\nDetails differ below.";
  const a = reportOf(buildEvents({
    goal,
    lanes: [{ id: "idx", title: "Index", goal: "Build a trigram index.", tasks: [{ id: "t1", title: "Index", needs: [], difficulty: "easy" }] }],
    jobs: [{ at: t(4), type: "job", job: "t1", lane: "idx", label: "Index", state: "done", text: "Added trigram indexing for substring queries." }],
    simple: null,
  }), { run: "r-a" });
  const b = reportOf(buildEvents({
    goal: "Improve search\nCompletely different detail.",
    lanes: [{ id: "rank", title: "Ranking", goal: "Rank recent items higher.", tasks: [{ id: "t1", title: "Rank", needs: [], difficulty: "easy" }] }],
    jobs: [{ at: t(4), type: "job", job: "t1", lane: "rank", label: "Rank", state: "done", text: "Added recency decay to search scoring." }],
    simple: null,
  }), { run: "r-b" });

  const pa = pic(a), pb = pic(b);
  assert.ok(pa && pb, "both runs must produce the outcome flow");
  assert.notDeepEqual(pa.nodes.map((n) => n.label), pb.nodes.map((n) => n.label));
  assert.notDeepEqual(pa.edges.map((e) => e.label), pb.edges.map((e) => e.label));
});

// P5: "...with and without the Explainer's words."
test("P5 identical goal first line with different Explainer changes yields different pictures", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const goal = "Improve search";
  const a = reportOf(buildEvents({
    goal,
    simple: { answer: "Indexed.", why: ["Fast."], sure: "Tested.", changes: [{ before: "Linear scan", now: "Trigram index", why: "10x faster" }] },
  }), { run: "r-a" });
  const b = reportOf(buildEvents({
    goal,
    simple: { answer: "Ranked.", why: ["Better."], sure: "Tested.", changes: [{ before: "Alphabetical order", now: "Recency-weighted rank", why: "Finds fresh docs first" }] },
  }), { run: "r-b" });

  const pa = pic(a), pb = pic(b);
  assert.ok(pa && pb);
  assert.notDeepEqual(pa.nodes.map((n) => n.label), pb.nodes.map((n) => n.label));
  assert.notDeepEqual(pa.edges.map((e) => e.label), pb.edges.map((e) => e.label));
});
