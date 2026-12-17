// Runs one part of the tests, so that several computers can share them: node test/shard.mjs 2/5. The parts take about equally long,
// and every test file is in exactly one of them. CI uses it; on your own computer `npm test` runs everything at once.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** Seconds of the slow files in one measured run. Only for the balance: a file that isn't here counts as a quick one. */
const TOOK = {
  "swarm-build": 240, "swarm-plan": 231, swarm: 216, "swarm-review": 190, "swarm-keep": 167, improve: 148, "swarm-again": 140, "swarm-score": 123, click: 122, privacy: 120, persist: 102, "swarm-decide": 95,
  local: 86, "swarm-library": 82, "swarm-share": 80, cards: 68, share: 64, topics: 63, explain: 54, gates: 52, rules: 44, repo: 30, live: 27, library: 20, setup: 15, launch: 14, update: 12, server: 11,
};

/** The files in `n` groups: the slowest first, each to the group with the least to do. */
export function split(files, n) {
  const groups = Array.from({ length: n }, () => ({ left: 0, files: [] })), time = (f) => TOOK[f.replace(".test.mjs", "")] ?? 3;
  for (const f of [...files].sort((a, b) => time(b) - time(a) || (a < b ? -1 : 1))) {
    const g = groups.reduce((a, b) => (b.left < a.left ? b : a));
    g.files.push(f);
    g.left += time(f);
  }
  return groups.map((g) => g.files);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [i, n] = (process.argv[2] ?? "").split("/").map(Number);
  if (!(i >= 1 && i <= n)) throw new Error("node test/shard.mjs <part>/<parts>, such as 2/5");
  const here = import.meta.dirname, mine = split(fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs")), n)[i - 1];
  console.log(`Part ${i} of ${n}: ${mine.join(", ")}`);
  if (mine.length) process.exitCode = spawnSync(process.execPath, ["--test", "--test-reporter=spec", ...mine.map((f) => path.join(here, f))], { stdio: "inherit" }).status ?? 1;
}
