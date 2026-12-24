// What may not leave this computer with shared work: the user's own keys, anything that looks like one, and what of the project only they have.
// Code decides here, on everything MnM writes into a task or pushes for one. It finds a key as it is, or as base64: a guard against slips, not against somebody who hides it.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readJson, readText } from "../basics/files.mjs";
import { vaultKey } from "../basics/keys.mjs";
import { keysIn } from "../basics/scrub.mjs";
import { homeOf } from "../run/repo.mjs";
import { fail, linesOf, run } from "./gitrun.mjs";

const SECRET = /key|token|secret|passw|pwd|credential|auth|private|dsn|webhook/i, ENV = /^\.env(\.|$)/, SAMPLE = /example|sample|template/i;
/** Long and mixed enough that nobody writes it by chance. */
const random = (v) => v.length >= 20 && /\d/.test(v) && /[a-z]/i.test(v) && !/[\s/\\]/.test(v);
const counts = (name, v) => v.length >= 12 && !/^([a-z]:)?[\\/]/i.test(v) && ((SECRET.test(name) && !/^https?:\/\/[^@?]*$/i.test(v)) || random(v));

/** The values in the .env files of a folder and the folders right in it. */
function fromEnv(dir) {
  const out = [], list = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
  const dirs = [dir, ...list(dir).filter((d) => d.isDirectory() && !/^(node_modules|\.git)$/.test(d.name)).map((d) => path.join(dir, d.name))];
  for (const d of dirs) for (const f of list(d)) if (f.isFile() && ENV.test(f.name) && !SAMPLE.test(f.name)) {
    for (const m of readText(path.join(d, f.name)).matchAll(/^\s*(?:export\s+)?([\w.]+)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)'|([^\s#]*))/gm)) { const v = m[2] ?? m[3] ?? m[4]; if (counts(m[1], v)) out.push(v); }
  }
  return out;
}
const kept = new Map();
/** Every secret of the user that MnM can know: from its vault, the environment, and the project's .env files, here and in its main folder. Never shown, only looked for. */
export async function secrets(root, now = Date.now()) {
  const key = `${home()}|${path.resolve(root)}`, known = kept.get(key);
  if (known && now - known.at < 60000) return known.all;
  const env = Object.entries(process.env).filter(([k, v]) => SECRET.test(k) && counts(k, v ?? "")).map(([, v]) => v);
  const vault = Object.keys(readJson(path.join(home(), "vault", "index.json")) ?? {}).map((k) => vaultKey(k)).filter((v) => v?.length >= 8), main = await homeOf(root).catch(() => root);
  const plain = [...new Set([...vault, ...env, ...new Set([path.resolve(root), path.resolve(main)].flatMap(fromEnv))])], all = [...new Set(plain.flatMap((v) => [v, Buffer.from(v).toString("base64").replace(/=+$/, "")]))].sort((a, b) => b.length - a.length);
  kept.set(key, { at: now, all });
  return all;
}

/** Whether there is a key in this text. */
export const hasKey = async (root, text) => keysIn(text).length > 0 || (await secrets(root)).some((v) => text.includes(v));

const PROOF = new Set(["sig", "key", "commit", "base", "start", "id"]);
const texts = (v, out = new Set()) => { if (typeof v === "string") out.add(v); else if (v && typeof v === "object") for (const x of Object.values(v)) texts(x, out); return out; };
/** The new entry without any key in what was added to it. What was there before stays: it isn't ours, and it is out already. */
export async function withoutKeys(root, next, old) {
  const all = await secrets(root), before = texts(old), clean = (s) => [...all, ...keysIn(s)].reduce((x, v) => x.replaceAll(v, "[removed]"), s);
  const walk = (v, k) => (typeof v === "string" ? (PROOF.has(k) || before.has(v) ? v : clean(v)) : Array.isArray(v) ? v.map((x) => walk(x, "")) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([n, x]) => [n, walk(x, n)])) : v);
  return walk(next, "");
}

/** Why this work can't be shown to others, one sentence for each file, or []. Only what it adds counts. */
export async function inWork(root, from, to) {
  const flags = ["-c", "core.quotepath=off", "diff", "--no-ext-diff", "--no-textconv", "--no-color", "--ignore-submodules=none", "--no-renames"];
  const r = await run(root, [...flags, "--text", "-U0", "--src-prefix=a/", "--dst-prefix=b/", from, to]);
  if (r.code !== 0) fail(r, "Git couldn't show the change, so nobody can tell whether a key is in it", "private");
  const all = await secrets(root), out = [];
  for (const part of r.out.toString("utf8").split(/^(?=diff --git )/m)) {
    const file = /^\+\+\+ b\/(.+?)\t?$/m.exec(part)?.[1];
    if (!file) continue; // deleted, or only its mode
    const name = path.posix.basename(file), added = part.slice(part.indexOf("\n@@")).split("\n").filter((l) => l.startsWith("+")).map((l) => l.slice(1)).join("\n");
    if ((ENV.test(name) && !SAMPLE.test(name)) || /^(id_(rsa|ed25519|ecdsa)|\.npmrc|\.netrc|credentials\.json)$|\.(p12|pfx)$/i.test(name)) out.push(`${file} is a file that keys are kept in`);
    else if (all.some((v) => added.includes(v))) out.push(`${file} has one of your own keys in it`);
    else if (keysIn(added).length) out.push(`${file} has something in it that looks like a key`);
  }
  return out;
}

/** Files and branches named in this text that only this computer has. `there`: the project as the remote has it. */
export async function onlyHere(root, there, text) {
  const z = async (...a) => { const r = await run(root, a); return r.code === 0 ? r.out.toString("utf8").split("\0").filter(Boolean) : []; };
  const theirs = await z("ls-tree", "-r", "-z", "--name-only", there), names = new Set(theirs.map((f) => path.posix.basename(f))), known = new Set(theirs);
  const main = await homeOf(root).catch(() => root), files = [];
  for (const at of new Set([root, main])) for (const f of await run(at, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"]).then((r) => (r.code === 0 ? r.out.toString("utf8").split("\0").filter(Boolean) : []))) if (!known.has(f)) files.push(f);
  const branches = linesOf(await run(root, ["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads"])), pushed = new Set(linesOf(await run(root, ["for-each-ref", "--format=%(refname:lstrip=3)", "refs/remotes"])));
  const said = (w) => w.length > 5 && new RegExp(`(?<![\\w./-])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "i").test(text);
  return [...new Set([...files.filter((f) => said(f) || (!names.has(path.posix.basename(f)) && path.posix.basename(f).includes(".") && said(path.posix.basename(f)))), ...branches.filter((b) => !pushed.has(b) && !b.startsWith("mnm/") && /[-/_\d]/.test(b) && said(b))])];
}
