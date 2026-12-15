// Small helpers for the agents: less reading, no second version of what exists. `node kit.mjs` lists them.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as C from "./code.mjs";
import { home } from "./config.mjs";
import { git, sh } from "./shell.mjs";
import { matches, outline, seek, squeeze } from "./squeeze.mjs";
import { ready, use } from "./tools.mjs";
import { cite, docs } from "./web.mjs";

export const KIT = fileURLToPath(import.meta.url).replace(/\\/g, "/");
const HELP = `kit find <words>           functions and types that fit, with file and line
kit map [folder]           what each file defines
kit same [base]            new functions that look like existing ones
kit tests [base]           test files that reach what changed, nearest first
kit run -- <command>       runs it and shows only what failed; the full output is kept
kit log <id> [words]       that output again: the lines that fit these words best, or all of it
kit docs <package> <question>  how the installed version of a library works
kit cite <paper>           does it exist, and was it retracted (title, DOI or arXiv id)`;

const outDir = () => path.join(home(), "out");
const root = () => git(process.cwd(), "rev-parse", "--show-toplevel");
/** Keeps a full output for a day and returns its id. */
function keep(text) {
  fs.mkdirSync(outDir(), { recursive: true });
  for (const f of fs.readdirSync(outDir())) if (Date.now() - fs.statSync(path.join(outDir(), f)).mtimeMs > 86400000) fs.rmSync(path.join(outDir(), f), { force: true });
  const id = Date.now().toString(36) + process.pid.toString(36);
  fs.writeFileSync(path.join(outDir(), `${id}.log`), text);
  return id;
}

async function main([cmd, ...rest]) {
  const say = (xs, none) => console.log(xs.length ? xs.join("\n") : none);
  if (cmd === "find") return say(C.search(await C.index(await root()), rest.join(" "), 10).map((s) => C.line(s) + (s.doc ? `  // ${s.doc.slice(0, 100)}` : "")), "Nothing like that here.");
  if (cmd === "map") {
    const by = new Map(), under = (rest[0] ?? "").replace(/\\/g, "/").replace(/^\.\/?|\/$/g, "");
    for (const s of await C.index(await root())) if (!under || s.file === under || s.file.startsWith(`${under}/`)) by.set(s.file, [...(by.get(s.file) ?? []), `  ${s.line} ${s.sig.slice(0, 110)}`]);
    const lines = [...by].flatMap(([f, xs]) => [f, ...xs]);
    return say(lines.length > 250 ? [...[...by].map(([f, xs]) => `${f} (${xs.length})`).slice(0, 250), "Big project: give a folder or file to see more."] : lines, "No code found there.");
  }
  if (cmd === "same") return say((await C.doubles(await root(), rest[0] ?? "HEAD", 10)).map((t) => `${Math.round(t.score * 100)}% ${C.line(t.a)}\n     ${C.line(t.b)}`), "No doubles found.");
  if (cmd === "tests") {
    const dir = await root(), changed = [...new Set(`${await git(dir, "diff", "--name-only", rest[0] ?? "HEAD")}\n${await git(dir, "ls-files", "-o", "--exclude-standard")}`.split("\n").filter(Boolean))];
    return say(await C.reach(dir, changed), "No test imports what changed (or the language isn't supported). Run them all.");
  }
  if (cmd === "run") {
    const command = (rest[0] === "--" ? rest.slice(1) : rest).join(" ");
    if (!command) throw new Error("Say what to run: kit run -- npm test");
    const r = await sh(command, process.cwd(), { timeout: 1800000 });
    const json = r.out.length > 3500 ? outline(r.out) : null;
    const id = keep(json ? JSON.stringify(JSON.parse(r.out), null, 1) : r.out); // one endless line can't be searched
    const short = json ?? (r.ok ? squeeze(r.out, 900) : squeeze(r.out));
    console.log(`${short.trim()}\n[exit ${r.code}${short.length < r.out.length ? `; full output: kit log ${id} <words>` : ""}]`);
    process.exitCode = r.ok ? 0 : 1;
    return;
  }
  if (cmd === "log") {
    if (!/^[a-z0-9]+$/.test(rest[0] ?? "")) throw new Error("kit log <id> [words]");
    const text = fs.readFileSync(path.join(outDir(), `${rest[0]}.log`), "utf8"), lines = text.split("\n");
    if (rest.length > 1) return console.log(seek(text, rest.slice(1)));
    return say([...lines.slice(0, 200), ...(lines.length > 200 ? [`[lines 1 to 200 of ${lines.length}: add words to search the rest]`] : [])], "(empty)");
  }
  if (cmd === "docs") return console.log(await docs(process.cwd(), rest[0], rest.slice(1).join(" ")));
  if (cmd === "cite") return console.log(await cite(rest.join(" ")));
  if (ready().some((t) => t.name === cmd)) {
    const r = await use(cmd, rest, process.cwd());
    const short = matches(r.out);
    console.log((short || (cmd === "rg" && r.code === 1 ? "No match." : "(nothing)")) + (short.startsWith("[TOO LONG") ? `\n[everything: kit log ${keep(r.out)} <words>]` : ""));
    process.exitCode = r.ok ? 0 : 1;
    return;
  }
  console.log([HELP, ...ready().map((t) => `kit ${t.use}`)].join("\n"));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
