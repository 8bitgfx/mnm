// Adds the panel to a T3 Code checkout and builds it: node swarm/panel/t3/build.mjs <checkout> [<folder for the result>]
// Needs the checkout's dependencies. The result, apps/web/dist unless you name another folder, is what View > Use Custom Frontend takes.
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(process.argv[2] ?? "");
const here = fileURLToPath(new URL(".", import.meta.url));
execFileSync(process.execPath, [path.join(here, "add.mjs"), root], { stdio: "inherit" });

// Some Windows PCs block T3's native React Compiler. T3 needs a compiler (chats loop without one), so use the JavaScript one.
const web = path.join(root, "apps/web");
const config = path.join(web, "vite.mnm.config.ts");
const stock = fs.readFileSync(path.join(web, "vite.config.ts"), "utf8");
const ours = stock.replace("react({ compiler: true }),", "react(),\n      mnmReactCompiler(),");
if (ours === stock) { console.error("T3 Code's build changed: no react({ compiler: true }) in vite.config.ts"); process.exit(1); }
fs.writeFileSync(config, `import { mnmReactCompiler } from ${JSON.stringify(pathToFileURL(path.join(here, "compiler.mjs")).href)};\n${ours}`);
const into = path.resolve(process.argv[3] ?? path.join(web, "dist"));
const version = execSync("git describe --tags --abbrev=0", { cwd: root, encoding: "utf8" }).trim().replace(/^v/, "");
try {
  execSync(`npx vp build --config vite.mnm.config.ts --outDir "${into}" --emptyOutDir`, { cwd: web, stdio: "inherit", env: { ...process.env, APP_VERSION: version, T3CODE_WEB_SOURCEMAP: "false" } });
} finally {
  fs.rmSync(config, { force: true });
}
console.log(`MNM T3 FRONTEND BUILT: ${into}`);
