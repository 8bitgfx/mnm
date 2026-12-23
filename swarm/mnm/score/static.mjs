// The cheapest look at an attempt: does its code even parse? Ported from https://github.com/XAI-liacs/LLaMEA/blob/ad55d36/llamea/static_check.py, for the files it changed, and for JavaScript too.
import fs from "node:fs";
import path from "node:path";
import { sh } from "../basics/shell.mjs";

/** pyflakes rules that make the code fail at runtime, never mere style. */
const FATAL_RUFF_RULES = "F821,F822,F823,F704,F706";
const COMPILE = "import sys; [compile(open(f,'rb').read(), f, 'exec') for f in sys.argv[1:]]";

/** A report of the errors, or "" when the code passes or nothing here can check it. */
export async function staticCheck(dir, changed) {
  const of = (ext) => changed.filter((f) => ext.test(f) && !/["$`%]/.test(f) && fs.existsSync(path.join(dir, f))).slice(0, 40).map((f) => `"${f}"`);
  const py = of(/\.py$/), js = of(/\.[cm]?js$/), run = (c) => sh(c, dir, { timeout: 60000 });
  for (const f of js) { const r = await run(`node --check ${f}`); if (!r.ok) return r.out.trim().slice(-600); }
  if (!py.length) return "";
  const r = await run(`python -c "${COMPILE}" ${py.join(" ")}`);
  if (!r.ok) return /(Syntax|Indentation|Tab|Value)Error/.test(r.out) ? r.out.trim().slice(-600) : "";
  const lint = await run(`ruff check --isolated --no-cache --select ${FATAL_RUFF_RULES} --output-format concise ${py.join(" ")}`);
  return lint.code === 1 && /\bF\d{3}\b/.test(lint.out) ? lint.out.trim().slice(0, 600) : "";
}
