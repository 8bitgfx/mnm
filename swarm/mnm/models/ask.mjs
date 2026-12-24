// Asks one model one question through T3 Code, in a thread of its own that is put to rest once it has answered: with the user's logins and limits, for every
// provider they have, and where they can see it. `direct.mjs` asks without T3 Code, for `swarm check`, which has to work where there is none.
import fs from "node:fs";
import path from "node:path";
import { settle } from "../agents/rest.mjs";
import { parseJson } from "../basics/files.mjs";
import { dropKeys } from "../basics/scrub.mjs";
import { t3Async } from "../basics/t3.mjs";
import { scratch } from "../checks/underway.mjs";

const ONLY = "Answer from this message alone: open no file, run no command, change nothing.\n\n";

/**
 * The answer of model `m` ({ instanceId, model, effort, effortId }) as { text, output, thread, seconds }. `project`: a folder T3 Code knows, where the thread
 * is listed. `schema`: the JSON Schema that `output` keeps to. Throws with what T3 Code said when there is no answer. Keys are taken out of the prompt first.
 */
export async function askT3(m, prompt, { project, title = "MnM: a short question", schema, timeout = 90_000, t3 = t3Async, rest = settle } = {}) {
  const t0 = Date.now(), { dir, done } = scratch("mnm-ask-"), file = path.join(dir, "schema.json");
  try {
    if (schema) fs.writeFileSync(file, JSON.stringify(schema));
    const said = parseJson(await t3(["thread", "start", project, "-", "--title", title, "--provider", m.instanceId, "--model", m.model,
      ...(m.effort && m.effortId ? ["--option", `${m.effortId}=${m.effort}`] : []), ...(schema ? ["--output-schema", file] : []), "--wait", "--json"], { timeout, input: ONLY + dropKeys(prompt) })) ?? {};
    const thread = said.threadId ?? null, text = String(said.reply ?? "");
    if (thread) await rest(thread, { t3 }).catch(() => {});
    if (said.error || (schema ? said.output == null : !text.trim())) throw new Error(said.error || "it gave no answer");
    return { text, output: said.output, thread, seconds: (Date.now() - t0) / 1000 };
  } finally { done(); }
}
