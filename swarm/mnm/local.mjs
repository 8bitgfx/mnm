// Models on the user's own computer, as they set them up in OpenCode. They are free and private but small, and often switched
// off, so MnM gives them only the Explainer's work: nothing a run stands on. `--models` can still name one for more.
import os from "node:os";
import path from "node:path";
import { parseJson, readText } from "./files.mjs";

const dir = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode");
/** OpenCode reads comments and a comma too many. An address such as http:// is no comment. */
const loose = (text) => parseJson(text) ?? parseJson(text.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"));
const here = (url) => { try { return ["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname); } catch { return false; } };

/** The address of each provider in OpenCode's settings that runs on this computer: { llamacpp: "http://127.0.0.1:8088/v1" }. */
export function localProviders() {
  const out = {};
  for (const name of ["opencode.json", "opencode.jsonc"]) {
    const c = loose(readText(path.join(dir(), name))) ?? {};
    for (const [id, p] of Object.entries({ ...c.provider, ...c.providers })) { // "provider" and "options" are the older names
      const url = p?.settings?.baseURL ?? p?.options?.baseURL;
      if (here(url)) out[id] = url.replace(/\/+$/, "");
    }
  }
  return out;
}

/** Those that answer right now. Asking one that is switched off would cost minutes of waiting. */
export async function awake(models) {
  const up = await Promise.all(models.map((m) => fetch(`${m.local}/models`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)));
  return models.filter((_, i) => up[i]);
}
