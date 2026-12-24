// Asking the web, and marking what comes back. `cite` and `docs` build on this.
// The answers were written by strangers, so nothing in them may pass for a heading or an order.
import { parseJson } from "../basics/files.mjs";
import { flat } from "../memory/notes.mjs";

const COLOURS = /\u001b\[[0-9;?]*[A-Za-z]/g;
const INVISIBLE = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]|[\u{e0000}-\u{e007f}]/gu;
/** Without invisible characters: they can hide text from a person that an agent still reads. */
export const clean = (s) => String(s ?? "").replace(/\r\n?/g, "\n").replace(COLOURS, "").replace(INVISIBLE, "");
export const line = (s, n = 300) => flat(clean(s), n);
/** Code must keep its lines and brackets, so each line gets a mark instead. */
export const quote = (s) => clean(s).trim().split("\n").map((l) => `| ${l.trimEnd()}`).join("\n");

/** { body } when it answered, { missing } when it says there is no such thing, { fail } when we simply don't know. `post`: sent as JSON. */
export async function ask(url, { accept, text, post } = {}) {
  for (let again = 0; ; again++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "mnm", ...(accept && { accept }), ...(post && { "content-type": "application/json" }) }, ...(post && { method: "POST", body: JSON.stringify(post) }), signal: AbortSignal.timeout(15000) });
      if (r.status === 404 || r.status === 410) return { missing: true };
      const wait = Number(r.headers.get("retry-after") ?? 1);
      if ((r.status === 429 || r.status === 503) && !again && wait <= 3) {
        await new Promise((d) => setTimeout(d, wait * 1000));
        continue;
      }
      if (r.status === 429) return { fail: "its request limit is used up" };
      if (r.status !== 200) return { fail: `it answered ${r.status}` };
      const body = await r.text(), data = text ? body : parseJson(body);
      return data ? { body: data } : { fail: "its answer could not be read" };
    } catch (e) { return { fail: e.name === "TimeoutError" ? "it took too long" : "it could not be reached" }; }
  }
}
