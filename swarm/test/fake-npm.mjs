// Stands in for npm in the swarm tests: `npm run <script>` runs the script from package.json as npm does, without npm's
// second or so of start-up for every check. Anything else goes to the real npm. fake-swarm.mjs puts it first on the PATH.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const [how, name, ...rest] = process.argv.slice(2), sep = path.delimiter;
const PATH = Object.keys(process.env).find((k) => k.toUpperCase() === "PATH") ?? "PATH";

let top = process.cwd();
while (!fs.existsSync(path.join(top, "package.json")) && path.dirname(top) !== top) top = path.dirname(top);
const scripts = (() => { try { return JSON.parse(fs.readFileSync(path.join(top, "package.json"), "utf8")).scripts ?? {}; } catch { return {}; } })();

if ((how === "run" || how === "run-script") && typeof scripts[name] === "string") {
  const extra = rest[0] === "--" ? rest.slice(1) : rest, quote = (a) => (/^[\w./:=@-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);
  console.log(`\n> ${name}\n> ${scripts[name]}\n`);
  const env = { ...process.env, [PATH]: [path.join(top, "node_modules", ".bin"), process.env[PATH]].join(sep), npm_lifecycle_event: name };
  const r = spawnSync([scripts[name], ...extra.map(quote)].join(" "), { cwd: top, shell: true, stdio: "inherit", env, windowsHide: true });
  process.exit(r.status ?? 1);
}
// Anything else: whatever the real npm, the first on the PATH after this one, makes of it.
const own = path.resolve(process.env.MNM_FAKE_NPM ?? ""), names = process.platform === "win32" ? ["npm.cmd", "npm.exe"] : ["npm"];
const real = (process.env[PATH] ?? "").split(sep).filter((d) => d && path.resolve(d) !== own).flatMap((d) => names.map((f) => path.join(d, f))).find((f) => fs.existsSync(f));
if (!real) { console.error("npm is not installed"); process.exit(1); }
const r = spawnSync(process.platform === "win32" ? `"${real}"` : real, process.argv.slice(2).map((a) => (process.platform === "win32" ? `"${a}"` : a)), { stdio: "inherit", shell: process.platform === "win32", windowsHide: true });
process.exit(r.status ?? 1);
