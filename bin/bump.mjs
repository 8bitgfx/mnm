// Raises MnM's version number in every place that has it: `npm run bump` (0.3.5 -> 0.3.6), `npm run bump minor` or `major`. Only with something new, see AGENTS.md.
import fs from "node:fs";
import { pathToFileURL } from "node:url";

/** The files, and how each one writes the number. */
const PLACES = {
  "package.json": (v) => `"version": "${v}"`,
  ".claude-plugin/plugin.json": (v) => `"version": "${v}"`,
  "skills/mnm/scripts/mcp_server.py": (v) => `VERSION = "${v}"`,
  "README.md": (v) => `alt="Version ${v}" src="https://img.shields.io/badge/version-${v}-`,
};

export function next(version, part = "patch") {
  const at = ["major", "minor", "patch"].indexOf(part), n = version.split(".").map(Number);
  if (at < 0) throw new Error("Say major, minor or patch.");
  return n.map((x, i) => (i < at ? x : i === at ? x + 1 : 0)).join(".");
}

/** All places or none. Returns the new number. */
export function bump(part, root = new URL("../", import.meta.url)) {
  const read = (f) => fs.readFileSync(new URL(f, root), "utf8");
  const old = JSON.parse(read("package.json")).version, now = next(old, part);
  const files = Object.entries(PLACES).map(([f, as]) => {
    const text = read(f);
    if (!text.includes(as(old))) throw new Error(`${f} doesn't say ${old}. Nothing was changed.`);
    return [f, text.replace(as(old), as(now))];
  });
  for (const [f, text] of files) fs.writeFileSync(new URL(f, root), text);
  return now;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) console.log(`MnM ${bump(process.argv[2])}`);
