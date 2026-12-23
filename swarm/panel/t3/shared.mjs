// What the panel shares with the swarm: the files of swarm/mnm that its source imports, with their types. A T3 Code build needs them beside it.
import fs from "node:fs";
import path from "node:path";

const FROM = /"\.\.\/\.\.\/mnm\/((?:[\w-]+\/)?([\w-]+))\.mjs"/g;
const sources = (src) => fs.readdirSync(src).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(src, f));

export const shared = (src) => [...new Set(sources(src).flatMap((f) => [...fs.readFileSync(f, "utf8").matchAll(FROM)].map((m) => m[1])))].sort().flatMap((n) => [`${n}.mjs`, `${n}.d.mts`]);

/** Copies them from `mnm` into a folder in the panel's own, and points its source there. Not beside it: on Windows ./Pushes would find pushes.mjs. */
export function bringAlong(src, mnm) {
  fs.mkdirSync(path.join(src, "shared"));
  for (const f of shared(src)) fs.copyFileSync(path.join(mnm, f), path.join(src, "shared", path.basename(f)));
  for (const f of sources(src)) fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace(FROM, '"./shared/$2.mjs"'));
}
