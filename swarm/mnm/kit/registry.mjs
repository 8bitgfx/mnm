// What npm, PyPI and crates.io say about one version of a package, whether it only looks like a far more used one, and MnM's own command to install it.
// Everything that comes back was written by strangers. Nothing here downloads a package or runs anything.
import fs from "node:fs";
import path from "node:path";
import { readText } from "../basics/files.mjs";
import { ask, line } from "./web.mjs";

const SEMVER = /^\d+\.\d+\.\d+(?:[-+][\da-z.+-]+)?$/i;
/** `name` and `exact`: only what fits them ever gets into an address or a command, so neither can hold an option, a space or a sign of the shell. `osv`: what osv.dev calls it. */
export const REGISTRIES = {
  npm: { label: "npm", name: /^(?:@[a-z\d][\w.-]*\/)?[a-z\d][\w.-]*$/i, exact: SEMVER, osv: "npm", page: /^https:\/\/(?:www\.)?npmjs\.com\/package\/((?:@[^/?#]+\/)?[^/?#]+)/i, look: npm },
  pypi: { label: "PyPI", name: /^[a-z\d](?:[\w.-]*[a-z\d])?$/i, exact: /^\d+(?:\.\d+)*(?:(?:a|b|rc|\.post|\.dev)\d+)*$/, osv: "PyPI", page: /^https:\/\/pypi\.org\/project\/([^/?#]+)/i, look: pypi },
  crates: { label: "crates.io", name: /^[a-z][\w-]*$/i, exact: SEMVER, osv: "crates.io", page: /^https:\/\/crates\.io\/crates\/([^/?#]+)/i, look: crates },
};
/** PyPI and crates.io treat "-" and "_" in a name as the same, npm doesn't. */
export const sameName = (registry, a, b) => { const n = (s) => (registry === "npm" ? s : s.toLowerCase().replace(/[-_.]+/g, "-")); return n(String(a)) === n(String(b)); };

/** "host/owner/name" of a repository however it is written, or "". */
export function repoKey(url) {
  const s = String(url ?? "").trim().replace(/^git\+/, "").replace(/^(?:ssh:\/\/)?git@([^:/]+)[:/]/, "https://$1/").replace(/^git:\/\//, "https://")
    .replace(/^(?:github:)?([\w.-]+\/[\w.-]+)$/, "https://github.com/$1");
  const m = /^https?:\/\/(?:www\.)?(github\.com|gitlab\.com|codeberg\.org|bitbucket\.org)\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(s);
  return m && !/^sponsors$/i.test(m[2]) ? `${m[1]}/${m[2]}/${m[3]}`.toLowerCase() : "";
}

// ---- what each registry says: { missing } or { fail }, or
// { name, there (has this version), at, born (ms), gone (why it was taken back), licence, repos, about, scripts, bins, source (only as source), uses (downloads a week), rivals: [{ name, uses }] }

const web = async (url) => { const r = await ask(url); return r.body ?? null; };
const own = (o, k) => (o && Object.hasOwn(o, k) ? o[k] : undefined);

async function npm(name, version) {
  const r = await ask(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
  if (!r.body) return r;
  const b = r.body, v = own(b.versions, version), bin = v?.bin, uses = "https://api.npmjs.org/downloads/point/last-week/";
  const [mine, found, near] = await Promise.all([web(uses + name), web(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(name)}&size=20`), name.startsWith("@") ? [] : typos(name, uses)]);
  return {
    name: b.name, there: !!v, at: Date.parse(b.time?.[version]), born: Date.parse(b.time?.created), gone: v?.deprecated ? `it is deprecated: ${line(v.deprecated, 120)}` : "",
    licence: typeof v?.license === "string" ? v.license : v?.license?.type, repos: [v?.repository, b.repository].map((x) => repoKey(x?.url ?? x)).filter(Boolean), about: v?.description,
    scripts: ["preinstall", "install", "postinstall"].filter((k) => v?.scripts?.[k]), bins: typeof bin === "string" ? [name.split("/").at(-1)] : Object.keys(bin ?? {}),
    uses: mine?.downloads, rivals: found && near && [...found.objects ?? []].map((o) => ({ name: String(o.package?.name), uses: o.downloads?.weekly ?? 0 })).concat(near),
  };
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz-";
/** Every name one slip away, with how much it is used. npm's search doesn't find "lodash" for "loadsh". Null when npm doesn't say. */
async function typos(name, uses) {
  const cut = [...name].map((_, i) => [name.slice(0, i), name.slice(i + 1), name[i]]), all = new Set([
    ...cut.map(([a, b]) => a + b), ...cut.slice(1).map(([a, b, c]) => a.slice(0, -1) + c + a.at(-1) + b),
    ...cut.flatMap(([a, b, c]) => [...LETTERS].flatMap((l) => [a + l + b, a + l + c + b])), ...[...LETTERS].map((l) => name + l),
  ]);
  const names = [...all].filter((n) => n !== name && /^[a-z\d][\w.-]*[a-z\d]$/i.test(n)).slice(0, 1920), parts = [];
  for (let i = 0; i < names.length; i += 128) parts.push(names.slice(i, i + 128));
  const got = await Promise.all(parts.map((p) => web(uses + p.join(","))));
  return got.includes(null) ? null : got.flatMap((g) => Object.values(g).filter((x) => x?.package).map((x) => ({ name: x.package, uses: x.downloads ?? 0 })));
}

async function pypi(name, version) {
  const [r, top] = await Promise.all([ask(`https://pypi.org/pypi/${name}/json`), web("https://hugovk.dev/top-pypi-packages/top-pypi-packages.min.json")]);
  if (!r.body) return r;
  const { info = {}, releases = {} } = r.body, files = own(releases, version) ?? [], when = (fs) => fs.map((f) => Date.parse(f.upload_time_iso_8601)).filter(Number.isFinite);
  const rivals = top?.rows?.map((x) => ({ name: x.project, uses: Math.round(x.download_count / 4.3) })), mine = rivals?.find((x) => sameName("pypi", x.name, name));
  return {
    name: info.name, there: files.length > 0, at: Math.min(...when(files)), born: Math.min(...when(Object.values(releases).flat())),
    gone: files.length && files.every((f) => f.yanked) ? `it was taken back: ${line(files[0].yanked_reason || "no reason given", 120)}` : "",
    licence: info.license_expression || (info.classifiers ?? []).filter((c) => c.startsWith("License :: ")).map((c) => c.split(" :: ").at(-1)).join(", ") || info.license,
    repos: [...Object.values(info.project_urls ?? {}), info.home_page].map(repoKey).filter(Boolean), about: info.summary, scripts: [], bins: [],
    source: files.length > 0 && !files.some((f) => f.packagetype === "bdist_wheel"),
    uses: mine?.uses ?? rivals?.at(-1)?.uses, few: !mine, rivals, // not on the list of the 15,000 most used: less than the last one on it
  };
}

async function crates(name, version) {
  const at = "https://crates.io/api/v1/crates", [r, found, ...top] = await Promise.all([ask(`${at}/${name}`), web(`${at}?q=${name}&per_page=50`), ...[1, 2, 3].map((n) => web(`${at}?sort=recent-downloads&per_page=100&page=${n}`))]);
  if (!r.body) return r;
  const c = r.body.crate ?? {}, v = (r.body.versions ?? []).find((x) => x.num === version), weekly = (x) => Math.round((x.recent_downloads ?? 0) / 13), lists = [found, ...top];
  return {
    name: c.name, there: !!v, at: Date.parse(v?.created_at), born: Date.parse(c.created_at), gone: v?.yanked ? `it was taken back: ${line(v.yank_message || "no reason given", 120)}` : "",
    licence: v?.license, repos: [v?.repository, c.repository].map(repoKey).filter(Boolean), about: c.description, scripts: [], bins: v?.bin_names ?? [],
    uses: weekly(c), rivals: lists.includes(null) ? null : lists.flatMap((l) => l.crates ?? []).map((x) => ({ name: x.name, uses: weekly(x) })),
  };
}

/** Reports about exactly this version, from osv.dev: their ids, or null when it doesn't answer. */
export async function reports(registry, name, version) {
  const r = await ask("https://api.osv.dev/v1/query", { post: { version, package: { name: registry === "pypi" ? name.toLowerCase().replace(/[-_.]+/g, "-") : name, ecosystem: REGISTRIES[registry].osv } } });
  return r.body ? (r.body.vulns ?? []).filter((v) => !v.withdrawn).map((v) => line(v.id, 40)) : null;
}

// ---- is it another one's name

/** How many letters to add, drop, change or swap to get from one to the other. */
export function slips(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] !== b[j - 1]));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[a.length][b.length];
}
const FAR = 100; // so many times as much used
const plain = (s) => s.toLowerCase().replace(/[-_.@/]+/g, ""), stem = (s) => plain(s.toLowerCase().replace(/^(?:node|js|py|python|official|real)[-_.]|[-_.](?:node|js|py|python|official)$/g, ""));
/** The far more used package this name could be mistaken for, or undefined. */
export const mistakenFor = (name, uses, rivals) => rivals.filter((r) => r.uses >= FAR * Math.max(uses ?? 0, 1) && r.name.toLowerCase() !== name.toLowerCase()).sort((a, b) => b.uses - a.uses).find((r) => {
  const [a, b] = [name, r.name].map(plain), short = Math.min(a.length, b.length);
  return a === b || (short >= 4 && stem(name) === stem(r.name)) || (short >= 4 && slips(a, b) <= (short >= 8 ? 2 : 1));
});

// ---- the command

/**
 * MnM's own command for a name and version that fit REGISTRIES. `as`: "run" (a program to start), "dev" or "dependency". It only ever puts something into
 * this project or into a folder of its own that the runner keeps: nothing global, no admin rights, and without the package's own scripts where that can be switched off.
 */
export function command({ registry, name, version, as, bins = [] }, root) {
  const { name: good, exact } = REGISTRIES[registry];
  if (!good.test(name) || !exact.test(version)) throw new Error("not an exact package and version");
  const has = (f) => fs.existsSync(path.join(root, f)), dev = as === "dev", one = `${name}@${version}`, py = `${name}==${version}`;
  if (registry === "crates") return as === "run" ? `cargo install --locked --root target/mnm-tools ${one}` : `cargo add${dev ? " --dev" : ""} ${name}@=${version}`;
  if (registry === "pypi") {
    if (as === "run") return `uvx --no-build --from ${py} ${name}`;
    if (has("uv.lock") || /^\[tool\.uv\b/m.test(readText(path.join(root, "pyproject.toml")))) return `uv add${dev ? " --dev" : ""} --no-build-package ${name} ${py}`;
    return `uv pip install --only-binary :all: ${py}`; // refuses to work outside a virtual environment
  }
  if (as === "run") { const bin = bins.find((b) => b === name.split("/").at(-1)) ?? bins[0] ?? ""; return `npx -y --ignore-scripts --package=${one} -- ${/^\w[\w.-]*$/.test(bin) ? bin : name.split("/").at(-1)}`; }
  if (has("pnpm-lock.yaml")) return `pnpm add${dev ? " -D" : ""} --save-exact --ignore-scripts ${one}`;
  if (has("yarn.lock")) return `yarn add${dev ? " -D" : ""} -E ${has(".yarnrc.yml") ? "--mode=skip-build" : "--ignore-scripts"} ${one}`;
  if (has("bun.lock") || has("bun.lockb")) return `bun add${dev ? " -d" : ""} --exact --ignore-scripts ${one}`;
  return `npm install${dev ? " --save-dev" : ""} --save-exact --ignore-scripts ${one}`;
}
