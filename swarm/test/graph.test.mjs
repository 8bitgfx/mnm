// kit graph: one answer about some names, from a graph that is as new as the files. CodeGraph itself is a stand-in here.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { graph } from "../mnm/kit/graph.mjs";

test("the graph is made once and brought up to date after that, sends nothing out, and a long answer is cut", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-graph-")), ran = [];
  const run = async (name, args, cwd, { env }) => { ran.push(args.join(" ").replaceAll(dir, ".")); assert.deepEqual([name, cwd, env.CODEGRAPH_TELEMETRY], ["codegraph", dir, "0"]); return { ok: true, out: args[0] === "explore" ? "line\n".repeat(9000) : "add <- total" }; };
  try {
    assert.match(await graph(dir, ["add", "total"], run), /more characters\. Name fewer things\.\]$/);
    fs.mkdirSync(path.join(dir, ".codegraph")); fs.writeFileSync(path.join(dir, ".codegraph/codegraph.db"), "");
    assert.equal(await graph(dir, ["--callers", "add"], run), "add <- total");
    assert.deepEqual(ran, ["init . --yes --local-only", "explore --path . add total", "sync .", "callers --path . add"]);
    await assert.rejects(graph(dir, ["--callers"], run), /kit graph <names>/);
    await assert.rejects(graph(dir, ["add"], async () => ({ ok: false, missing: true, out: "codegraph is not available on this computer." })), /Use find, map and rg/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
