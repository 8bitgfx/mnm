// Keys in MnM's vault, which the operating system encrypts (vault.py): put one in, get it out, take it away. A key goes in through stdin, never as an argument others can see.
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { home } from "./config.mjs";
import { readJson } from "./files.mjs";

function vault(args, input) {
  const file = fileURLToPath(new URL("./vault.py", import.meta.url));
  const run = (python) => execFileSync(python, [file, ...args], {
    encoding: "utf8", windowsHide: true, input: input ?? "", stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, MNM_CONFIG: path.join(home(), "config.json") },
  });
  try { return run("python"); } catch (e) {
    if (e.code !== "ENOENT") throw e;
    return run("python3"); // what it is called on a Mac
  }
}

/** Whether there is a key, without opening it. */
export const hasKey = (name) => !!process.env[name] || !!readJson(path.join(home(), "vault", "index.json"))?.[name];

/** A key from the environment, or from the vault. */
export const vaultKey = (name) => process.env[name] || savedKey(name);
/** A key from the vault alone: what the user saved, whatever this program was started with. */
export function savedKey(name) {
  if (!readJson(path.join(home(), "vault", "index.json"))?.[name]) return null;
  try { return vault(["get", name]).trim() || null; } catch { return null; }
}

/** The error never carries what the program said: that could hold the key. */
export function setKey(name, value) {
  try { vault(["set", name], value); } catch { throw new Error("The key could not be saved. MnM's vault needs Python 3"); }
}

export function deleteKey(name) {
  if (!readJson(path.join(home(), "vault", "index.json"))?.[name]) return;
  try { vault(["delete", name]); } catch { throw new Error("The key could not be taken out of MnM's vault, which needs Python 3"); }
}
