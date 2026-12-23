// Models on the user's own computer or network, as they set them up in OpenCode. Free and private, but often small and often
// switched off. One gets a role's work only where the user named it; the Explainer takes any that is on.
import os from "node:os";
import path from "node:path";
import { parseJson, readText } from "../basics/files.mjs";

const dir = () => path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config"), "opencode");
/** OpenCode reads comments and a comma too many. An address such as http:// is no comment. */
const loose = (text) => parseJson(text) ?? parseJson(text.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"));
const PRIVATE = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[\w-]+\.local)$/i;
const here = (url) => { try { return PRIVATE.test(new URL(url).hostname); } catch { return false; } };
/** OpenCode finds these by itself, so they need not be in its settings. */
const KNOWN = { ollama: "http://127.0.0.1:11434/v1", lmstudio: "http://127.0.0.1:1234/v1", vllm: "http://127.0.0.1:8000/v1" };

/** The address of each of OpenCode's providers that runs here: { llamacpp: "http://127.0.0.1:8088/v1", ollama: ... }. */
export function localProviders() {
  const out = { ...KNOWN };
  for (const name of ["opencode.json", "opencode.jsonc"]) {
    const c = loose(readText(path.join(dir(), name))) ?? {};
    for (const [id, p] of Object.entries({ ...c.provider, ...c.providers })) { // "provider" and "options" are the older names
      const url = p?.settings?.baseURL ?? p?.options?.baseURL;
      if (here(url)) out[id] = url.replace(/\/+$/, "");
      else if (url) delete out[id];
    }
  }
  return out;
}

/** These models without the local ones that don't answer right now. Asking one that is switched off would cost minutes. */
export async function awake(models) {
  const up = new Map();
  const on = (url) => up.get(url) ?? up.set(url, fetch(`${url}/models`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false)).get(url);
  const yes = await Promise.all(models.map((m) => !m.local || on(m.local)));
  return models.filter((_, i) => yes[i]);
}
