// The skill a mod brings, in the skills folder of every agent on this computer, as mnm-mod-<id>. Only folders that hold our mark are ever touched.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readText } from "../basics/files.mjs";
import { mnm } from "../basics/config.mjs";
import { AGENTS } from "../contact/hookup.mjs";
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

/** Puts it there, in place of an older one. `dir`: the installed mod, `files`: all of them. */
export function putSkill({ mod, files, dir }, user = os.homedir()) {
  dropSkills(mod.id, user);
  if (!mod.skill) return;
  const from = path.join(dir, mod.skill), mine = files.filter((f) => f.startsWith(`${mod.skill}/`)).map((f) => f.slice(mod.skill.length + 1));
  for (const at of spots(user)) {
    const to = path.join(at, NAME + mod.id);
    if (fs.lstatSync(to, { throwIfNoEntry: false })) continue; // somebody else's
    copy(from, to, mine);
    // Some agents want the name in the file to be that of the folder.
    fs.writeFileSync(path.join(to, "SKILL.md"), readText(path.join(from, "SKILL.md")).replace(/^name:.*$/m, `name: ${NAME}${mod.id}`).trimEnd() + (mod.watch ? `\n\nWhat the mod sees now, with its numbers: \`${mnm()} mods show ${mod.id}\`. Begin with it when your task touches this: the user then sees the mod's screen in MnM while you work.\n` : "\n"));
    fs.writeFileSync(path.join(to, MARK), "Put here by a mod of MnM. It goes when the mod is turned off or removed.\n");
  }
}
