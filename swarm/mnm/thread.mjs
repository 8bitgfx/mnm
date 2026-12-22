// What an AI just wrote and which files it opened or changed, out of T3 Code's own record of its thread. Only reads, and "" when there is no record.
import path from "node:path";
import { t3Home } from "./config.mjs";

const LATELY = 8, WRITTEN = 2500;

/** What `ask` reads from T3 Code's data, or `none` when there is no thread, no record or no way to read it. */
async function from(thread, none, ask) {
  if (!thread) return none;
  let db;
  const warn = process.emitWarning;
  try {
    process.emitWarning = () => {}; // Node 22 calls this module experimental, and the AI would read that line
    const { DatabaseSync } = await import("node:sqlite"); // not in every Node 22
    db = new DatabaseSync(path.join(t3Home(), "userdata/statev2.sqlite"), { readOnly: true });
    return ask(db);
  } catch { return none; } finally { process.emitWarning = warn; db?.close(); }
}
const ITEMS = "FROM orchestration_v2_projection_turn_items WHERE thread_id = ?";

/** { said, opened }: its latest thoughts and messages as text, and everything it gave to its tools. */
export const lately = (thread) => from(thread, { said: "", opened: "" }, (db) => {
  const said = db.prepare(`SELECT substr(json_extract(payload_json, '$.text'), -${WRITTEN}) AS t ${ITEMS} AND type IN ('assistant_message', 'reasoning') ORDER BY ordinal DESC LIMIT ${LATELY}`).all(thread);
  const used = db.prepare(`SELECT substr(json_extract(payload_json, '$.input'), 1, 600) AS t ${ITEMS} AND type IN ('command_execution', 'dynamic_tool') ORDER BY ordinal DESC LIMIT 400`).all(thread);
  let left = WRITTEN;
  const words = said.flatMap(({ t }) => { const x = left > 0 ? (t ?? "").slice(-left) : ""; left -= x.length; return x ? [x] : []; });
  return { said: words.reverse().join("\n"), opened: used.map((r) => r.t ?? "").join("\n").replace(/\\+/g, "/") };
});

/** The files it wrote with its editing tools, or that a shell command sent text into. */
export const wrote = (thread) => from(thread, [], (db) => {
  const rows = db.prepare(`SELECT type, substr(payload_json, 1, 4000) AS p, substr(json_extract(payload_json, '$.input'), 1, 4000) AS t ${ITEMS} AND type IN ('command_execution', 'file_change') LIMIT 2000`).all(thread);
  return rows.flatMap(({ type, p, t }) => (type === "file_change"
    ? [...p.matchAll(/"(?:fileName|filePath|file_path|path)"\s*:\s*"([^"]+)"/g)].slice(0, 1)
    : [...(t ?? "").matchAll(/(?:\bcat\b[^|;&\n]*?>>?|\btee\b|\b(?:Set-Content|Out-File)\b(?:\s+-(?:Literal)?(?:File)?Path)?)\s*["']?([^\s"'<>|;&]+)/gi)]).map((m) => m[1].replace(/\\+/g, "/")));
});

/** { fastsh, shell }: counts of fastsh MCP tool calls vs plain shell commands in this thread. */
export const shellUse = (thread) => from(thread, { fastsh: 0, shell: 0 }, (db) => {
  const row = db.prepare(`SELECT
    SUM(CASE WHEN type = 'dynamic_tool' AND lower(coalesce(json_extract(payload_json, '$.toolName'), '')) LIKE '%fastsh%' THEN 1 ELSE 0 END) AS fastsh,
    SUM(CASE WHEN type = 'command_execution' THEN 1 ELSE 0 END) AS shell
    ${ITEMS} AND type IN ('command_execution', 'dynamic_tool')`).get(thread);
  return { fastsh: Number(row?.fastsh) || 0, shell: Number(row?.shell) || 0 };
});
