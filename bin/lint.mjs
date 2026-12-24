// `npm run lint`: looks for real mistakes in all the code, in a few seconds. Oxlint for JavaScript and TypeScript, Ruff for the two Python files (basics/vault.py and improve/evolve.py in swarm/mnm), at fixed versions.
// Nothing is installed: npx and uvx fetch them once. `npm run lint -- --fix` repairs what it can.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const OXLINT = "1.98.0", RUFF = "0.17.7", fix = process.argv.includes("--fix") ? " --fix" : "";
const TOOLS = { oxlint: `npx -y oxlint@${OXLINT} bin swarm${fix}`, ruff: `uvx ruff@${RUFF} check swarm/mnm${fix}` };

const run = ([name, command]) => new Promise((done) => {
  const t = Date.now(), p = spawn(command, { shell: true, cwd: fileURLToPath(new URL("../", import.meta.url)), stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  for (const s of [p.stdout, p.stderr]) s.on("data", (b) => { out += b; });
  p.on("close", (code) => { console.log(`${code ? `${out}\n[bad]` : "[ok] "} ${name}, ${((Date.now() - t) / 1000).toFixed(1)} s`); done(code === 0); });
});
if ((await Promise.all(Object.entries(TOOLS).map(run))).includes(false)) process.exitCode = 1;
