// Adds the panel to a T3 Code checkout and builds it: node swarm/panel/t3/build.mjs <checkout> [<folder for the result>]
// Needs the checkout's dependencies. The result, apps/web/dist, is what View > Use Custom Frontend takes.
import { execFileSync, execSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bundlerFor } from "./direct.mjs";

const root = path.resolve(process.argv[2] ?? ""), out = path.resolve(process.argv[3] ?? path.join(root, "apps/web/dist"));
const here = fileURLToPath(new URL(".", import.meta.url));
execFileSync(process.execPath, [path.join(here, "add.mjs"), root], { stdio: "inherit" });

// Some Windows PCs block T3's native React Compiler. T3 needs a compiler (chats loop without one), so use the JavaScript one.
const web = path.join(root, "apps/web");
const config = path.join(web, "vite.mnm.config.ts");
const stock = fs.readFileSync(path.join(web, "vite.config.ts"), "utf8");
const ours = stock.replace("react({ compiler: true }),", "react(),\n      mnmReactCompiler(),");
if (ours === stock) { console.error("T3 Code's build changed: no react({ compiler: true }) in vite.config.ts"); process.exit(1); }
fs.writeFileSync(config, `import { mnmReactCompiler } from ${JSON.stringify(pathToFileURL(path.join(here, "compiler.mjs")).href)};\n${ours}`);
const version = execSync("git describe --tags --abbrev=0", { cwd: root, encoding: "utf8" }).trim().replace(/^v/, "");
const how = { cwd: web, stdio: "inherit", env: { ...process.env, APP_VERSION: version, T3CODE_WEB_SOURCEMAP: "false" } };
/** Does Windows keep T3's build tool from starting? */
function blocked() {
  if (process.platform !== "win32") return false;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", 'await import("vite")'], { cwd: web, encoding: "utf8", windowsHide: true });
  return r.status !== 0 && /Application Control policy/i.test(r.stderr);
}
/** The bundler as a package of its own, in a folder beside this one. */
function bundler() {
  const core = JSON.parse(fs.readFileSync(path.join(web, "node_modules/vite/package.json"), "utf8")), own = bundlerFor(core), to = path.join(here, "../bundler");
  if (!own) throw new Error("Windows blocks T3 Code's build tool, and there is no other one for it.");
  fs.mkdirSync(to, { recursive: true });
  fs.writeFileSync(path.join(to, "package.json"), '{"private":true}');
  execSync(`npm install --ignore-scripts --no-audit --no-fund --no-save ${own.name}@${own.version}`, { cwd: to, stdio: "inherit" });
  return path.join(to, "node_modules", own.name, own.file);
}
try {
  if (blocked()) {
    console.log("Windows blocks T3 Code's build tool, so its bundler is used directly.");
    execFileSync(process.execPath, [path.join(here, "direct.mjs"), web, config, out, bundler()], how);
  } else execSync(`npx vp build --config vite.mnm.config.ts --outDir "${out}"`, how);
} finally {
  fs.rmSync(config, { force: true });
}
console.log(`MNM T3 FRONTEND BUILT: ${out}`);
