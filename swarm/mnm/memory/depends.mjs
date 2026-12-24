// Which packages a project has, by its manifests and what is installed, and which of them a text names, with the version it says.
import fs from "node:fs";
import path from "node:path";
import { parseJson, readJson, readText } from "../basics/files.mjs";
import { above, locate } from "../kit/packages.mjs";

const names = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
/** Packages are written in more than one way: PyVRP is pyvrp, and scikit_learn is scikit-learn. */
export const plainName = (s) => (s.startsWith("@") ? s.toLowerCase() : s.toLowerCase().replace(/[-_.]+/g, "-"));
const all = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

// ---- what the manifests declare

const sections = (text, title) => text.split(/^(?=\s*\[)/m).filter((s) => title.test(s.split("\n", 1)[0]));
const keys = (text) => all(text, /^\s*["']?([\w@./-]+)["']?\s*=/gm);
const requirement = /^\s*["']?([A-Za-z][\w.-]*)/;
/** What stands in `key = ["name>=1", ...]`. */
const lists = (text, key) => all(text, new RegExp(`^\\s*(?:${key})\\s*=\\s*\\[((?:[\\s,]|"[^"\\n]*"|'[^'\\n]*'|#[^\\n]*)*)\\]`, "gm")).flatMap((l) => all(l, /["']([A-Za-z][\w.-]*)[^"'\n]*["']/g));
/** The names in a manifest, or null when the file isn't one. */
function declaredIn(file, text) {
  if (file === "package.json") return ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((k) => Object.keys(parseJson(text)?.[k] ?? {}));
  if (/^requirements.*\.(?:txt|in)$/.test(file)) return text.split("\n").filter((l) => !/^\s*(?:#|-)/.test(l)).flatMap((l) => requirement.exec(l)?.[1] ?? []);
  if (file === "pyproject.toml") return [
    ...lists(text, "dependencies|requires"), ...sections(text, /^\s*\[(?:project\.optional-dependencies|dependency-groups)\]/).flatMap((l) => lists(l, "[\\w-]+")),
    ...sections(text, /^\s*\[tool\.poetry\.(?:.*\.)?(?:dev-)?dependencies\]/).flatMap(keys), ...all(text, /^\s*\[tool\.([\w-]+)/gm), // a tool that is set up here is used here
  ].filter((n) => n !== "python");
  if (file === "Pipfile") return sections(text, /^\s*\[(?:dev-)?packages\]/).flatMap(keys);
  if (file === "Cargo.toml") return [...sections(text, /dependencies\]/).flatMap(keys).map((n) => n.split(".")[0]), ...all(text, /^\s*\[(?:.*\.)?(?:dev-|build-)?dependencies\.([\w-]+)\]/gm)];
  if (file === "go.mod") return all(text, /^\s*(?:require\s+)?([\w.-]+\.[a-z]+\/[\w./-]+)\s+v\d/gm);
  if (file === "Gemfile") return all(text, /^\s*gem\s+["']([\w-]+)/gm);
  if (file === "composer.json") return Object.keys({ ...parseJson(text)?.require, ...parseJson(text)?.["require-dev"] }).filter((n) => n.includes("/"));
  if (/\.(?:cs|fs)proj$/.test(file)) return all(text, /<PackageReference\s+Include="([\w.]+)"/g);
  if (file === "pom.xml") return all(text, /<dependency>[^]*?<artifactId>([\w.-]+)</g);
  if (/^build\.gradle(?:\.kts)?$/.test(file)) return all(text, /["'][\w.-]+:([\w.-]+):[\w.+-]+["']/g);
  if (/^(?:pubspec|environment)\.ya?ml$/.test(file)) return [...all(text, /^ {2}([a-z][\w]*):/gm), ...all(text, /^\s+-\s+([A-Za-z][\w.-]*)/gm)];
  if (file === "wally.toml") return all(text, /=\s*"[\w-]+\/([\w-]+)@/g);
  return null;
}
const SKIP = /^(?:\.|node_modules$|vendor$|target$|dist$|build$|venv$|__pycache__$)/, DEEP = 2, DIRS = 400;
/** The names every manifest here declares, up to two folders down: a workspace or an inner app has one of its own. */
export function declared(root) {
  const out = new Set(), todo = [[root, 0]];
  for (let i = 0; i < todo.length && i < DIRS; i++) {
    const [dir, deep] = todo[i];
    for (const f of names(dir)) {
      if (f.isDirectory()) { if (deep < DEEP && !SKIP.test(f.name)) todo.push([path.join(dir, f.name), deep + 1]); }
      else if (/\.(?:json|toml|txt|in|mod|xml|gradle|kts|ya?ml|csproj|fsproj)$|^(?:Gemfile|Pipfile)$/.test(f.name)) for (const n of declaredIn(f.name, readText(path.join(dir, f.name))) ?? []) out.add(plainName(n));
    }
  }
  return out;
}
/** What lies installed at the top of the project, also what only another package asked for. */
function installedHere(root) {
  const out = new Set(), at = path.join(root, "node_modules");
  for (const d of names(at)) if (d.name.startsWith("@")) for (const e of names(path.join(at, d.name))) out.add(plainName(`${d.name}/${e.name}`)); else if (!d.name.startsWith(".")) out.add(plainName(d.name));
  for (const env of [".venv", "venv"]) for (const lib of [path.join(root, env, "Lib"), ...names(path.join(root, env, "lib")).map((d) => path.join(root, env, "lib", d.name))])
    for (const d of names(path.join(lib, "site-packages"))) { const m = /^(.+?)-[^-]+\.dist-info$/.exec(d.name); if (m) out.add(plainName(m[1])); }
  return out;
}
/** Map of each package's name to whether the project itself asks for it. */
export const packagesOf = (root) => new Map([...[...installedHere(root)].map((n) => [n, false]), ...[...declared(root)].map((n) => [n, true])]);

// ---- what a text names

/** Packages whose name is also a word. */
const WORDS = new Set(`arrow async attrs black build chalk check click colors commander config connect context cookie cors date debug deep diff effect env events express fabric fire flask forever glob got graph
http image immer ink invoke jest less marked memo merge micro mime moment next node open path poetry process prompt prompts pump query records release request requests rich rollup router schedule schema send serve
sharp shell signal slug state stream string table task test tests through tone tools type types typing url utils validator wait watch word words zip zone`.split(/\s+/));
const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Does this text name the package, and not only use its name as a word? */
export function namesPackage(text, name, sure = true) {
  const n = literal(name).replace(/-/g, name.startsWith("@") ? "-" : "[-_.]"), alone = `(?<![\\w@/.-])${n}(?![\\w/-])`;
  if (!new RegExp(alone, "i").test(text)) return false;
  if ((sure || /[^a-z]/.test(name)) && !WORDS.has(name) && name.length > 2) return true;
  return new RegExp(`[\`"']${n}[\`"']|(?<![\\w@/.-])${n}(?:@|\\s*==?\\s*|\\s+v?)\\d+\\.\\d|(?<![\\w@/.-])${n}(?:\\.\\w|\\()|\\b(?:import|from|require|install|add|package|library|module)\\s+${n}(?![\\w/-])`, "i").test(text);
}

const TOOLS = new Set(["node", "npm", "pnpm", "yarn", "bun", "deno", "python", "pip", "uv", "git", "docker", "rust", "cargo", "go", "java", "blender", "cuda"]);
/** Words that a version of something else follows. */
const NO_NAME = /^(?:v|version|versions|step|section|chapter|figure|table|part|release|from|to|is|was|and|or|than|in|at|of|by|with|for|mnm|swarm|ip|address|host|port|since|until|before|after|only|about|the|under|over|commit)$/i;
/** { name: version } as a text itself says it: "highspy 1.15.1", "lodash@4.17.21", "torch==2.6". `known(name)`: is a word before a number like 1.5 a package? */
export function versionsNamed(text, known = () => false) {
  const out = {};
  for (const [, name, sign, version] of text.matchAll(/(?<![\w@/.\\-])(@?[a-z](?:[\w./-]*\w)?)(@|\s*==\s*|\s*=\s*|\s+v?)(\d+\.\d+(?:\.\d+)*)(?![\w%]|\.\d)/gi)) {
    const n = name.toLowerCase(), whole = version.split(".").length === 3, says = sign === "@" || sign.trim() === "==" || (whole && !sign.includes("="));
    if (!NO_NAME.test(n) && (says || TOOLS.has(n) || known(n)) && !out[n]) out[n] = version;
  }
  return out;
}

export const installed = (root, name) => { try { return locate(above(root), name).version; } catch { return undefined; } };
/** The versions a note is true for: those it names itself, and for the packages of this project that it only names, what is installed now. */
export function versionsIn(root, text) {
  let mine;
  const known = (n) => (mine ??= declared(root)).has(plainName(n)) || !!installed(root, n), out = versionsNamed(text, known);
  const p = readJson(path.join(root, "package.json"));
  for (const name of Object.keys({ ...p?.dependencies, ...p?.devDependencies })) if (!out[name] && new RegExp(`(?<![\\w@/-])${literal(name)}(?![\\w/-])`).test(text)) { const v = installed(root, name); if (v) out[name] = v; }
  delete out[p?.name]; // npm prints the project's own name and version above every test run
  return Object.fromEntries(Object.entries(out).slice(0, 6));
}
