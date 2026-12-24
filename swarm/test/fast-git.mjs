// The git commands a stand-in run uses all the time, done in this process. On Windows starting git takes 50 ms and the whole computer
// starts about 100 a second, so the 100 that one small run needs were most of what the tests waited for. It reads and writes the
// same files as git, so both can be used on one project in turn. What it isn't sure about (rules for ignored files, line ends that change,
// renames, conflicts, packed objects...) it leaves to the real git. fast-git.test.mjs compares the two; MNM_TEST_GIT=real switches it off, as GitHub's Linux does.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

/** Thrown before anything is changed: the real git has to do this one. */
const REAL = new Error("left to the real git");
let why = "";
const real = () => { why = process.env.MNM_TEST_GIT === "why" ? `  ${new Error().stack.split("\n").slice(2, 5).map((l) => /(\w+) \(?.*?:(\d+):/.exec(l)?.slice(1).join(":")).join(" < ")}` : ""; throw REAL; };
const sure = (x) => x || real();
/** Git's own "no", such as a branch that isn't there. */
class No extends Error { constructor(code = 1, text = "") { super(text); this.code = code; } }

const text = (f) => { try { return fs.readFileSync(f, "utf8"); } catch { return null; } };
const slash = (p) => p.replace(/\\/g, "/");
const byBytes = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
const SHA = /^[0-9a-f]{40}$/;
const plain = (paths) => { for (const p of paths) if (/[^\x20-\x7e]|["\\]/.test(p)) real(); return paths; }; // git quotes the others

/** The project `cwd` is in: its top folder, that copy's own git folder and the one all copies share. */
const places = new Map();
function at(cwd) {
  const had = places.get(cwd);
  if (had && fs.existsSync(path.join(had.top, ".git")) && fs.existsSync(path.join(had.dir, "HEAD"))) return { ...had, config: settings(had.common) };
  let top = path.resolve(cwd);
  sure(fs.existsSync(top));
  while (!fs.existsSync(path.join(top, ".git"))) { const up = path.dirname(top); if (up === top) real(); top = up; }
  let dir = path.join(top, ".git");
  if (!fs.statSync(dir).isDirectory()) dir = path.resolve(top, sure(/^gitdir: (.+)/.exec(text(dir)))[1]);
  const shared = text(path.join(dir, "commondir")), common = shared ? path.resolve(dir, shared.trim()) : dir;
  sure(fs.existsSync(path.join(common, "objects")));
  const place = { cwd: path.resolve(cwd), top, dir, common };
  if (top === place.cwd) places.set(cwd, place); // a folder inside may become a project of its own
  return { ...place, config: settings(common) };
}
function settings(common) {
  const config = text(path.join(common, "config")) ?? "";
  if (/worktreeconfig|excludesfile|hookspath|attributesfile|\[include|objectformat|refstorage|bare\s*=\s*true/i.test(config)) real();
  return config;
}

// Objects never change, so what was read once is kept.
const objects = new Map();
function object(r, id) {
  const had = objects.get(id);
  if (had) return had;
  let raw;
  try { raw = zlib.inflateSync(fs.readFileSync(path.join(r.common, "objects", id.slice(0, 2), id.slice(2)))); } catch { real(); }
  const end = raw.indexOf(0), o = { type: raw.toString("latin1", 0, raw.indexOf(32)), body: raw.subarray(end + 1) };
  objects.set(id, o);
  return o;
}
const idOf = (type, body) => crypto.createHash("sha1").update(`${type} ${body.length}\0`).update(body).digest("hex");
function store(r, type, body) {
  const id = idOf(type, body), file = path.join(r.common, "objects", id.slice(0, 2), id.slice(2));
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, zlib.deflateSync(Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]), { level: 1 })); // nothing names it yet
  }
  return id;
}
function commit(r, id) {
  const o = object(r, id);
  if (o.type !== "commit") real();
  const all = o.body.toString("utf8"), cut = all.indexOf("\n\n"), head = all.slice(0, cut);
  return { message: all.slice(cut + 2), tree: /^tree (\w+)/.exec(head)[1], parents: [...head.matchAll(/^parent (\w+)/gm)].map((m) => m[1]) };
}
function entries(r, id) {
  const b = object(r, id).body, out = [];
  for (let i = 0; i < b.length;) {
    const sp = b.indexOf(32, i), z = b.indexOf(0, sp);
    out.push({ mode: b.toString("latin1", i, sp).padStart(6, "0"), name: b.toString("utf8", sp + 1, z), id: b.toString("hex", z + 1, z + 21) });
    i = z + 21;
  }
  return out;
}
/** Every file of a tree: path -> { mode, id }, in git's order. */
function files(r, tree, at = "", out = new Map()) {
  for (const e of entries(r, tree)) if (e.mode === "040000") files(r, e.id, `${at}${e.name}/`, out); else out.set(at + e.name, { mode: e.mode, id: e.id });
  return out;
}

function refIn(r, name) {
  const one = text(path.join(r.common, name))?.trim();
  if (one) return SHA.test(one) ? one : real();
  return new RegExp(`^([0-9a-f]{40}) ${name.replace(/[^\w/]/g, "\\$&")}$`, "m").exec(text(path.join(r.common, "packed-refs")) ?? "")?.[1] ?? null;
}
const headRef = (dir) => /^ref: (\S+)/.exec(text(path.join(dir, "HEAD")) ?? "")?.[1] ?? null;
const headOf = (r, dir = r.dir) => { const ref = headRef(dir), id = ref ? refIn(r, ref) : text(path.join(dir, "HEAD"))?.trim(); return id && SHA.test(id) ? id : null; };
/** The id a name stands for, or null. */
function lookup(r, name) {
  const of = /^(.+?)(\^|\^\{commit\})$/.exec(name);
  if (of) { const id = lookup(r, of[1]), up = id && commit(r, id).parents[0]; return of[2] === "^" ? up ?? null : id; }
  if (SHA.test(name)) return fs.existsSync(path.join(r.common, "objects", name.slice(0, 2), name.slice(2))) ? name : real();
  if (name === "HEAD") return headOf(r);
  if (name === "MERGE_HEAD") { const id = text(path.join(r.dir, name))?.trim(); return !id ? null : SHA.test(id) ? id : real(); }
  if (/^refs\/heads\/[\w./-]+$/.test(name)) return refIn(r, name);
  if (!/^[\w./-]+$/.test(name) || /^[0-9a-f]{4,40}$|\.\.|^-/.test(name) || fs.existsSync(path.join(r.common, "refs/tags", name)) || fs.existsSync(path.join(r.common, name))) real();
  return refIn(r, `refs/heads/${name}`);
}
const need = (r, name) => sure(lookup(r, name));

/** What is staged: path -> { mode, id, stat }. */
function index(r) {
  if (fs.existsSync(path.join(r.dir, "index.lock"))) real();
  let b;
  try { b = fs.readFileSync(path.join(r.dir, "index")); } catch { return new Map(); }
  if (b.toString("latin1", 0, 4) !== "DIRC" || b.readUInt32BE(4) !== 2) real();
  const out = new Map();
  let i = 12;
  for (let n = b.readUInt32BE(8); n--;) {
    if (b.readUInt16BE(i + 60) & 0xf000) real(); // a conflict, or a file git was told to leave alone
    const z = b.indexOf(0, i + 62);
    out.set(b.toString("utf8", i + 62, z), { mode: b.readUInt32BE(i + 24).toString(8).padStart(6, "0"), id: b.toString("hex", i + 40, i + 60), stat: b.subarray(i, i + 40) });
    i += Math.ceil((z - i + 1) / 8) * 8;
  }
  for (; i < b.length - 20; i += 8 + b.readUInt32BE(i + 4)) if (!/^[A-Z]/.test(b.toString("latin1", i, i + 1))) real();
  return out;
}
/** Without times and sizes for what is new, so git looks at those files itself the next time. */
function writeIndex(r, all) {
  const head = Buffer.alloc(12);
  head.write("DIRC"); head.writeUInt32BE(2, 4); head.writeUInt32BE(all.size, 8);
  const parts = [head];
  for (const p of [...all.keys()].sort(byBytes)) {
    const e = all.get(p), name = Buffer.from(p), b = Buffer.alloc(Math.ceil((62 + name.length + 1) / 8) * 8);
    e.stat?.copy(b); b.writeUInt32BE(parseInt(e.mode, 8), 24); b.write(e.id, 40, "hex"); b.writeUInt16BE(Math.min(name.length, 0xfff), 60); name.copy(b, 62);
    parts.push(b);
  }
  const body = Buffer.concat(parts);
  fs.writeFileSync(path.join(r.dir, "index"), Buffer.concat([body, crypto.createHash("sha1").update(body).digest()]));
}
/** Writes the tree of what is staged. */
function writeTree(r, all) {
  const top = new Map();
  for (const [p, e] of all) { let d = top; const parts = p.split("/"), name = parts.pop(); for (const x of parts) { if (!d.has(x)) d.set(x, new Map()); d = d.get(x); } d.set(name, e); }
  const put = (d) => store(r, "tree", Buffer.concat([...d].map(([name, e]) => (e instanceof Map ? { name, key: `${name}/`, mode: "40000", id: put(e) } : { name, key: name, mode: e.mode, id: e.id }))
    .sort((a, b) => byBytes(a.key, b.key)).flatMap((e) => [Buffer.from(`${e.mode} ${e.name}\0`), Buffer.from(e.id, "hex")])));
  return put(top);
}

const same = (a, b) => a?.id === b?.id && a?.mode === b?.mode;
/** Which files differ: [letter, path]. A file that went and one that came may be a rename. */
function changes(a, b) {
  const out = [];
  for (const [p, e] of b) if (!a.has(p)) out.push(["A", p]); else if (!same(a.get(p), e)) out.push([a.get(p).mode.slice(0, 3) === e.mode.slice(0, 3) ? "M" : real(), p]);
  for (const p of a.keys()) if (!b.has(p)) out.push(["D", p]);
  return out.sort((x, y) => byBytes(x[1], y[1]));
}
const noRename = (list) => (list.some(([k]) => k === "A") && list.some(([k]) => k === "D") ? real() : list);

/** All that lies in the folder, without what is git's. */
function onDisk(r) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(r.top, d), { withFileTypes: true })) {
      const p = d + e.name;
      if (e.name === ".git") { if (d) real(); continue; }
      if (e.isDirectory()) walk(`${p}/`); else if (e.isFile()) out.push(p); else real();
      if (out.length > 500 || e.name === ".gitattributes") real();
    }
  };
  walk("");
  return out;
}
const modeOf = (r, p, had) => (process.platform === "win32" ? had?.mode ?? "100644" : fs.statSync(path.join(r.top, p)).mode & 0o100 ? "100755" : "100644");
/** The files that aren't what is staged: [letter, path]. */
function unstaged(r, all) {
  const out = [];
  for (const [p, e] of all) {
    if (!e.mode.startsWith("100")) real();
    let b;
    try { b = fs.readFileSync(path.join(r.top, p)); } catch (x) { if (!["ENOENT", "ENOTDIR"].includes(x.code)) real(); out.push(["D", p]); continue; }
    if (idOf("blob", b) !== e.id) { sameEnds(r); out.push(["M", p]); } else if (modeOf(r, p, e) !== e.mode) real();
  }
  return out;
}
/** Git may change line ends on the way, unless the project says it may not. */
const sameEnds = (r) => sure(setting(r, "core", "autocrlf") === "false");
const globalConfig = () => text(process.env.GIT_CONFIG_GLOBAL ?? path.join(os.homedir(), ".gitconfig")) ?? "";
/** A setting as this command, the project or the user has it; what the computer has (system) only git knows. */
function setting(r, section, key) {
  if (r.set[`${section}.${key}`] !== undefined) return r.set[`${section}.${key}`];
  for (const config of [r.config, globalConfig()]) {
    if (/\[include/i.test(config)) real();
    const all = [...config.matchAll(new RegExp(`^\\[${section}\\][^[]*`, "gmi"))].flatMap((m) => [...m[0].matchAll(new RegExp(`^\\s*${key}\\s*=\\s*([\\w@.-]+(?: [\\w@.-]+)*)\\s*$`, "gmi"))]);
    if (all.length) return all.at(-1)[1];
  }
}
/** The user may have rules of his own for what git ignores. */
const own = () => [path.join(process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config"), "git/ignore")].some((f) => fs.existsSync(f));
/** Files git doesn't know yet. With rules for what to ignore, only git can say which. */
function untracked(r, all) {
  const now = onDisk(r), more = now.filter((p) => !all.has(p));
  if (more.length) noRules(r, now);
  return more.sort(byBytes);
}
const noRules = (r, now = onDisk(r)) => { if (own() || /excludesfile/i.test(globalConfig()) || now.some((p) => /(^|\/)\.gitignore$/.test(p)) || /^[^#\s]/m.test(text(path.join(r.common, "info/exclude")) ?? "")) real(); };

function put(r, p, id) {
  const f = path.join(r.top, p), b = object(r, id).body;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, b);
}
/** Removes a file, and the folders that are empty without it. */
function gone(top, p) {
  fs.rmSync(path.join(top, p), { force: true });
  for (let d = path.dirname(p); d !== "."; d = path.dirname(d)) try { fs.rmdirSync(path.join(top, d)); } catch { return; }
}
/** A commit by whoever git would say, now. */
function make(r, tree, parents, message) {
  const [name, email] = ["name", "email"].map((k) => sure(setting(r, "user", k)));
  const who = `${name} <${email}>`, min = -new Date().getTimezoneOffset(), z = Math.abs(min);
  if (["AUTHOR", "COMMITTER"].some((k) => ["NAME", "EMAIL", "DATE"].some((x) => process.env[`GIT_${k}_${x}`]))) real();
  const when = `${Math.floor(Date.now() / 1000)} ${min < 0 ? "-" : "+"}${String(Math.floor(z / 60)).padStart(2, "0")}${String(z % 60).padStart(2, "0")}`;
  return write(r, tree, parents, `${who} ${when}`, message);
}
const write = (r, tree, parents, who, message) => store(r, "commit", Buffer.from(`tree ${tree}\n${parents.map((p) => `parent ${p}\n`).join("")}author ${who}\ncommitter ${who}\n\n${message}`));
/** Commits what is staged on whatever is checked out. */
function save(r, all, message, more = [], empty = false) {
  const hooks = path.join(r.common, "hooks");
  if (fs.existsSync(hooks) && fs.readdirSync(hooks).some((f) => !f.endsWith(".sample"))) real();
  const old = headOf(r), tree = writeTree(r, all);
  if (old && !more.length && !empty && commit(r, old).tree === tree) real();
  move(r, make(r, tree, [old, ...more].filter(Boolean), `${message.trim()}\n`));
}
const move = (r, id) => { const ref = headRef(r.dir); setRef(ref ? path.join(r.common, ref) : path.join(r.dir, "HEAD"), id); };
function setRef(file, id) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, `${id}\n`); }

/** The commits of `b` that aren't in the history of `a`. */
function since(r, a, b) {
  const all = (from, skip = new Set()) => { const todo = [from], seen = new Set(); for (let id; (id = todo.pop());) if (!skip.has(id) && !seen.has(id)) { seen.add(id); todo.push(...commit(r, id).parents); } return seen; };
  return [...all(b, a ? all(a) : undefined)];
}
const span = (r, x) => { const m = /^([\w./^-]+?)\.\.([\w./^-]+)$/.exec(x); return m ? since(r, need(r, m[1]), need(r, m[2])) : since(r, null, need(r, x)); };
/** The order of several goes by their times, which is git's to say. */
const one = (list) => (list.length > 1 ? real() : list);
/** Is `a` in the history of `b`? */
function before(r, a, b) {
  const todo = [b], seen = new Set();
  for (let id; (id = todo.pop());) { if (id === a) return true; if (!seen.has(id)) { seen.add(id); todo.push(...commit(r, id).parents); } }
  return false;
}
/** The other copies of the project: { name, dir, top }. */
function copies(r) {
  const all = path.join(r.common, "worktrees");
  if (!fs.existsSync(all)) return [];
  return fs.readdirSync(all).map((name) => {
    const dir = path.join(all, name), top = text(path.join(dir, "gitdir"))?.trim().replace(/\/\.git$/, "");
    if (!top || !path.isAbsolute(top) || !fs.existsSync(path.join(top, ".git")) || fs.existsSync(path.join(dir, "locked"))) real();
    return { name, dir, top };
  });
}
const mainTop = (r) => (path.basename(r.common) === ".git" ? slash(fs.realpathSync.native(path.dirname(r.common))) : real());
const checkedOut = (r, ref) => headRef(r.common) === ref || copies(r).some((c) => headRef(c.dir) === ref);
const branchName = (b) => (/^[\w][\w./-]*$/.test(b) && !/\.\.|\/\/|\/$|\.lock/.test(b) ? b : real());

/** "." and ":(exclude)folder" are all it knows. */
function within(paths) {
  const out = paths.filter((p) => p !== ".").map((p) => /^:\(exclude\)([\w./-]+)$/.exec(p)?.[1] ?? real());
  return (p) => !out.some((o) => p === o || p.startsWith(`${o}/`));
}
const under = (p, d) => p === d || p.startsWith(`${d}/`);
const simple = (p) => (/^[\w.][\w./-]*$/.test(p) && !/\.\.|\/$/.test(p) && p !== "." ? p : real());
const lines = (list) => plain([...list]).map((l) => `${l}\n`).join("");

const COMMANDS = {
  "rev-parse"(r, a) {
    if (a.length === 1 && a[0] === "--git-common-dir" && r.cwd === r.top) return `${r.dir === r.common ? ".git" : slash(r.common)}\n`;
    if (a.length === 2 && a[0] === "--git-path" && /^mnm-\w+$/.test(a[1]) && r.cwd === r.top) return `${r.dir === r.common ? ".git" : slash(r.dir)}/${a[1]}\n`;
    if (a.length === 1 && a[0] === "--show-toplevel") return `${slash(fs.realpathSync.native(r.top))}\n`;
    const quiet = a.includes("-q") && a.includes("--verify"), [name, more] = a.filter((x) => x !== "-q" && x !== "--verify");
    if (more || !name || name.startsWith("-") || (!quiet && a.length > 1)) real();
    const tree = name.endsWith("^{tree}"), id = lookup(r, tree ? name.slice(0, -7) : name);
    if (!id) { if (quiet) throw new No(1); real(); }
    return `${tree ? commit(r, id).tree : id}\n`;
  },
  status(r, a) {
    const known = !a.includes("--untracked-files=no");
    if (!a.includes("--porcelain") || a.some((x) => !["--porcelain", "-z", "-uall", "--untracked-files=no"].includes(x)) || headOf(r) === null) real();
    const all = index(r), staged = new Map(noRename(changes(files(r, commit(r, headOf(r)).tree), all)).map(([k, p]) => [p, k])), left = new Map(unstaged(r, all).map(([k, p]) => [p, k]));
    const isNew = known ? untracked(r, all) : [], held = new Set([...all.keys()].flatMap((p) => p.split("/").slice(0, -1).map((_, i, d) => d.slice(0, i + 1).join("/"))));
    // Git names a folder that is new, not all that is in it.
    const short = (p) => { const d = p.split("/"); for (let i = 1; i < d.length; i++) { const at = d.slice(0, i).join("/"); if (!held.has(at)) return `${at}/`; } return p; };
    const news = plain([...new Set(a.includes("-uall") ? isNew : isNew.map(short))].sort(byBytes));
    if ([...staged].some(([, k]) => k === "D") && left.size) real();
    const all2 = plain([...new Set([...staged.keys(), ...left.keys()])].sort(byBytes));
    if ([...all2, ...news].some((p) => p.includes(" "))) real();
    return [...all2.map((p) => `${staged.get(p) ?? " "}${left.get(p) ?? " "} ${p}`), ...news.map((p) => `?? ${p}`)].map((l) => l + (a.includes("-z") ? "\0" : "\n")).join("");
  },
  "ls-files"(r, a) {
    if (a.join(" ") !== "-co --exclude-standard" || r.cwd !== r.top) real();
    const all = index(r);
    return lines([...untracked(r, all), ...all.keys()]);
  },
  "ls-tree"(r, a) {
    if (r.cwd !== r.top) real();
    if (a.length === 2 && a[0] === "-r") return lines([]) + [...files(r, commit(r, need(r, a[1])).tree)].map(([p, e]) => `${e.mode} ${e.mode === "160000" ? "commit" : "blob"} ${e.id}\t${plain([p])[0]}\n`).join("");
    if (a.slice(0, 2).join(" ") === "-r --name-only" && a[3] === "--") return lines([...files(r, commit(r, need(r, a[2])).tree).keys()].filter((p) => a.slice(4).some((d) => under(p, simple(d)))));
    if (a.length !== 3 || a[0] !== "--name-only" || !a[2].endsWith("/")) real();
    let tree = commit(r, need(r, a[1])).tree;
    for (const part of a[2].slice(0, -1).split("/")) { tree = entries(r, tree).find((e) => e.name === part && e.mode === "040000")?.id; if (!tree) return ""; }
    return lines(entries(r, tree).map((e) => a[2] + e.name));
  },
  show(r, a) {
    const m = a.length === 1 && /^([^:]+):([\w./-]+)$/.exec(a[0]), e = m && files(r, commit(r, need(r, m[1])).tree).get(m[2]);
    if (m && /(^|\/)\.{0,2}(\/|$)/.test(m[2])) real();
    if (m && !e) throw new No(128, `fatal: path '${m[2]}' does not exist in '${m[1]}'`);
    return sure(e && e.mode.startsWith("100") && object(r, e.id)).body;
  },
  "merge-base"(r, a) {
    if (a.length !== 2) real();
    const [x, y] = a.map((n) => need(r, n));
    return `${before(r, y, x) ? y : before(r, x, y) ? x : real()}\n`;
  },
  diff(r, a) {
    const cut = a.indexOf("--"), opts = cut < 0 ? a : a.slice(0, cut), names = opts.filter((x) => !x.startsWith("-")), ranges = names.length === 2 && !names.some((x) => x.includes("..")) ? [names.join("..")] : names, how = opts.filter((x) => x.startsWith("-"));
    const m = ranges.length === 1 && /^([\w/^-]+?)(?:\.\.([\w/^-]+))?$/.exec(ranges[0]);
    if (!m) real();
    const x = files(r, commit(r, need(r, m[1])).tree), y = m[2] ? files(r, commit(r, need(r, m[2])).tree) : index(r);
    if (!m[2] && unstaged(r, y).length) real();
    const mine = within(cut < 0 ? [] : a.slice(cut + 1)), kept = (t) => new Map([...t].filter(([p]) => mine(p)));
    const list = noRename(changes(kept(x), kept(y))).filter(([k]) => k !== "D" || !how.includes("--diff-filter=d"));
    if (!list.length) return "";
    plain(list.map(([, p]) => p));
    if (how.some((o) => !["--name-only", "--name-status", "--diff-filter=d", "--shortstat", "-U0"].includes(o))) real();
    if (!how.some((o) => /^--name/.test(o))) {
      // What a new file looks like is no puzzle. How an old one changed is git's to say.
      if (how.length > 1 || list.some(([k, p]) => k !== "A" || p.includes(" ") || y.get(p).mode !== "100644")) real();
      const news = list.map(([, p]) => { const b = object(r, y.get(p).id).body; return b.includes(0) ? real() : { p, id: y.get(p).id, end: b.at(-1) === 10, lines: b.length ? b.toString("utf8").replace(/\n$/, "").split("\n") : [] }; });
      const n = news.reduce((k, f) => k + f.lines.length, 0);
      if (how[0] === "--shortstat") return n ? ` ${news.length} file${news.length > 1 ? "s" : ""} changed, ${n} insertion${n > 1 ? "s" : ""}(+)\n` : real();
      return news.map((f) => `diff --git a/${f.p} b/${f.p}\nnew file mode 100644\nindex 0000000..${f.id.slice(0, 7)}\n${f.lines.length ? `--- /dev/null\n+++ b/${f.p}\n@@ -0,0 +1${f.lines.length > 1 ? `,${f.lines.length}` : ""} @@\n${f.lines.map((l) => `+${l}\n`).join("")}${f.end ? "" : "\\ No newline at end of file\n"}` : ""}`).join("");
    }
    return list.map(([k, p]) => `${how.includes("--name-status") ? `${k}\t` : ""}${p}\n`).join("");
  },
  "check-ignore"(r, a) { if (a.length !== 2 || a[0] !== "-q") real(); noRules(r); throw new No(1); },
  add(r, a) {
    const what = a.filter((x) => x !== "--"), everything = ["-A", "-A .", "."].includes(what.join(" ")) && r.cwd === r.top, all = index(r);
    if (!everything && (what.length !== 1 || r.cwd !== r.top)) real();
    const mine = everything ? () => true : (p) => under(p, simple(what[0]));
    sameEnds(r);
    const more = untracked(r, all).filter(mine), left = unstaged(r, all).filter(([, p]) => mine(p));
    if (!everything && !more.length && ![...all.keys()].some(mine)) real();
    for (const [k, p] of [...left, ...more.map((p) => ["A", p])]) {
      if (k === "D") all.delete(p); else { const mode = modeOf(r, p, all.get(p)); all.set(p, { mode, id: store(r, "blob", fs.readFileSync(path.join(r.top, p))) }); }
    }
    writeIndex(r, all);
    return "";
  },
  reset(r, a) { // --soft, and only the folders of tools, which are hardly ever there
    if (a.length === 3 && a.slice(0, 2).join(" ") === "-q --soft" && !fs.existsSync(path.join(r.dir, "MERGE_HEAD"))) { const id = need(r, a[2]); commit(r, id); move(r, id); return ""; }
    const cut = a.indexOf("--"), name = (p) => /^:\(glob\)\*\*\/(\.[\w]+)\/\*\*$/.exec(p)?.[1];
    if (cut !== 1 || a[0] !== "-q" || r.cwd !== r.top) real();
    const all = index(r), was = files(r, commit(r, need(r, "HEAD")).tree);
    for (const w of a.slice(2)) for (const p of [...all.keys(), ...was.keys()]) if (name(w) ? p.split("/").slice(0, -1).includes(name(w)) : p === simple(w)) real();
    return "";
  },
  rm(r, a) {
    const cached = a[1] === "--cached", what = a.filter((x) => x !== "--" && x !== "--cached"), names = what.slice(2).map(simple);
    if (!names.length || !/^-r?qf$/.test(what[0]) || what[1] !== "--ignore-unmatch" || r.cwd !== r.top) real();
    const all = index(r), hit = [...all.keys()].filter((p) => names.some((n) => under(p, n)));
    if (hit.some((p) => !names.includes(p)) && what[0] !== "-rqf") real();
    for (const p of hit) { if (!cached) gone(r.top, p); all.delete(p); }
    if (hit.length) writeIndex(r, all);
    return "";
  },
  log(r, a) {
    if (a.join(" ") === "-1 --format=%B") return `${commit(r, need(r, "HEAD")).message}\n`;
    const want = /^--grep=([\w: ]+)$/.exec(a[2]);
    if (a.length !== 4 || a.slice(0, 2).join(" ") !== "--format=%H --fixed-strings" || !want) real();
    return lines(one(span(r, a[3]).filter((id) => commit(r, id).message.split("\n").some((l) => l.includes(want[1])))));
  },
  "rev-list"(r, a) {
    if (a.slice(0, 2).join(" ") !== "--merges --parents" || (a.length !== 3 && !(a.length === 5 && a[2] === "-n"))) real();
    return lines(one(span(r, a.at(-1)).filter((id) => commit(r, id).parents.length > 1)).map((id) => [id, ...commit(r, id).parents].join(" ")));
  },
  "commit-tree"(r, a) {
    const m = a.indexOf("-m"), ps = a.slice(1, m);
    if (m !== a.length - 2 || ps.length % 2 || ps.some((x, i) => i % 2 === 0 && x !== "-p")) real();
    const tree = a[0].endsWith("^{tree}") ? commit(r, need(r, a[0].slice(0, -7))).tree : object(r, a[0]).type === "tree" ? a[0] : real();
    return `${make(r, tree, ps.filter((_, i) => i % 2).map((p) => need(r, p)), a.at(-1).replace(/\n?$/, "\n"))}\n`;
  },
  "for-each-ref"(r, a) {
    const m = a.length === 2 && a[0] === "--format=%(refname:short)" && /^refs\/heads\/([\w./-]+)\/([\w-]*)\*$/.exec(a[1]), dir = m && path.join(r.common, "refs/heads", m[1]);
    if (!m || fs.existsSync(path.join(r.common, "packed-refs"))) real();
    return lines((fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []).filter((e) => e.isFile() && e.name.startsWith(m[2])).map((e) => `${m[1]}/${e.name}`).sort(byBytes));
  },
  /** One commit on a new branch with files given in full. */
  "fast-import"(r, a, input) {
    if (a.join(" ") !== "--quiet --force" || input === undefined) real();
    const b = Buffer.from(input);
    let i = 0;
    const line = () => { const n = b.indexOf(10, i), l = b.toString("utf8", i, n < 0 ? b.length : n); i = n < 0 ? b.length : n + 1; return l; };
    const data = () => { const n = Number(sure(/^data (\d+)$/.exec(line()))[1]), d = b.subarray(i, i += n); if (b[i] === 10) i++; return d; };
    const ref = sure(/^commit (refs\/heads\/([\w./-]+))$/.exec(line())), who = sure(/^committer ([^<>\n]+ <[^<>\n]*> \d+ [+-]\d{4})$/.exec(line()))[1], message = data().toString("utf8");
    const from = need(r, sure(/^from ([0-9a-f]{40})$/.exec(line()))[1]), all = files(r, commit(r, from).tree), put = [];
    while (i < b.length) { const l = line(); if (l) put.push([simple(sure(/^M 100644 inline (.+)$/.exec(l))[1]), data()]); }
    if (checkedOut(r, ref[1])) real();
    branchName(ref[2]);
    for (const [p, d] of put) { if ([...all.keys()].some((q) => q !== p && (under(p, q) || under(q, p)))) real(); all.set(p, { mode: "100644", id: store(r, "blob", d) }); }
    setRef(path.join(r.common, ref[1]), write(r, writeTree(r, all), [from], who, message));
    return "";
  },
  checkout(r, a) {
    if (r.cwd !== r.top) real();
    sameEnds(r);
    const all = index(r);
    if (a.join(" ") === "-q -- .") { for (const [, p] of unstaged(r, all)) put(r, p, all.get(p).id); return ""; }
    if (a.length !== 3 || a[1] !== "--") real();
    const from = [...files(r, commit(r, need(r, a[0])).tree)].filter(([p]) => under(p, simple(a[2])));
    if (!from.length || from.some(([, e]) => e.mode !== "100644")) real();
    for (const [, e] of from) object(r, e.id);
    for (const [p, e] of from) { put(r, p, e.id); all.set(p, e); }
    writeIndex(r, all);
    return "";
  },
  commit(r, a) {
    const empty = a[0] === "--allow-empty", how = a.slice(empty ? 1 : 0, -1).join(" "), message = a.at(-1);
    if (!["-q -m", "-qm", "--quiet -m"].includes(how) || fs.existsSync(path.join(r.dir, "MERGE_HEAD")) || !message.trim() || /^#|^\s*$/m.test(message)) real();
    save(r, index(r), message, [], empty);
    return "";
  },
  merge(r, a) { // only onto what the other one began from, so there is nothing to put together
    if (a.length !== 5 || a.slice(0, 3).join(" ") !== "--no-ff -q -m" || fs.existsSync(path.join(r.dir, "MERGE_HEAD"))) real();
    const [old, id] = [need(r, "HEAD"), need(r, a[4])];
    if (old === id || !before(r, old, id)) real();
    sameEnds(r);
    const all = index(r), was = files(r, commit(r, old).tree), now = files(r, commit(r, id).tree);
    if (changes(was, all).length || unstaged(r, all).length || onDisk(r).some((p) => !all.has(p) && [...now.keys()].some((q) => under(p, q) || under(q, p)))) real();
    const list = changes(was, now);
    for (const [k, p] of list) if (k !== "D") { if (now.get(p).mode !== "100644") real(); object(r, now.get(p).id); }
    for (const [k, p] of list) if (k === "D") { gone(r.top, p); all.delete(p); }
    for (const [k, p] of list) if (k !== "D") { put(r, p, now.get(p).id); all.set(p, now.get(p)); }
    writeIndex(r, all);
    save(r, all, a[3], [id]);
    return "";
  },
  branch(r, a) {
    if (/\[branch /.test(r.config)) real();
    if (a[0] === "-f" && a.length === 3) {
      const id = need(r, a[2]), ref = `refs/heads/${branchName(a[1])}`;
      if (checkedOut(r, ref) || object(r, id).type !== "commit") real();
      setRef(path.join(r.common, ref), id);
      return "";
    }
    const ref = `refs/heads/${branchName(a[1])}`, file = path.join(r.common, ref);
    if (a[0] !== "-D" || a.length !== 2 || !fs.existsSync(file) || checkedOut(r, ref) || fs.existsSync(path.join(r.common, "packed-refs"))) real();
    gone(path.join(r.common, "refs/heads"), a[1]);
    gone(path.join(r.common, "logs/refs/heads"), a[1]);
    return `Deleted branch ${a[1]}.\n`;
  },
  worktree(r, a) {
    const [what, ...rest] = a;
    if (what === "list" && rest.join() === "--porcelain") {
      const one = (top, dir) => `worktree ${top}\nHEAD ${sure(headOf(r, dir))}\n${headRef(dir) ? `branch ${headRef(dir)}` : "detached"}\n\n`;
      return one(mainTop(r), r.common) + copies(r).sort((x, y) => byBytes(x.top.toLowerCase(), y.top.toLowerCase())).map((c) => one(c.top, c.dir)).join("");
    }
    if (what === "remove" && rest.length === 2 && rest[0] === "--force") {
      const want = slash(fs.existsSync(rest[1]) ? fs.realpathSync.native(rest[1]) : real()).toLowerCase(), c = sure(copies(r).find((x) => x.top.toLowerCase() === want));
      fs.rmSync(c.top, { recursive: true, force: true });
      fs.rmSync(c.dir, { recursive: true, force: true });
      return "";
    }
    if (what !== "add" || rest.shift() !== "-q") real();
    const detach = rest[0] === "--detach" && rest.shift(), made = rest[0] === "-b" && rest.splice(0, 2)[1], [to, from] = rest;
    if (rest.length !== 2 || !path.isAbsolute(to) || (fs.existsSync(to) && fs.readdirSync(to).length)) real();
    const id = need(r, from), ref = detach ? null : `refs/heads/${branchName(made || from)}`;
    if (ref && (made ? refIn(r, ref) || fs.existsSync(path.join(r.common, ref)) : checkedOut(r, ref) || !refIn(r, ref))) real();
    sameEnds(r);
    const all = files(r, commit(r, id).tree);
    for (const [p, e] of all) { if (e.mode !== "100644" || p.endsWith(".gitattributes")) real(); object(r, e.id); }
    fs.mkdirSync(to, { recursive: true });
    const top = slash(fs.realpathSync.native(to)), base = path.basename(top).replace(/[^\w.-]/g, "-");
    let name = base, dir;
    fs.mkdirSync(path.join(r.common, "worktrees"), { recursive: true });
    for (let n = 1; ; n++) try { fs.mkdirSync(dir = path.join(r.common, "worktrees", name)); break; } catch (e) { if (e.code !== "EEXIST") throw e; name = `${base}${n}`; }
    fs.writeFileSync(path.join(dir, "gitdir"), `${top}/.git\n`);
    fs.writeFileSync(path.join(dir, "commondir"), "../..\n");
    fs.writeFileSync(path.join(dir, "HEAD"), ref ? `ref: ${ref}\n` : `${id}\n`);
    if (made) setRef(path.join(r.common, ref), id);
    fs.writeFileSync(path.join(top, ".git"), `gitdir: ${slash(fs.realpathSync.native(dir))}\n`);
    const copy = { ...r, top, dir };
    for (const [p, e] of all) put(copy, p, e.id);
    writeIndex(copy, all);
    return "";
  },
};
/** `git init` and what the tests set right after it. */
function init(cwd, a) {
  const main = a.join(" ") === "-q -b main" ? "main" : ["-q", "--quiet"].includes(a.join(" ")) ? "master" : real(), dir = path.join(cwd, ".git");
  if (fs.existsSync(dir)) real();
  for (const d of ["objects/info", "objects/pack", "refs/heads", "refs/tags", "info"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, "HEAD"), `ref: refs/heads/${main}\n`);
  fs.writeFileSync(path.join(dir, "config"), `[core]\n\trepositoryformatversion = 0\n\tfilemode = ${process.platform !== "win32"}\n\tbare = false\n\tlogallrefupdates = true\n${process.platform === "win32" ? "\tsymlinks = false\n\tignorecase = true\n" : ""}`);
  return "";
}
COMMANDS.config = (r, a) => {
  const [section, key] = a[0]?.split(".") ?? [];
  if (a.length !== 2 || !["core.autocrlf", "core.longpaths", "user.name", "user.email"].includes(a[0]) || !/^[\w@.-]+( [\w@.-]+)*$/.test(a[1]) || new RegExp(`^\\s*${key} = `, "mi").test(r.config)) real();
  fs.appendFileSync(path.join(r.common, "config"), `[${section}]\n\t${key} = ${a[1]}\n`);
  return "";
};
/** What the real git answers to "which setting is this" stays true while the files with settings are the same. A key for that, or null. */
export function sameAnswer(all, cwd) {
  const args = all.slice(0, 2).join(" ") === "-c maintenance.auto=false" ? all.slice(2) : all; // mnm/basics/shell.mjs says that each time
  if (args[0] !== "config" || !/^--get/.test(args[1] === "--global" ? args[2] : args[1] ?? "")) return null;
  let own = "";
  try { own = at(cwd).config; } catch (e) { if (e !== REAL || args[1] !== "--global") return null; }
  const env = Object.entries(process.env).filter(([k]) => /^(GIT_|HOME$|USERPROFILE$|XDG_)/i.test(k)), mine = [process.env.GIT_CONFIG_GLOBAL, path.join(process.env.HOME ?? os.homedir(), ".gitconfig"), path.join(os.homedir(), ".config/git/config")].map((f) => f && text(f));
  return JSON.stringify([args, own, env, mine]);
}

export const counted = { fast: 0, real: new Map() }; // what still goes to the real git, for whoever makes this faster
/** These read their input, so they wait for it. */
export const READS = /^(?:-c \S+ )*(fast-import|hash-object|update-index|cat-file|apply|mktree)\b/;
/** What `git ...args` in `cwd` prints: { out }, or { code, err } when git says no. Null: ask the real git. */
export function fastGit(args, cwd, input) {
  const set = {};
  let i = 0;
  for (; args[i] === "-c"; i += 2) { const [k, ...v] = args[i + 1].split("="); set[k.toLowerCase()] = v.join("="); }
  const [name, ...rest] = args.slice(i), run = Object.hasOwn(COMMANDS, name) && COMMANDS[name];
  try {
    if (["GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE"].some((k) => process.env[k]) || Object.keys(set).some((k) => !["maintenance.auto", "user.name", "user.email", "commit.gpgsign", "core.autocrlf", "core.quotepath"].includes(k))) real();
    const out = name === "init" ? init(cwd, rest) : sure(run)({ ...at(cwd), set }, rest, input);
    counted.fast++;
    return { out: Buffer.from(out) };
  } catch (e) {
    if (e instanceof No) { counted.fast++; return { code: e.code, err: e.message }; }
    if (e !== REAL && process.env.MNM_TEST_GIT === "strict") throw e;
    const k = args.slice(i).join(" ") + (process.env.MNM_TEST_GIT === "why" ? why : "");
    counted.real.set(k, (counted.real.get(k) ?? 0) + 1);
    return null;
  }
}
