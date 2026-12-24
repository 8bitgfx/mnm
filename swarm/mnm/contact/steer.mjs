// Puts a message into a T3 Code thread now, the way the user's own Send does: an idle thread starts on it, and a turn that is
// running reads it between two tool calls. `t3 thread send` only queues, so a busy agent heard nothing until its turn ended, and
// T3's MCP sessions may not reach a full-access thread. So this speaks the app's own WebSocket, with a session that lives minutes.
import crypto from "node:crypto";
import path from "node:path";
import { t3Home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { t3Async } from "../basics/t3.mjs";

const PROTOCOL = 2; // T3 Code's orchestration protocol. A server that speaks another refuses the socket, and the caller queues instead.

/** An error that says whether the message may have arrived all the same, so that nobody sends it twice. */
const failed = (message, maybeSent = false) => Object.assign(new Error(message), { maybeSent });

/** One request over the socket, and its answer. */
function dispatch(url, command, timeout) {
  return new Promise((resolve, reject) => {
    if (typeof WebSocket !== "function") return reject(failed("This Node has no WebSocket."));
    let sent = false;
    const ws = new WebSocket(url);
    const end = (f, v) => { clearTimeout(timer); try { ws.close(); } catch {} f(v); };
    const timer = setTimeout(() => end(reject, failed("T3 Code did not answer in time.", sent)), timeout);
    ws.onopen = () => { ws.send(JSON.stringify({ _tag: "Request", id: "1", tag: "orchestration.dispatchCommand", payload: command, headers: [] })); sent = true; };
    ws.onmessage = ({ data }) => {
      let m; try { m = JSON.parse(String(data)); } catch { return; }
      if (m._tag !== "Exit" || m.requestId !== "1") return;
      if (m.exit?._tag === "Success") return end(resolve, m.exit.value);
      const why = m.exit?.cause?.[0], text = why?.error?.message ?? why?.defect ?? "T3 Code refused the message.";
      end(reject, failed(String(text)));
    };
    ws.onerror = () => end(reject, failed("The connection to T3 Code broke.", sent));
    ws.onclose = () => end(reject, failed("T3 Code closed the connection.", sent));
  });
}

/** Sends `text` to `thread` with T3's own `auto` delivery. Throws when it could not; `maybeSent` says if it may have gone anyway.
 * With `turn` it is only for that turn while it runs: `auto` would queue it, and a queued message starts an agent on work that others already took over. */
export const sendNow = (thread, text, { turn, ...options } = {}) => command({
  type: "message.dispatch", threadId: thread, messageId: crypto.randomUUID(), text, attachments: [],
  ...(turn ? { dispatchMode: { type: "steer_active", targetRunId: turn } } : { dispatchMode: { type: "start_immediately" }, deliveryIntent: "auto" }),
  createdBy: "agent", creationSource: "web", // T3 Code writes "user" over the first: a message from a client is one
}, options);

/** Has T3 Code do one thing, with a session of its own that ends right after. `still`: asked at the last moment whether it is still wanted, because a session takes seconds. */
export async function command(what, { t3 = t3Async, origin, timeout = 20000, still } = {}) {
  let issued;
  try { issued = JSON.parse(await t3(["auth", "session", "issue", "--scope", "orchestration:operate", "--ttl", "5m", "--label", "MnM", "--json"], { timeout: 30000 })); }
  catch (e) { throw failed(`No session: ${e.message}`); }
  try {
    origin ??= readJson(path.join(t3Home(), "userdata/server-runtime.json"))?.origin;
    if (!origin || !issued?.token) throw failed("T3 Code's server is not running.");
    const r = await fetch(new URL("/api/auth/websocket-ticket", origin), { method: "POST", headers: { authorization: `Bearer ${issued.token}` } });
    const { ticket } = r.ok ? await r.json() : {};
    if (!ticket) throw failed(`T3 Code gave no ticket (${r.status}).`);
    const url = new URL("/ws", origin);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    url.searchParams.set("wsTicket", ticket);
    url.searchParams.set("orchestrationProtocol", String(PROTOCOL));
    if (still && !(await still())) throw failed("It is too late for that.");
    return await dispatch(url.href, { ...what, commandId: crypto.randomUUID() }, timeout);
  } catch (e) { throw e.maybeSent === undefined ? failed(e.message) : e; }
  finally { if (issued?.sessionId) await t3(["auth", "session", "revoke", issued.sessionId], { timeout: 30000 }).catch(() => {}); }
}
