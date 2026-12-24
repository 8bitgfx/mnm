// The cheapest look at an attempt: does its code even parse? Ported from https://github.com/XAI-liacs/LLaMEA/blob/ad55d36/llamea/static_check.py, for the files it changed, and for JavaScript too.
import fs from "node:fs";
import path from "node:path";
import { readText } from "../basics/files.mjs";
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

/** A port, a folder or a file that is the same in every copy. */
const FIXED = /\blisten\(\s*\d{2,}|\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0)["'`]?\s*[:,]\s*\d{2,}|\bport["']?\s*[:=]\s*\d{2,}|["'`= ](?:\/tmp\/|\/var\/tmp\/|\/dev\/shm\/|[A-Za-z]:[\\/]{1,2}\w)|\bhomedir\(|\bexpanduser\(|\bPath\.home\(/i;
const TEMP = /\btmpdir\(|\bgettempdir\(|\btemp_dir\(|\benv(?:iron)?\b.{0,8}\bTE?MP(?:DIR)?\b/, OWN = /mkdtemp|mkstemp|TemporaryDirectory|NamedTemporaryFile|randomUUID|uuid4|\bpid\b/;
/** Many cores at once, which company would take away. */
const WIDE = /worker_threads|node:cluster|multiprocessing|concurrent\.futures|\bthreading\b|std::(?:thread|async)|\brayon\b|\bpthread|#pragma omp|\bgo func\b|\bn_jobs\b|\bnum_(?:threads|workers)\b/;
/** Why an answer with these files must be measured with nothing beside it, or "". By what is written in them, so it can miss something. `wide`: also when they use many cores. */
export function needsAlone(dir, files, command = "", { wide = false } = {}) {
  const small = (f) => { const at = path.join(dir, f); return (fs.statSync(at, { throwIfNoEntry: false })?.size ?? Infinity) < 1e6 ? readText(at) : ""; };
  for (const [name, text] of [["the command", command], ...files.map((f) => [f, small(f)])]) {
    if (FIXED.test(text) || (TEMP.test(text) && !OWN.test(text))) return `${name} uses a place or a port that every copy shares`;
    if (wide && WIDE.test(text)) return `${name} uses many cores`;
  }
  return "";
}
