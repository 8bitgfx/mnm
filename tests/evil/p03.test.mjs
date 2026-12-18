// P3: For a finished build with a single part and a single job whose Explainer gave changes,
// the first visual block is the flow What is different now, and why, and it holds every given
// before and now as nodes and every why as the words on the arrow between them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { assertValidFlow, buildEvents, loadMnm } from "./_helper.mjs";

const VISUAL = new Set(["flow", "bars", "table"]);

// P3: "the first visual block is the flow What is different now, and why, and it holds every given before and now as nodes and every why as the words on the arrow between them."
test("P3 first visual block maps each Explainer change to Before -> Now nodes with why on the edge", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const changes = [
    { before: "Every lookup hit disk", now: "Hot users stay in memory", why: "Cuts page load time" },
    { before: "Cache could grow forever", now: "Oldest entries are evicted", why: "Keeps RAM bounded" },
    { before: "No way to clear stale users", now: "Updates drop the cached entry", why: "Prevents stale profiles" },
  ];
  const events = buildEvents({
    simple: { answer: "Lookups are cached.", why: ["Faster."], sure: "Tests passed.", changes },
  });
  const rep = reportOf(events, { run: "r1" });
  const firstVisual = rep.blocks.find((b) => VISUAL.has(b.kind));
  assert.ok(firstVisual, "expected a visual block");
  assert.equal(firstVisual.kind, "flow");
  assert.equal(firstVisual.title, "What is different now, and why");
  assertValidFlow(assert, firstVisual);

  const byId = new Map(firstVisual.nodes.map((n) => [n.id, n]));
  for (const c of changes) {
    const bNode = firstVisual.nodes.find((n) => n.label.includes(c.before));
    const nNode = firstVisual.nodes.find((n) => n.label.includes(c.now));
    assert.ok(bNode, `missing Before node for "${c.before}"`);
    assert.ok(nNode, `missing Now node for "${c.now}"`);
    assert.match(bNode.label, /^Before:/);
    assert.match(nNode.label, /^Now:/);
    assert.equal(bNode.state, "plain");
    const edge = firstVisual.edges.find((e) => e.from === bNode.id && e.to === nNode.id);
    assert.ok(edge, `missing edge from Before(${c.before}) to Now(${c.now})`);
    assert.equal(edge.label, c.why);
    assert.ok(byId.has(edge.from) && byId.has(edge.to));
  }
});

// Contract: "For each of the simple event's changes (at most 4)"
test("P3 caps Explainer changes at 4 pairs with valid node ids", async () => {
  const { reportOf } = await loadMnm("report.mjs");
  const changes = Array.from({ length: 6 }, (_, i) => ({
    before: `Old state ${i + 1}`,
    now: `New state ${i + 1}`,
    why: `Reason ${i + 1}`,
  }));
  const rep = reportOf(buildEvents({ simple: { answer: "Done.", why: ["Ok."], sure: "High.", changes } }), { run: "r1" });
  const flow = rep.blocks.find((b) => VISUAL.has(b.kind));
  assert.equal(flow.kind, "flow");
  assert.equal(flow.title, "What is different now, and why");
  assert.ok(flow.nodes.length <= 8, `expected at most 8 nodes (4 pairs), got ${flow.nodes.length}`);
  assert.ok(flow.edges.length <= 4, `expected at most 4 edges, got ${flow.edges.length}`);
  assertValidFlow(assert, flow);
});
