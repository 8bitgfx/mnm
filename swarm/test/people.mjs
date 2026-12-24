// Several people with the same project: each has a clone of one shared remote and an MnM home of their own.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { git, repo, tmp } from "./repos.mjs";

let n = 0;
/** { hub, a, b... }: each person is { root, home, name }. */
export function people(names, files = { "a.js": "1\n" }) {
  const first = repo(files), hub = path.join(tmp, `hub-t${++n}`), out = { hub };
  git(first, "branch", "-M", "main");
  git(tmp, "clone", "-q", "--bare", first, hub);
  for (const name of names) {
    const root = path.join(tmp, `${name}-t${n}`), home = path.join(tmp, `home-t-${name}${n}`);
    git(tmp, "clone", "-q", hub, root);
    for (const [k, v] of [["user.name", name], ["user.email", `${name}@t`], ["core.autocrlf", "false"]]) git(root, "config", k, v);
    fs.mkdirSync(home);
    fs.writeFileSync(path.join(home, "who.json"), JSON.stringify({ id: Buffer.from(name.padEnd(6, "_").slice(0, 6)).toString("hex"), name }));
    out[name] = { root, home, name };
  }
  return out;
}
/** Does something on that person's computer. One person at a time: the home is one for the whole program. */
export async function as(who, f) {
  const before = process.env.MNM_HOME;
  process.env.MNM_HOME = who.home;
  try { return await f(who.root); } finally { if (before === undefined) delete process.env.MNM_HOME; else process.env.MNM_HOME = before; }
}
/** The same in a program of its own, so that several really do it at once. `code` is the inside of an async function that knows R (refs), T (task), H (handin), root and go(), which waits for `at`. */
export const apart = (who, at, code) => new Promise((done, no) => {
  const url = (f) => JSON.stringify(new URL(`../mnm/tasks/${f}.mjs`, import.meta.url).href);
  const text = `import * as R from ${url("refs")}; import * as T from ${url("task")}; import * as H from ${url("handin")};
const root = ${JSON.stringify(who.root)}, go = () => new Promise((r) => setTimeout(r, ${at} - Date.now()));
const out = await (async () => { ${code} })().then((v) => ({ ok: true, v }), (e) => ({ ok: false, code: e.code, message: e.message }));
process.stdout.write(JSON.stringify(out));`;
  execFile(process.execPath, ["--input-type=module", "-e", text], { env: { ...process.env, MNM_HOME: who.home }, windowsHide: true }, (e, out, err) => (e ? no(new Error(err)) : done(JSON.parse(out))));
});
