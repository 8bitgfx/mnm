// The code around some names in one answer: their source, who calls them and what a change reaches. CodeGraph (github.com/colbymchenry/codegraph) reads the project into .codegraph/ and answers from there.
import fs from "node:fs";
import path from "node:path";
import { use } from "../computer/tools.mjs";

/**
 * From this many code files on the agents hear of it. In a small test (two runs each way) a question about a project of 400 files cost a quarter less with it, and one about a project
 * of 80 files nothing less, because there a search finds the place at once.
 */
export const WORTH_IT = 150;
const MOST = 16000, FIRST = 540000; // the first look reads the whole project: seconds for most, minutes for a huge one
const WAYS = { "--callers": "callers", "--impact": "impact" };

/** `words`: names of functions, types or files, or a question. With --callers or --impact and one name: only that. `run` starts the program. */
export async function graph(root, words, run = use) {
  const way = WAYS[words[0]], asked = (way ? words.slice(1) : words).join(" ").trim();
  if (!asked || asked.startsWith("-")) throw new Error("kit graph <names>, kit graph --callers <name> or kit graph --impact <name>");
  const go = (args, timeout) => run("codegraph", args, root, { timeout, env: { CODEGRAPH_TELEMETRY: "0" } });
  const there = fs.existsSync(path.join(root, ".codegraph", "codegraph.db"));
  // Each copy has a graph of its own, that git never sees. It has to be as new as the files, because agents change them.
  const ready = await go(there ? ["sync", root] : ["init", root, "--yes", "--local-only"], FIRST);
  if (!ready.ok) throw new Error(ready.missing ? `${ready.out} Use find, map and rg.` : `The graph could not be made: ${ready.out.trim().split("\n").at(-1)} Use find, map and rg.`);
  const r = await go([way ?? "explore", "--path", root, asked], 60000);
  if (!r.ok) throw new Error(r.out.trim().split("\n").at(-1) || "No answer");
  const out = r.out.trim();
  return out.length <= MOST ? out : `${out.slice(0, out.lastIndexOf("\n", MOST))}\n[… ${out.length - MOST} more characters. Name fewer things.]`;
}
