// Which files a test can reach, so that a change runs only the tests it can break: what it imports and what it names, and what those import
// and name in turn. Too much is fine, too little isn't: a name found anywhere in the code counts, a named folder is all that is in it.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const CODE = /\.(mjs|js|ts|tsx|mts|py)$/;
/** Comments name files too, but reach nothing. Only whole lines, so that nothing inside a text is taken for one. */
const bare = (text) => text.replace(/^\s*(\/\/|\*|\/\*|#).*$/gm, "");

/**
 * `list` is every file of the project, by its path from `root`. Returns `reach(file)`, a Set of paths with the file itself, and `reach.near(file)`.
 * Files may move between folders: a name is looked for beside the file, from every folder above it, and by its last part alone.
 */
export function graph(root, list, read = (f) => fs.readFileSync(path.join(root, f), "utf8")) {
  const every = new Set(list), named = new Map(), dirs = new Map(), next = new Map();
  for (const f of list) {
    const base = path.posix.basename(f);
    named.set(base, [...(named.get(base) ?? []), f]);
    for (let d = path.posix.dirname(f); d !== "."; d = path.posix.dirname(d)) dirs.set(d, [...(dirs.get(d) ?? []), f]);
  }
  const from = (file) => {
    if (next.has(file)) return next.get(file);
    const out = new Set();
    next.set(file, out);
    if (!CODE.test(file)) return out;
    for (let d = path.posix.dirname(file); d !== "."; d = path.posix.dirname(d)) if (every.has(`${d}/package.json`)) { out.add(`${d}/package.json`); break; }
    const code = bare(read(file)), test = file.includes("/test/"), lines = code.split("\n");
    // A test starts programs and reads files by name. The rest imports, or looks beside itself: import.meta, or what was made from that.
    const here = ["import\\.meta\\.", ...lines.flatMap((l) => (/^(?:export )?const (\w+) = .*import\.meta\./.exec(l) ?? []).slice(1).map((v) => `\\b${v}\\b`))], beside = new RegExp(here.join("|"));
    const imports = [...code.matchAll(/(?:\bfrom|\bimport\(?)\s*(?:"[^"\n]+"|`[^`\n]+`)/g)].map((m) => m[0]);
    const text = test ? code : [...imports, ...lines.filter((l) => beside.test(l))].join("\n");
    if (/\.test\.mjs$/.test(file) && /import\.meta\.dirname, "(\.\.\/?)+"/.test(code)) for (const f of list) out.add(f); // it looks through the project
    for (const m of text.matchAll(/(["'`])((?:\$\{[^}]*\}|[^"'`\n\\$])+)\1/g)) {
      const word = m[2].replace(/\$\{[^}]*\}/g, "").replace(/\?.*$/, "").replace(/\\/g, "/");
      if (!/^[\w@./ -]+$/.test(word) || !/[\w]/.test(word)) continue;
      const base = path.posix.basename(word), hits = [];
      for (let d = path.posix.dirname(file); ; d = path.posix.dirname(d)) {
        const p = path.posix.normalize(path.posix.join(d, word)).replace(/\/$/, "");
        if (every.has(p)) hits.push(p);
        // In a program the folder it is in itself says no more than "this project". In a test one word such as "docs" is hardly ever the folder.
        else if ((test || !file.startsWith(`${p}/`)) && dirs.has(p) && (word.includes("/") || d === "." || !test)) hits.push(...dirs.get(p));
        if (d === "." || hits.length) break;
      }
      if (!hits.length && /\.\w+$/.test(base)) hits.push(...(named.get(base) ?? []));
      for (const h of hits) out.add(h);
    }
    return out;
  };
  const known = new Map();
  /** Only what it names itself. */
  reach.near = (file) => new Set([file, ...from(file)]);
  return reach;
  function reach(file) {
    if (known.has(file)) return known.get(file);
    const seen = new Set([file]);
    for (const f of seen) for (const g of from(f)) seen.add(g);
    known.set(file, seen);
    return seen;
  }
}

/** One mark for the contents of all these files, the Node and the computer that run them. */
export function markOf(files, idOf) {
  const h = crypto.createHash("sha256").update(`${process.version} ${process.platform}`);
  for (const f of [...files].sort()) h.update(`${f}\0${idOf(f)}\0`);
  return h.digest("hex").slice(0, 24);
}
