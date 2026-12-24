// What a check looks at: the files somebody named or changed, as text for a model and as a copy for its scripts. Never a file that may hold a secret.
import fs from "node:fs";
import path from "node:path";
import { git } from "../basics/shell.mjs";

const TEXT = 90_000, ONE = 30_000, DATA = 3000; // characters in one prompt, of one file, and of one with only data in it. A script can read all of it
const COPY = 60_000_000, FILES = 8000; // the rest of the project comes along for scripts that import it, unless it is bigger than this
const KEEP = ["--no-ext-diff", "--submodule=short", "--ignore-submodules=dirty", "--relative"]; // whatever the user's own git settings say
const SKIP = new Set([".git", ".mnm", ".mnm-notes", "node_modules", "__pycache__", ".venv", "venv", "target", "dist", "build"]);
const SECRET = new RegExp(`(^|/)(${["[^/]*\\.env([^a-z/][^/]*|rc)?", "\\.(ssh|aws|gnupg|kube|docker|netrc|npmrc|pypirc|git-credentials)", "[^/]*(secret|credential|password|passwd)[^/]*",
  "([^/]*[_.-])?(tokens?|auth)\\.(json|txt|ya?ml)", "id_(rsa|dsa|ecdsa|ed25519)[^/]*", "[^/]*\\.(key|pem|ppk|p12|pfx|kdbx|jks|keystore)"].join("|")})(/|$)`, "i");

const slashes = (p) => p.split(path.sep).join("/");
const inside = (root, f) => { const r = path.relative(root, f); return r && !r.startsWith("..") && !path.isAbsolute(r) ? slashes(r) : null; };
/** By the name it goes by and by where it really is: a link called notes.txt may lead to a key. */
const secret = (root, f) => { let real = f; try { real = fs.realpathSync(f); } catch {} return [f, real].some((x) => SECRET.test(`/${inside(root, x) ?? slashes(x)}`)); };

function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (SKIP.has(e.name)) continue; // in a submodule .git is a file
    if (e.isDirectory()) yield* walk(path.join(dir, e.name));
    else if (e.isFile()) yield path.join(dir, e.name);
  }
}
const listed = (out) => out.split("\0").filter(Boolean);
/** The files in a folder that are really in it. In a git project not those that git ignores: they are often somebody's own settings. */
async function filesIn(dir) {
  const names = await git(dir, "ls-files", "-co", "--exclude-standard", "-z").then(listed, () => null);
  if (!names) return [...walk(dir)];
  return names.filter((n) => !n.split("/").some((x) => SKIP.has(x)) && real(dir, n)).map((n) => path.join(dir, n));
}
/** Whether this is a file, and not one that a link leads out of `root` to. */
const real = (root, name) => { const f = path.join(root, name); try { return fs.lstatSync(f).isFile() && inside(fs.realpathSync(root), fs.realpathSync(f)) !== null; } catch { return false; } };

/** { files: Map(name -> where it is), change: the diff since `diff`, leftOut: [name] }. Throws when something named isn't there. */
export async function gather(root, paths = [], diff = null) {
  root = fs.realpathSync(root);
  const files = new Map(), leftOut = new Set(), named = paths.map((p) => path.resolve(root, p));
  let change = "";
  if (diff) {
    if (diff.startsWith("-")) throw new Error(`--diff takes a commit or a branch, not ${diff}`);
    await git(root, "rev-parse", "--git-dir").catch(() => { throw new Error(`--diff needs a project in git, and ${root} isn't. Name the files to look at instead`); });
    const changed = listed(await git(root, "diff", ...KEEP, "--name-only", "-z", diff, "--")), added = listed(await git(root, "ls-files", "-o", "--exclude-standard", "-z"));
    const all = [...changed, ...added.filter((n) => real(root, n))];
    const gone = (n) => { try { fs.lstatSync(path.join(root, n)); return false; } catch { return true; } };
    // On Windows git reads through a folder that is a link, so what it says is in the project may be somebody else's.
    const shown = all.filter((n) => !secret(root, path.join(root, n)) && (real(root, n) || gone(n)));
    const hidden = all.filter((n) => secret(root, path.join(root, n))), led = all.filter((n) => !shown.includes(n) && !hidden.includes(n));
    for (const n of hidden) leftOut.add(n);
    const old = shown.filter((n) => changed.includes(n)), fresh = shown.filter((n) => !changed.includes(n));
    change = [old.length && await git(root, "diff", ...KEEP, diff, "--", ...old.map((n) => `:(literal)${n}`)), fresh.length && `New files, not in git yet: ${fresh.join(", ")}`, led.length && `Changed too, but not shown (a submodule, or a link that leads elsewhere): ${led.join(", ")}`].filter(Boolean).join("\n");
    if (!change && !paths.length) throw new Error(`Nothing to look at: no change since ${diff}${all.length ? ", apart from files that may hold a secret" : ""}`);
    named.push(...shown.filter((n) => real(root, n)).map((n) => path.join(root, n)));
  }
  const add = (f) => {
    if (secret(root, f)) return leftOut.add(inside(root, f) ?? f);
    const real = fs.realpathSync(f);
    if ([...files.values()].includes(real)) return;
    const at = inside(root, real), base = `${path.basename(path.dirname(real))}/${path.basename(real)}`;
    let name = at ?? `_outside/${base}`;
    for (let n = 2; files.has(name); n++) name = `_outside/${n}/${base}`; // two from elsewhere with the same name
    files.set(name, real);
  };
  for (const p of named) {
    if (!fs.existsSync(p)) throw new Error(`There is no ${p}`);
    if (fs.statSync(p).isDirectory()) for (const f of await filesIn(p)) add(f);
    else add(p);
  }
  return { root, files, change, leftOut: [...leftOut] };
}

/** Puts a copy in `dir`: what was named, and the project's other files when they aren't too many. */
export async function copy({ root, files }, dir) {
  const put = (from, name) => { const to = path.join(dir, name); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };
  for (const [name, f] of files) put(f, name);
  const known = listed(await git(root, "ls-files", "-co", "--exclude-standard", "-z").catch(() => "")).filter((n) => !files.has(n) && real(root, n) && !secret(root, path.join(root, n)));
  let size = 0;
  for (const n of known) size += fs.statSync(path.join(root, n)).size;
  if (known.length <= FILES && size <= COPY) for (const n of known) put(path.join(root, n), n);
}

const WORD = /[A-Za-z_]\w{3,}/g;
const NAMES = /^\s*(?:export\s+)?(?:async\s+)?(?:def|class|function\*?|const|func|fn)\s+(\w{4,})/gm;

/** Of a long file the first lines, and those around the rarest words of `wanted` (word -> weight). Its start and end alone would often leave out the one function that decides. */
function parts(text, most, wanted) {
  const lines = text.split("\n"), where = new Map(), score = new Map();
  lines.forEach((l, i) => { for (const w of new Set((l.match(WORD) ?? []).map((x) => x.toLowerCase()))) if (wanted.has(w)) where.set(w, [...(where.get(w) ?? []), i]); });
  for (const [w, at] of where) for (const i of at) score.set(i, (score.get(i) ?? 0) + wanted.get(w) / at.length);
  const keep = new Set(), best = [...score].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([i]) => i);
  let left = most;
  for (const i of [0, ...best]) {
    for (let j = Math.max(0, i - 12); j < Math.min(lines.length, i + 25) && left > 0; j++) {
      if (keep.has(j)) continue;
      left -= Math.min(lines[j].length, 400) + 8;
      if (left > 0) keep.add(j);
    }
    if (left <= 0) break;
  }
  const out = [];
  let last = -1;
  const gap = (to) => { if (to > last + 1) out.push(`[… lines ${last + 2} to ${to} not shown …]`); };
  for (const j of [...keep].sort((a, b) => a - b)) { gap(j); out.push(`${j + 1}: ${lines[j].slice(0, 400)}`); last = j; }
  gap(lines.length);
  return `[A long file: only the parts that fit the question best. A script can read all of it.]\n${out.join("\n")}`;
}

/** The files as a model sees them. What is cut is said. `about` is the question: it decides which parts of a long file count. */
export function shown({ files, change }, about = "") {
  const read = [...files].map(([name, f]) => ({ name, raw: fs.readFileSync(f) }));
  const wanted = new Map(read.filter((r) => r.raw.length < ONE).flatMap((r) => [...r.raw.toString("utf8").matchAll(NAMES)].map((m) => [m[1].toLowerCase(), 1])));
  for (const w of about.match(WORD) ?? []) wanted.set(w.toLowerCase(), 3);
  const out = [];
  let left = TEXT;
  if (change) {
    const cut = change.slice(0, TEXT / 2);
    out.push(`## The change (git diff)\n\`\`\`diff\n${cut}\n\`\`\`${change.length > cut.length ? `\n[${change.length - cut.length} more characters]` : ""}`);
    left -= cut.length;
  }
  for (const { name, raw } of read) {
    if (raw.subarray(0, 4000).includes(0)) { out.push(`## ${name}\n[binary, ${raw.length} bytes]`); continue; }
    const whole = raw.toString("utf8"), data = /\.(csv|tsv|jsonl|log)$/i.test(name), most = Math.min(data ? DATA : ONE, Math.max(left, 0));
    let text = whole;
    if (whole.length > most) {
      if (most <= 400) text = `[${whole.length} characters, not shown; a script can read it]`;
      else if (!data) text = parts(whole, most, wanted);
      else { const half = Math.floor(most / 2); text = `${whole.slice(0, half)}\n[… ${whole.length - 2 * half} of ${whole.length} characters not shown; ${whole.split("\n").length} lines in all; a script can read the whole file …]\n${whole.slice(-half)}`; }
    }
    left -= text.length;
    out.push(`## ${name}\n\`\`\`\n${text}\n\`\`\``);
  }
  return out.join("\n\n") || "none";
}
