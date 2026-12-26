// Puts the swarm panel into a T3 Code checkout: node swarm/panel/t3/add.mjs <checkout>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bringAlong, shared } from "./shared.mjs";

const web = path.join(process.argv[2] ?? "", "apps/web/src");
const layout = path.join(web, "components/AppSidebarLayout.tsx");
if (!process.argv[2] || !fs.existsSync(layout)) { console.error("Usage: node add.mjs <t3code checkout>"); process.exit(1); }
const here = fileURLToPath(new URL(".", import.meta.url));
const to = path.join(web, "mnm");
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(path.join(here, "../src"), to, { recursive: true, filter: (f) => !f.endsWith("main.tsx") });
// From 0.1.18 on, T3 Code's contracts have no front door any more, only one for each part.
const doors = JSON.parse(fs.readFileSync(path.join(web, "../../../packages/contracts/package.json"), "utf8")).exports ?? {};
const mount = fs.readFileSync(path.join(here, "T3Mount.tsx"), "utf8");
fs.writeFileSync(path.join(to, "T3Mount.tsx"), doors["."] ? mount : mount.replace('"@t3tools/contracts"', '"@t3tools/contracts/baseSchemas"'));
// The panel shares a few files with the swarm. In the repo they are in swarm/mnm; in setup's copy of the panel in its own mnm folder.
const needed = shared(to), rules = [path.join(here, "../../mnm"), path.join(here, "../mnm")].find((d) => needed.every((f) => fs.existsSync(path.join(d, f))));
if (!rules) throw new Error(`${needed.join(", ")} should be next to the panel`);
bringAlong(to, rules);
// Where setup keeps MnM itself. Forward slashes and double quotes work in PowerShell, cmd, bash and zsh.
const cli = path.join(process.env.MNM_HOME || path.join(os.homedir(), ".mnm"), "app/swarm/cli.mjs").replace(/\\/g, "/");
fs.writeFileSync(path.join(to, "command.ts"), `export const COMMAND = ${JSON.stringify(`node "${cli}" ui --background`)};\n`);
let s = fs.readFileSync(layout, "utf8");
if (!s.includes("SwarmInspectorMount")) {
  const before = s;
  s = s.replace(/^import \{ appAtomRegistry \}/m, 'import { SwarmInspectorMount } from "../mnm/T3Mount";\n$&')
    .replace(/^( *)\{children\}\r?\n(?= *<BackgroundThreadAnnouncer)/m, "$&$1<SwarmInspectorMount />\n");
  if (s.split("SwarmInspectorMount").length !== 3 || s === before) { console.error("T3 Code's layout changed. Add <SwarmInspectorMount /> after {children} by hand."); process.exit(1); }
  fs.writeFileSync(layout, s);
}
console.log("MNM PANEL ADDED");
