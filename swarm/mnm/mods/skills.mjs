// The skill a mod brings, in the skills folder of every agent on this computer, as mnm-mod-<id>. Only folders that hold our mark are ever touched.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readText } from "../basics/files.mjs";
import { mnm } from "../basics/config.mjs";
import { AGENTS } from "../contact/hookup.mjs";
import { needLines } from "./needs.mjs";
import { copy, gone } from "./tree.mjs";

const NAME = "mnm-mod-", MARK = ".mnm-mod";
const spots = (user) => AGENTS.filter((a) => fs.existsSync(path.join(user, a))).map((a) => path.join(user, a, "skills"));
const ours = (at) => fs.lstatSync(at, { throwIfNoEntry: false })?.isDirectory() && fs.existsSync(path.join(at, MARK));

/** Takes the skill of this mod away, or of all of them. */
export function dropSkills(id, user = os.homedir()) {
  for (const at of spots(user)) {
    const names = id ? [NAME + id] : fs.existsSync(at) ? fs.readdirSync(at).filter((n) => n.startsWith(NAME)) : [];
    for (const n of names) if (ours(path.join(at, n))) gone(path.join(at, n));
  }
}

/** The skill of a mod that brings none: without it the user's agents wouldn't know of the mod. */
const own = ({ id, name, about }) => `---\nname: ${NAME}${id}\ndescription: ${JSON.stringify(`${name}, a tool on this computer. ${about} Use when your task touches this.`)}\n---\n# ${name}\n\n${about}`;

/** What every mod can do for an agent. */
const ways = (mod, { id, watch, actions } = mod) => [
  watch && `What it sees now, with its numbers: \`${mnm()} mods show ${id}\`. Begin with it when your task touches this: the user then sees its screen in MnM while you work.`,
  watch && `To hear when something is so, instead of looking again and again, run in the background: \`${mnm()} mods wait ${id} "<field><sign><value>"\`, with a field that \`mods show\` prints, such as "level!=ok".`,
  ...actions.map((a) => (a.confirm ? `"${a.label}": only the user presses it, in the MnM panel.` : `"${a.label}": \`${mnm()} mods act ${id} ${a.id}\``)),
  ...needLines(mod, false),
].filter(Boolean).map((l) => `\n\n${l}`).join("");

/** Puts it there, in place of an older one. `dir`: the installed mod, `files`: all of them. */
export function putSkill({ mod, files, dir }, user = os.homedir()) {
  dropSkills(mod.id, user);
  if (!mod.skill && !mod.watch && !mod.actions.length) return;
  const from = mod.skill && path.join(dir, mod.skill), mine = !from ? [] : files.filter((f) => f.startsWith(`${mod.skill}/`)).map((f) => f.slice(mod.skill.length + 1));
  for (const at of spots(user)) {
    const to = path.join(at, NAME + mod.id);
    if (fs.lstatSync(to, { throwIfNoEntry: false })) continue; // somebody else's
    copy(from, to, mine);
    fs.mkdirSync(to, { recursive: true });
    // Some agents want the name in the file to be that of the folder.
    const text = from ? readText(path.join(from, "SKILL.md")).replace(/^name:.*$/m, `name: ${NAME}${mod.id}`) : own(mod);
    fs.writeFileSync(path.join(to, "SKILL.md"), `${text.trimEnd()}${ways(mod)}\n`);
    fs.writeFileSync(path.join(to, MARK), "Put here by a mod of MnM. It goes when the mod is turned off or removed.\n");
  }
}
