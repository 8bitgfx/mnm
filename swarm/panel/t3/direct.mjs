// T3 Code's build without its own starter: node direct.mjs <apps/web> <config> <folder for the result> <bundler>
// Windows' Smart App Control can block the file that `vp` comes with, for as long as it is new. The same bundler (rolldown), in the same version, is also a
// package of its own that Windows judges by itself. Nothing is switched off: where Windows blocks that one too, this fails like the usual build.
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

/** The package with the bundler for this computer, in exactly the version that T3's build brings (`core`: its package.json), or null. */
export const bundlerFor = (core, { platform, arch } = process) =>
  (platform === "win32" && /^\d+\.\d+\.\d+[\w.-]*$/.test(core?.bundledVersions?.rolldown ?? "") ? { name: `@rolldown/binding-win32-${arch}-msvc`, version: core.bundledVersions.rolldown, file: `rolldown-binding.win32-${arch}-msvc.node` } : null);

const KEY = "NAPI_RS_NATIVE_LIBRARY_PATH";
export async function direct(web, configFile, outDir, bundler) {
  const from = createRequire(path.join(web, "package.json")), load = (name) => import(pathToFileURL(from.resolve(name)).href);
  process.chdir(web);
  process.env[KEY] = bundler;
  let vite;
  // Only for these two: other tools of the build read the same setting for a file of their own.
  try { vite = await load("vite"); await load("vite-plus"); } finally { delete process.env[KEY]; }
  await vite.build({ root: web, configFile, build: { outDir } });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url))) await direct(...process.argv.slice(2).map((p) => path.resolve(p)));
