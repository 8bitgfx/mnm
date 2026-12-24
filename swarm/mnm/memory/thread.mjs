// What an AI just wrote, which files it opened or changed and what it runs right now, out of T3 Code's own record of its thread. Only reads, and "" when there is no record.
import path from "node:path";
import { t3Home } from "../basics/config.mjs";

const LATELY = 8, WRITTEN = 2500;

/** What `ask` reads from T3 Code's data, or `none` when there is no record or no way to read it. */
async function record(none, ask) {
  let db;
  const warn = process.emitWarning;
  try {
    process.emitWarning = () => {}; // Node 22 calls this module experimental, and the AI would read that line
    const { DatabaseSync } = await import("node:sqlite"); // not in every Node 22
    db = new DatabaseSync(path.join(t3Home(), "userdata/statev2.sqlite"), { readOnly: true });
    return ask(db);
  } catch { return none; } finally { process.emitWarning = warn; db?.close(); }
}
const from = async (thread, none, ask) => (thread ? record(none, ask) : none);
const ITEMS = "FROM orchestration_v2_projection_turn_items WHERE thread_id = ?";

/** { said, opened }: its latest thoughts and messages as text, and everything it gave to its tools. */
export const lately = (thread) => from(thread, { said: "", opened: "" }, (db) => {
  const said = db.prepare(`SELECT substr(json_extract(payload_json, '$.text'), -${WRITTEN}) AS t ${ITEMS} AND type IN ('assistant_message', 'reasoning') ORDER BY ordinal DESC LIMIT ${LATELY}`).all(thread);
  const used = db.prepare(`SELECT substr(json_extract(payload_json, '$.input'), 1, 600) AS t ${ITEMS} AND type IN ('command_execution', 'dynamic_tool') ORDER BY ordinal DESC LIMIT 400`).all(thread);
  let left = WRITTEN;
  const words = said.flatMap(({ t }) => { const x = left > 0 ? (t ?? "").slice(-left) : ""; left -= x.length; return x ? [x] : []; });
  return { said: words.reverse().join("\n"), opened: used.map((r) => r.t ?? "").join("\n").replace(/\\+/g, "/") };
});

/** What the user typed in this chat themselves in the last day, the oldest first. T3 Code writes down who made each message: one from an agent, or that T3 Code passed on, isn't theirs. */
export const userSaid = (thread, now = Date.now()) => from(thread, [], (db) => db.prepare(`SELECT substr(json_extract(payload_json, '$.text'), 1, 4000) AS t, json_extract(payload_json, '$.startedAt') AS at ${ITEMS}
    AND type = 'user_message' AND json_extract(payload_json, '$.createdBy') = 'user' AND json_extract(payload_json, '$.creationSource') IN ('web', 'mobile') ORDER BY ordinal DESC LIMIT 12`).all(thread)
  .filter((r) => r.t && now - Date.parse(r.at) < 86400000).map((r) => r.t).reverse());

/** The files it wrote with its editing tools, or that a shell command sent text into. */
export const wrote = (thread) => from(thread, [], (db) => {
  const rows = db.prepare(`SELECT type, substr(payload_json, 1, 4000) AS p, substr(json_extract(payload_json, '$.input'), 1, 4000) AS t ${ITEMS} AND type IN ('command_execution', 'file_change') LIMIT 2000`).all(thread);
  return rows.flatMap(({ type, p, t }) => (type === "file_change"
    ? [...p.matchAll(/"(?:fileName|filePath|file_path|path)"\s*:\s*"([^"]+)"/g)].slice(0, 1)
    : [...(t ?? "").matchAll(/(?:\bcat\b[^|;&\n]*?>>?|\btee\b|\b(?:Set-Content|Out-File)\b(?:\s+-(?:Literal)?(?:File)?Path)?)\s*["']?([^\s"'<>|;&]+)/gi)]).map((m) => m[1].replace(/\\+/g, "/")));
});

/** Whether a shell command puts text into files. For counting edits, so a log kept with `tee` is none. */
export const writes = (input) => /\bcat\b[^|;&\n]*?(?<!\d)>(?!\s*\/dev\/null)|\btee\b[^|;&\n]*<<|Set-Content|Out-File|WriteAllText|writeFile|write_text|\bopen\([^)]*["'][wa]["']|apply_patch|\bgit apply\b|\bsed\s+(?:-\w+\s+)*-i|\bperl\s+-\w*i/i.test(input ?? "");

const OF_TURN = 400; // the newest of a turn: 10 minutes hold far fewer, and a turn of hours must not make a look dear
const P = "orchestration_v2_projection_";
/**
 * The turns of MnM's agents that are running now, each with what it did: { run, step, thread, turn, title, dir, start, takes, waits, items }.
 * `takes`: T3 Code says this provider reads a message in the middle of a turn and lets its commands run on. `waits`: for the user, or it is being stopped.
 * A run that is paused or over isn't among them. An item: { type, status, code, tool, input, output, from, to }, the oldest first, `to` null while it runs.
 */
export const turnsNow = () => record([], (db) => {
  const turns = db.prepare(`SELECT s.run_id AS run, s.name AS step, s.thread_id AS thread, s.turn_id AS turn, t.title, json_extract(t.payload_json, '$.worktreePath') AS dir,
      json_extract(r.payload_json, '$.startedAt') AS start, json_extract(q.payload_json, '$.capabilities.turns.supportsActiveSteering') AS steers, json_extract(q.payload_json, '$.capabilities.turns.activeSteeringInterruptsTools') AS cuts
    FROM workflow_runs w JOIN workflow_steps s ON s.run_id = w.run_id JOIN ${P}runs r ON r.run_id = s.turn_id JOIN ${P}threads t ON t.thread_id = s.thread_id
      LEFT JOIN ${P}provider_threads p ON p.provider_thread_id = r.provider_thread_id LEFT JOIN ${P}provider_sessions q ON q.provider_session_id = p.provider_session_id
    WHERE w.workflow = 'mnm-swarm' AND w.ended_at IS NULL AND w.status IN ('running', 'waiting') AND s.kind = 'agent' AND s.ended_at IS NULL AND r.status = 'running'`).all();
  const held = db.prepare(`SELECT 1 FROM ${P}turn_items WHERE run_id = ? AND (type = 'run_interrupt_request' OR (type LIKE '%_request' AND status IN ('pending', 'running', 'waiting'))) LIMIT 1`);
  const did = db.prepare(`SELECT type, status, json_extract(payload_json, '$.exitCode') AS code, json_extract(payload_json, '$.toolName') AS tool, json_extract(payload_json, '$.startedAt') AS a, json_extract(payload_json, '$.completedAt') AS b,
      substr(json_extract(payload_json, '$.input'), 1, 1500) AS input, length(json_extract(payload_json, '$.input')) AS size, substr(json_extract(payload_json, '$.output'), -1500) AS output
    FROM ${P}turn_items WHERE run_id = ? AND type IN ('command_execution', 'dynamic_tool', 'file_change', 'file_search', 'web_search') ORDER BY ordinal DESC LIMIT ${OF_TURN}`);
  return turns.map(({ steers, cuts, start, ...t }) => ({
    ...t, start: Date.parse(start), takes: steers === 1 && cuts !== 1, waits: !!held.get(t.turn),
    items: did.all(t.turn).reverse().flatMap(({ a, b, size, ...i }) => (a ? [{ ...i, input: `${i.input ?? ""}${size > 1500 ? ` (${size} characters)` : ""}`, output: String(i.output ?? ""), from: Date.parse(a), to: b ? Date.parse(b) : null }] : [])),
  }));
});

/** What a turn was asked, and its latest thoughts, the oldest first: { job, thoughts }. */
export const wordsOf = (turn) => from(turn, { job: "", thoughts: [] }, (db) => {
  const said = (types, order, n) => db.prepare(`SELECT substr(json_extract(payload_json, '$.text'), 1, 4000) AS t FROM ${P}turn_items WHERE run_id = ? AND type IN (${types}) ORDER BY ordinal ${order} LIMIT ${n}`).all(turn).map((r) => r.t ?? "");
  return { job: said("'user_message'", "ASC", 1)[0] ?? "", thoughts: said("'assistant_message', 'reasoning'", "DESC", 4).reverse() };
});

/** Whether this turn still runs. False too when nobody can say. */
export const runsStill = (turn) => record(false, (db) => db.prepare(`SELECT status FROM ${P}runs WHERE run_id = ?`).get(turn)?.status === "running");
