// What a mod can't work without, or works better with: a key of the user, a command, an MCP server. Whether it is there, and how to get it.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { mnm } from "../basics/config.mjs";
import { askFor, given, has } from "../basics/mykeys.mjs";
import { mcps } from "../contact/mcps.mjs";
import { onPath } from "../models/direct.mjs";

const LOCAL = path.join(os.homedir(), ".local", "bin"); // where uv and pipx put commands, often not on the PATH of a program that started with the computer
const THERE = {
  key: has,
  cli: (name) => !!onPath(name) || ["", ".exe", ".cmd"].some((e) => fs.existsSync(path.join(LOCAL, name + e))),
  mcp: (name) => Object.values(mcps()).some((all) => all.some((s) => s.toLowerCase().includes(name.toLowerCase()))),
};
/** Each need of the mod, with `have`. */
export const needsOf = (mod) => (mod.needs ?? []).map((n) => ({ ...n, have: THERE[n.kind](n.name) }));
const missing = (mod) => needsOf(mod).filter((n) => !n.have && !n.optional);

const WORDS = { key: (n) => `your key ${n}: add it under ⋯ > Keys`, cli: (n) => `the command ${n}, which isn't on this computer`, mcp: (n) => `the MCP server ${n} in your agents` };
/** Why its commands can't run yet, in one line, or "". They never talk to an MCP server themselves, so that is only for agents. */
export const lacks = (mod) => { const m = missing(mod).filter((n) => n.kind !== "mcp"); return m.length ? `It needs ${m.map((n) => WORDS[n.kind](n.name)).join(", and ")}` : ""; };

/** The keys it said it needs, for its commands: { NAME: value }. No others, so what it gets is what the user was shown. */
export const keysFor = (mod) => given((mod.needs ?? []).filter((n) => n.kind === "key").map((n) => n.name));

/** Asks the user for the keys it can't do without. The panel shows a card for each. */
export function askKeys(mod) {
  const keys = missing(mod).filter((n) => n.kind === "key");
  for (const n of keys) askFor({ name: n.name, why: n.why, by: mod.name, ...(n.url && { url: n.url }) });
  return keys.length;
}

/** For an agent: what it needs, one line each, and what to do when it isn't there. `now`: say whether it is there. */
export const needLines = (mod, now = true) => (now ? needsOf(mod) : mod.needs ?? []).map((n) => {
  const what = { key: `the user's key ${n.name}`, cli: `the command ${n.name}`, mcp: `the MCP server ${n.name}` }[n.kind], from = n.url ? ` ${n.url}` : "";
  const use = n.kind === "key" ? ` Use it: \`${mnm()} keys run ${n.name} -- <command>\`.` : "";
  const get = n.kind === "key" ? `\`${mnm()} keys ask ${n.name} --why "<what for>"${n.url ? ` --url ${n.url}` : ""}\` asks the user. Never in the chat.` : `only with the user's yes${n.install ? `: \`${n.install}\`` : ""}.${from}`;
  return `${n.optional ? "Better with" : "Needs"} ${what} (${n.why}).${now ? (n.have ? ` It is there.${use}` : ` MISSING: ${get}`) : `${use} Missing: ${get}`}`;
});
