// The keys the user gave MnM for good, such as one for Hugging Face: what is there, saving and taking away one, asking the user for one, and running a command with some.
// The value is only in the vault (keys.mjs). Nobody gets it shown again: a command gets it in its environment, and it is taken out of what the command prints.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { home, mnm } from "./config.mjs";
import { readJson } from "./files.mjs";
import { deleteKey, savedKey, setKey } from "./keys.mjs";

const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status, advice: true }); };
const at = (...parts) => path.join(home(), ...parts);
const asksDir = () => at("key-asks"), notesFile = () => at("keys.json"), usedFile = (name) => at("vault", `${name}.used`);
const DAY = 86400000;
/** What a person calls a service, and what its own programs call the key. */
const KNOWN = { HF_TOKEN: /^(hf|hugging ?face)$/, OPENAI_API_KEY: /^open ?ai$/, ANTHROPIC_API_KEY: /^(anthropic|claude)$/, GEMINI_API_KEY: /^(gemini|google ai)$/, RUNPOD_API_KEY: /^run ?pod$/, WANDB_API_KEY: /^(wandb|weights (and|&) biases)$/, REPLICATE_API_TOKEN: /^replicate$/, GH_TOKEN: /^git ?hub$/, OPENROUTER_API_KEY: /^open ?router$/ };
/** Names that mean something to the computer or to MnM itself: a key called PATH would break every command it is given to. */
const TAKEN = /^(?:MNM|T3CODE|GIT|NODE|NPM|PYTHON|LD|DYLD|BASH|ZSH)_|^(?:PATH|PATHEXT|HOME|USER|USERNAME|USERPROFILE|SHELL|COMSPEC|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|APPDATA|LOCALAPPDATA|PWD|CI|LANG|ENV|IFS|PROMPT_COMMAND)$/;

/** "my hf key" is HF_TOKEN, "Shop login" is SHOP_LOGIN. */
export function nameOf(said) {
  const text = String(said ?? "").trim(), plain = text.toLowerCase().replace(/^(my|the)\s+/, "").replace(/\s+(api\s+)?(key|token|secret)$/, "").replace(/[\s_-]+/g, " ");
  const known = Object.keys(KNOWN).find((k) => KNOWN[k].test(plain));
  const name = known ?? text.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(name)) refuse("Give it a name of at least 2 letters, such as HF_TOKEN");
  if (TAKEN.test(name)) refuse(`${name} means something else on a computer already. Take another name`);
  return name;
}
const flat = (text, most) => String(text ?? "").replace(/[\p{Cc}\p{Cf}\u2028\u2029\s]+/gu, " ").trim().slice(0, most);
const page = (url) => { try { const u = new URL(String(url)); return u.protocol === "https:" && !u.username ? u.href.slice(0, 500) : ""; } catch { return ""; } };

function write(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
}
const notes = () => { const n = readJson(notesFile()); return n && typeof n === "object" && !Array.isArray(n) ? n : {}; };

/** [{ name, about, at, used, safe }], never a value. MnM's own, such as those of its bots, aren't in it. `safe`: the system encrypts it. */
export function keys() {
  const said = notes();
  return Object.entries(readJson(at("vault", "index.json")) ?? {}).filter(([name]) => !name.startsWith("MNM_")).sort(([a], [b]) => a.localeCompare(b)).map(([name, where]) => ({
    name, about: flat(said[name]?.about, 200), at: said[name]?.at ?? null, used: fs.statSync(usedFile(name), { throwIfNoEntry: false })?.mtime.toISOString() ?? null, safe: where !== "file" }));
}
/** Whether one of that name is saved. */
export const has = (name) => keys().some((k) => k.name === name);

/** Saves one for good; one of that name is replaced. Returns its name. */
export function keep({ name: said, value, about }) {
  const name = nameOf(said), key = typeof value === "string" ? value.trim() : "";
  if (!/^[\x20-\x7e]{6,8000}$/.test(key)) refuse("That doesn't look like a key: it has to be one line of at least 6 plain letters, digits and signs");
  const old = notes(), why = flat(about, 200) || flat(asks().find((a) => a.name === name)?.why, 200) || old[name]?.about || "";
  setKey(name, key);
  write(notesFile(), { ...old, [name]: { about: why, at: new Date().toISOString() } });
  drop(name);
  return name;
}

export function forget(name) {
  if (!has(name)) refuse("There is no key of that name", 404);
  deleteKey(name);
  fs.rmSync(usedFile(name), { force: true });
  const { [name]: gone, ...rest } = notes();
  write(notesFile(), rest);
}

// ---- asking the user. One small file for each question, so that two programs never write the same one.

const askFile = (name) => path.join(asksDir(), `${name}.json`);
/** What waits for the user, oldest first: [{ name, why, by, url, at, had }]. `had`: there is one of that name, which a new one replaces. */
export function asks(now = Date.now()) {
  let files = [];
  try { files = fs.readdirSync(asksDir()).filter((f) => f.endsWith(".json")); } catch {}
  const mine = keys();
  return files.map((f) => readJson(path.join(asksDir(), f))).filter((a) => a && typeof a.name === "string" && now - Date.parse(a.at) < DAY)
    .map((a) => ({ name: a.name, why: flat(a.why, 300), by: flat(a.by, 60), url: page(a.url), at: a.at, had: mine.some((k) => k.name === a.name) })).sort((a, b) => a.at.localeCompare(b.at));
}
/** Puts up the question. The panel shows it as a popup. Returns the name the key will have. */
export function askFor({ name: said, why, by = "Your agent", url }) {
  const name = nameOf(said);
  if (!flat(why, 300)) refuse("Say what the key is for: the user reads that before they give it");
  if (url && !page(url)) refuse("The page to get the key from has to be an https address");
  write(askFile(name), { name, why: flat(why, 300), by: flat(by, 60), url: page(url), at: new Date().toISOString() });
  return name;
}
/** Takes a question away: it was answered, or the user said no. */
export const drop = (name) => { if (/^[A-Z][A-Z0-9_]{1,63}$/.test(name)) fs.rmSync(askFile(name), { force: true }); };
/** Waits for the answer: "saved", "no", or "waiting" when the time is up. */
export async function answered(name, since, ms, every = 500) {
  for (const end = Date.now() + ms; ;) {
    if (Date.parse(notes()[name]?.at ?? 0) >= since) return "saved";
    if (!fs.existsSync(askFile(name))) return Date.parse(notes()[name]?.at ?? 0) >= since ? "saved" : "no";
    if (Date.now() >= end) return "waiting";
    await new Promise((r) => setTimeout(r, every));
  }
}
/** What changes when a key or a question does. Cheap enough to look at every second. */
export const print = () => ["keys.json", "key-asks", "vault/index.json"].map((f) => fs.statSync(at(f), { throwIfNoEntry: false })?.mtimeMs).join();

// ---- using them

/** Whether a mod or an agent may name a key like this. */
export const keyName = (name) => typeof name === "string" && (() => { try { return nameOf(name) === name && !name.startsWith("MNM_"); } catch { return false; } })();
/** Takes `values`, also as base64 and as in a web address, out of text that comes in pieces: { add(chunk), end() } give what may be printed. */
export function mask(values) {
  const all = [...new Set(values.flatMap((v) => [v, Buffer.from(v).toString("base64").replace(/=+$/, ""), encodeURIComponent(v)]))].sort((a, b) => b.length - a.length);
  const clean = (s) => all.reduce((t, v) => t.replaceAll(v, "[key]"), s), read = new StringDecoder("utf8");
  let rest = "";
  const add = (chunk) => {
    rest = clean(rest + read.write(chunk));
    // The end may be the start of a key whose other half is still to come.
    let hold = 0;
    for (const v of all) for (let n = Math.min(v.length - 1, rest.length); n > hold; n--) if (rest.endsWith(v.slice(0, n))) { hold = n; break; }
    const out = rest.slice(0, rest.length - hold);
    rest = rest.slice(rest.length - hold);
    return out;
  };
  return { add, end: () => { const out = clean(rest + read.end()); rest = ""; return out; } };
}

/** { NAME: value } of those that are there and can be opened. */
export function given(names) {
  const all = names.map((name) => [name, has(name) ? savedKey(name) : null]).filter(([, value]) => value);
  for (const [name] of all) try { fs.writeFileSync(usedFile(name), ""); } catch {} // only for "last used"
  return Object.fromEntries(all);
}

/** Takes them out of one whole text. */
export const masked = (text, values) => { if (!values.length) return text; const m = mask(values); return m.add(text) + m.end(); };

/** Runs a command that has these keys in its environment, each under its own name. Returns its exit code. */
export function runWith(names, command, { cwd = process.cwd(), out = (s) => process.stdout.write(s), err = (s) => process.stderr.write(s) } = {}) {
  const env = Object.fromEntries(names.map((name) => [name, savedKey(name) ?? refuse(has(name) ? `${name} is saved, but this system user can't open it` : `There is no key called ${name}`, 404)]));
  for (const name of names) try { fs.writeFileSync(usedFile(name), ""); } catch {} // only for "last used"
  return new Promise((done, no) => {
    const p = spawn(command, { cwd, shell: true, windowsHide: true, env: { ...process.env, ...env }, stdio: ["inherit", "pipe", "pipe"] });
    for (const [from, to] of [[p.stdout, out], [p.stderr, err]]) {
      const m = mask(Object.values(env));
      from.on("data", (b) => { const s = m.add(b); if (s) to(s); });
      from.on("end", () => { const s = m.end(); if (s) to(s); });
    }
    p.on("error", no);
    p.on("close", (code) => done(code ?? 1));
  });
}

/** What the team hears about them: the names and how to use one. */
export function keysNow() {
  try {
    const all = keys();
    return `${all.length ? `Saved: ${all.map((k) => k.name + (k.about ? ` (${flat(k.about, 80)})` : "")).join(", ")}. ` : ""}A command that needs a key gets it in its environment: \`${mnm()} keys run <NAME>[,<NAME>] -- <command>\`. Never print, write down or pass on a key. One is missing and the task can't do without it: \`${mnm()} keys ask <NAME> --why "<what for>"\` asks the user in a popup.`;
  } catch { return ""; }
}
