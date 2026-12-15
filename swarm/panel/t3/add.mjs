// Puts the swarm panel into a T3 Code checkout: node swarm/panel/t3/add.mjs <checkout>
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.join(process.argv[2] ?? "", "apps/web/src");
const layout = path.join(web, "components/AppSidebarLayout.tsx");
if (!process.argv[2] || !fs.existsSync(layout)) { console.error("Usage: node add.mjs <t3code checkout>"); process.exit(1); }
const here = fileURLToPath(new URL(".", import.meta.url));
const to = path.join(web, "mnm");
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(path.join(here, "../src"), to, { recursive: true, filter: (f) => !f.endsWith("main.tsx") });
fs.copyFileSync(path.join(here, "T3Mount.tsx"), path.join(to, "T3Mount.tsx"));
let s = fs.readFileSync(layout, "utf8");
if (!s.includes("SwarmInspectorMount")) {
  const before = s;
  s = s.replace(/^import \{ appAtomRegistry \}/m, 'import { SwarmInspectorMount } from "../mnm/T3Mount";\n$&')
    .replace(/^( *)\{children\}\r?\n(?= *<BackgroundThreadAnnouncer)/m, "$&$1<SwarmInspectorMount />\n");
  if (s.split("SwarmInspectorMount").length !== 3 || s === before) { console.error("T3 Code's layout changed. Add <SwarmInspectorMount /> after {children} by hand."); process.exit(1); }
  fs.writeFileSync(layout, s);
}
console.log("MNM PANEL ADDED");
