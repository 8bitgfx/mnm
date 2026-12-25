// Finds a mod where it is offered: a folder, or a git repo, which may hold several of them.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJson } from "../basics/files.mjs";
import { linesOf, reason, run as git } from "../tasks/gitrun.mjs";
import { scratch } from "../checks/underway.mjs";
import { refuse } from "./tree.mjs";

const isLink = (from) => /^[a-z][a-z0-9+.-]*::?\/\//i.test(from) || /^[\w.-]+@[\w.-]+:/.test(from) || /^\w{2,}::/.test(from);
const FINE = /^(?:https:\/\/|ssh:\/\/(?!-)|git@(?!-)[\w.-]+:)[^\s\p{Cc}]+$/iu;

/** The folders with a mod.json: this one, or those at most 3 below it. */
export function modsIn(top, deep = 3) {
  if (fs.existsSync(path.join(top, "mod.json"))) return [top];
  if (!deep) return [];
  return fs.readdirSync(top, { withFileTypes: true }).filter((f) => f.isDirectory() && !f.name.startsWith(".") && f.name !== "node_modules").flatMap((f) => modsIn(path.join(top, f.name), deep - 1));
}

function pick(top, id, from) {
  const all = modsIn(top).map((dir) => { const json = readJson(path.join(dir, "mod.json")); return { dir, id: String(json?.id ?? path.basename(dir)), about: String(json?.about ?? "").slice(0, 100) }; });
  if (!all.length) refuse(`There is no mod in ${from}: no folder with a mod.json, at most 3 deep`);
  const found = id ? all.find((m) => m.id === id) : all.length === 1 ? all[0] : null;
  if (!found) refuse(`${id ? `There is no mod "${id}" in ${from}. There is` : `${from} has several mods. Say which`}: ${all.slice(0, 30).map((m) => (id ? m.id : `${m.id} (${m.about})`)).join(", ")}`);
  return found.dir;
}

/** Hands `use` the newest files of a git repo and their commit. They are only there until `use` is done. */
export async function cloned(from, use, { timeout = 90000, branch } = {}) {
  if (from.startsWith("-") || !FINE.test(from)) refuse("Only git links that start with https://, ssh:// or git@ are taken");
  if (/^https:\/\/[^/]*@/i.test(from)) refuse("Take the name or password out of the link. Git uses the ones you saved");
  const { dir, done } = scratch("mnm-mod-");
  try {
    const env = { GIT_DIR: undefined, GIT_WORK_TREE: undefined, GIT_INDEX_FILE: undefined, GIT_ALLOW_PROTOCOL: process.env.GIT_ALLOW_PROTOCOL ?? "https:ssh" };
    // Its files come exactly as they are: no line ends changed, and no hook or template of anybody's runs.
    const flags = [`core.hooksPath=${os.devNull}`, "core.autocrlf=false", "core.longpaths=true"].flatMap((c) => ["-c", c]);
    const got = await git(dir, [...flags, "clone", "--quiet", "--depth", "1", "--single-branch", ...(branch ? ["--branch", branch] : []), "--no-tags", "--no-recurse-submodules", "--template=", "--", from, "repo"], { net: true, timeout, env });
    if (got.code !== 0) refuse(`Couldn't get ${from}: ${reason(got)}`, 502);
    const top = path.join(dir, "repo"), commit = linesOf(await git(top, ["rev-parse", "HEAD"], { env }))[0];
    return await use(top, commit);
  } finally { try { done(); } catch {} }
}

/** Hands `use` the folder of the mod, with { from, commit? }. */
export async function withSource(from, id, use) {
  if (typeof from !== "string" || !from.trim() || from.length > 1000) refuse("Name a folder or a git link");
  from = from.trim();
  if (from.startsWith("-")) refuse("A folder or link can't start with -");
  if (!isLink(from)) {
    const top = path.resolve(from);
    if (!fs.lstatSync(top, { throwIfNoEntry: false })?.isDirectory()) refuse(`There is no folder ${top}`);
    return use(pick(top, id, top), { from: top });
  }
  return cloned(from, (top, commit) => use(pick(top, id, from), { from, commit }));
}
