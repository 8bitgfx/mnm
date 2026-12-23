// Which package a project means: where its copy is, whether it may be private, and its public repository.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseJson, readJson, readText } from "../basics/files.mjs";
import { git } from "../basics/shell.mjs";
import { ask } from "./web.mjs";

const names = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };
const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The folders from here up to the top of the project. */
export function above(dir) {
  const out = [];
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    out.push(d);
    if (fs.existsSync(path.join(d, ".git")) || path.dirname(d) === d) return out;
  }
}

// ---- what the project's own files say

const pyName = (s) => s.toLowerCase().replace(/[-_.]+/g, "_");
/** PyPI treats "-", "_" and "." in a name as the same. */
const pyPattern = (pkg) => pyName(pkg).replace(/_/g, "[-_.]+");
const pyFiles = (dir) => names(dir).filter((f) => /^(pyproject\.toml|requirements.*\.txt|uv\.toml|Pipfile)$/.test(f));
const requirements = (ups) => ups.map((d) => pyFiles(d).map((f) => readText(path.join(d, f))).join("\n")).join("\n");
/** The version package.json asks for. */
function declared(dir, pkg) {
  const j = readJson(path.join(dir, "package.json"));
  return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].map((k) => j?.[k]?.[pkg]).find(Boolean);
}

/** Every site-packages folder of the virtual environments around here. */
function sitePackages(ups) {
  const envs = [process.env.VIRTUAL_ENV, ...ups.flatMap((d) => [".venv", "venv"].map((v) => path.join(d, v)))].filter(Boolean);
  return envs.flatMap((v) => {
    const lib = path.join(v, "lib");
    const unix = names(lib).filter((x) => x.startsWith("python")); // Windows has Lib/site-packages instead
    return [path.join(v, "Lib", "site-packages"), ...unix.map((x) => path.join(lib, x, "site-packages"))];
  });
}

/** { eco, at, name, version, info } of the copy in this project, or what the project's files say about it. */
export function locate(ups, pkg) {
  for (const d of ups) {
    const at = path.join(d, "node_modules", pkg), info = readJson(path.join(at, "package.json"));
    if (info) return { eco: "npm", at, name: info.name ?? pkg, version: info.version, info };
  }
  for (const site of sitePackages(ups)) {
    const at = names(site).find((n) => n.endsWith(".dist-info") && pyName(n.replace(/-[^-]+\.dist-info$/, "")) === pyName(pkg));
    if (at) return { eco: "pypi", at: path.join(site, at), site, name: pkg, version: /-([^-]+)\.dist-info$/.exec(at)[1] };
  }
  if (ups.some((d) => declared(d, pkg))) return { eco: "npm", name: pkg };
  // Not installed and not in package.json: Python when that is all there is, or when its files name the package.
  const py = requirements(ups), js = ups.some((d) => fs.existsSync(path.join(d, "package.json")));
  const listed = () => new RegExp(`(^|["'\\s])${pyPattern(pkg)}\\s*(["'=<>~!\\[;@]|$)`, "im").test(py);
  return { eco: py && !pkg.includes("/") && (!js || listed()) ? "pypi" : "npm", name: pkg };
}

// ---- may its name leave this computer

const PUBLIC = /^(registry\.npmjs\.org|registry\.yarnpkg\.com|pypi\.org|files\.pythonhosted\.org)$/;
const isPublic = (url) => { try { return PUBLIC.test(new URL(url).hostname); } catch { return false; } };

/** Why this package may be private, or "". Judged from files here only: asking a registry would already tell it the name. */
export const whyPrivate = (ups, p, pkg) => (p.eco === "npm" ? whyPrivateNpm(ups, p, pkg) : whyPrivatePython(ups, p, pkg));

async function whyPrivateNpm(ups, p, pkg) {
  if (p.info?.private) return "its package.json says private";
  if (p.info?.publishConfig?.registry && !isPublic(p.info.publishConfig.registry)) return "it is published to another registry";
  if (p.at && !/[\\/]node_modules[\\/]/.test(fs.realpathSync(p.at))) return "it is a folder on this computer";
  for (const d of ups) {
    const spec = declared(d, pkg);
    const plain = !spec || /^(catalog:.*|[\w.^~<>=|*+\s-]*)$/.test(spec) || (spec.startsWith("npm:") && p.at);
    if (!plain) return "package.json points it somewhere other than npm";
  }
  const scope = pkg.startsWith("@") ? pkg.split("/")[0] : "";
  if (registries(ups).some((r) => (!r.scope || r.scope === scope) && !isPublic(r.url))) return "this project uses another registry";
  let sure = false;
  for (const d of ups) {
    const from = lockedFrom(d, pkg);
    if (from.some((u) => !isPublic(u))) return "the lock file says it comes from elsewhere";
    sure ||= from.length > 0;
  }
  // The project's own packages, and others under its scope, unless a lock file shows they came from npm.
  const top = ups.at(-1);
  const files = await git(top, "ls-files", "-co", "--exclude-standard", "--", "package.json", "**/package.json")
    .then((t) => t.split("\n"), () => ["package.json"]);
  const mine = files.slice(0, 1000).map((f) => readJson(path.join(top, f))?.name).filter(Boolean);
  if (mine.includes(pkg)) return "it is one of this project's own packages";
  if (scope && !sure && mine.some((n) => n.startsWith(`${scope}/`))) return "it shares its scope with this project's own packages";
  return "";
}

/** [{ scope, url }] of every npm registry set for this project or this user. */
function registries(ups) {
  const own = process.env.npm_config_userconfig ?? path.join(os.homedir(), ".npmrc");
  const out = [...ups.map((d) => path.join(d, ".npmrc")), own]
    .flatMap((f) => [...readText(f).matchAll(/^\s*(?:(@[^:\s]+):)?registry\s*=\s*["']?([^\s"']+)/gm)])
    .map(([, scope, url]) => ({ scope, url }));
  for (const url of [process.env.npm_config_registry, process.env.NPM_CONFIG_REGISTRY]) if (url) out.push({ url });
  for (const f of ups.flatMap((d) => [".yarnrc.yml", "bunfig.toml"].map((n) => path.join(d, n)))) {
    for (const l of readText(f).split("\n")) if (/registry/i.test(l)) for (const [url] of l.matchAll(/https?:\/\/[^\s"']+/g)) out.push({ url });
  }
  return out;
}

/** Where the lock files in a folder say a package was downloaded from. "link" for one that is a folder. */
function lockedFrom(dir, pkg) {
  const lock = (f) => readText(path.join(dir, f)), esc = escaped(pkg);
  const npm = ["package-lock.json", path.join("node_modules", ".package-lock.json")]
    .flatMap((f) => Object.entries(parseJson(lock(f))?.packages ?? {}))
    .filter(([k]) => k.endsWith(`node_modules/${pkg}`)).map(([, v]) => (v.link ? "link" : v.resolved));
  const YARN = new RegExp(`^"?${esc}@[^\\n]*:\\n(?:  [^\\n]*\\n)*?  resolved "([^"]+)"`, "gm");
  const PNPM = new RegExp(`^  ['"]?/?${esc}@[^\\n]*:\\n    resolution: \\{[^}\\n]*tarball: ([^,}\\s]+)`, "gm");
  return [...npm, ...[...lock("yarn.lock").matchAll(YARN), ...lock("pnpm-lock.yaml").matchAll(PNPM)].map((m) => m[1])].filter(Boolean);
}

async function whyPrivatePython(ups, p, pkg) {
  const here = requirements(ups), name = pyPattern(pkg);
  if (indexes(here).some((u) => !isPublic(u))) return "this project uses another package index";
  if (p.at && fs.existsSync(path.join(p.at, "direct_url.json"))) return "it was installed from a folder or a link";
  if (p.at && /^Classifier: Private ::/m.test(readText(path.join(p.at, "METADATA")))) return "its own metadata says private";
  const DIRECT = `(^|["'])\\s*${name}(\\[[^\\]]*\\])?\\s*@`;
  const SOURCE = `^\\s*["']?${name}["']?\\s*=\\s*\\{[^}\\n]*\\b(path|git|url|workspace|index)\\s*=`;
  if (new RegExp(`${DIRECT}|${SOURCE}`, "im").test(here)) return "the project points it somewhere other than PyPI";
  if (new RegExp(`^\\s*name\\s*=\\s*["']${name}["']`, "im").test(here)) return "it is this project's own package";
  return "";
}

/** The addresses of every Python package index set for this project or this user. */
function indexes(here) {
  const inHome = [".config/pip/pip.conf", ".pip/pip.conf", ".config/uv/uv.toml"].map((f) => path.join(os.homedir(), f));
  const inAppData = process.env.APPDATA ? ["pip/pip.ini", "uv/uv.toml"].map((f) => path.join(process.env.APPDATA, f)) : [];
  const conf = [process.env.PIP_CONFIG_FILE, "/etc/pip.conf", ...inHome, ...inAppData].filter(Boolean).map(readText).join("\n");
  const SET = /^\s*(?:--)?(?:(?:extra-)?index-url|find-links|url)[\s=]+["']?([^\s"']+)/gm;
  const out = [...`${conf}\n${here}`.matchAll(SET)].map((m) => m[1]);
  for (const k of ["PIP_INDEX_URL", "PIP_EXTRA_INDEX_URL", "UV_INDEX_URL", "UV_EXTRA_INDEX_URL", "UV_DEFAULT_INDEX", "UV_INDEX"]) {
    if (process.env[k]) out.push(...process.env[k].split(/\s+/).map((u) => u.replace(/^[\w-]+=/, "")));
  }
  return out;
}

// ---- its public repository

const GITHUB = /github(?:\.com[/:]|:)([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/#?].*)?$/i;
/** "owner/name" from a GitHub link or "owner/name", or "". */
export function githubRepo(url) {
  const m = GITHUB.exec(url ?? "") ?? /^()([\w.-]+)\/([\w.-]+)$/.exec(url ?? "")?.slice(1);
  return m && m[1] !== "sponsors" ? `${m[1]}/${m[2]}`.toLowerCase() : "";
}
const repoOf = (r) => githubRepo(typeof r === "string" ? r : r?.url);

/** { repo, version } of the public package, or { no } with the reason it can't be looked up. */
export async function published(p, pkg) {
  const npm = p.eco === "npm", where = npm ? "npm" : "PyPI";
  const r = await ask(npm
    ? `https://registry.npmjs.org/${pkg.replace("/", "%2f")}/${encodeURIComponent(p.version ?? "latest")}`
    : `https://pypi.org/pypi/${encodeURIComponent(pkg)}/${p.version ? `${encodeURIComponent(p.version)}/` : ""}json`);
  if (r.missing) return { no: `${where} has no ${pkg}${p.version ? ` ${p.version}` : ""}, so it may be private` };
  if (r.fail) return { no: `${where} could not confirm that it is public: ${r.fail}` };
  const isSource = (label) => /source|repo|code|github/i.test(label);
  const urls = Object.entries(r.body.info?.project_urls ?? {}).sort(([a], [b]) => isSource(b) - isSource(a)).map(([, u]) => u);
  const repo = npm ? repoOf(r.body.repository) : [...urls, r.body.info?.home_page].map(githubRepo).find(Boolean) ?? "";
  const local = repoOf(p.info?.repository);
  if (!repo) return { no: `${where} names no GitHub repository for it, so there is no way to tell which library is the right one` };
  if (local && local !== repo) return { no: `the installed copy comes from another repository than the one on ${where}, so it may be private` };
  return { repo, version: p.version ?? r.body.version ?? r.body.info?.version };
}
