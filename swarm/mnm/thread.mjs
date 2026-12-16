// What an AI just wrote and which files it opened, out of T3 Code's own record of its thread. Only reads, and "" when there is no record.
import path from "node:path";
import { t3Home } from "./config.mjs";

const LATELY = 8, WRITTEN = 2500;

/** { said, opened }: its latest thoughts and messages as text, and everything it gave to its tools. */
export async function lately(thread) {
  const none = { said: "", opened: "" };
  if (!thread) return none;
  let db;
  const warn = process.emitWarning;
  try {
    process.emitWarning = () => {}; // Node 22 calls this module experimental, and the AI would read that line
    const { DatabaseSync } = await import("node:sqlite"); // not in every Node 22
    db = new DatabaseSync(path.join(t3Home(), "userdata/statev2.sqlite"), { readOnly: true });
    const from = "FROM orchestration_v2_projection_turn_items WHERE thread_id = ?";
    const said = db.prepare(`SELECT substr(json_extract(payload_json, '$.text'), -${WRITTEN}) AS t ${from} AND type IN ('assistant_message', 'reasoning') ORDER BY ordinal DESC LIMIT ${LATELY}`).all(thread);
    const used = db.prepare(`SELECT substr(json_extract(payload_json, '$.input'), 1, 600) AS t ${from} AND type IN ('command_execution', 'dynamic_tool') ORDER BY ordinal DESC LIMIT 400`).all(thread);
    let left = WRITTEN;
    const words = said.flatMap(({ t }) => { const x = left > 0 ? (t ?? "").slice(-left) : ""; left -= x.length; return x ? [x] : []; });
    return { said: words.reverse().join("\n"), opened: used.map((r) => r.t ?? "").join("\n").replace(/\\+/g, "/") };
  } catch { return none; } finally { process.emitWarning = warn; db?.close(); }
}
