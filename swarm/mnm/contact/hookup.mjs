// Puts MnM's prompt hook (mention.mjs) into Claude Code and Codex, and /mnm into Claude Code; takes them out again. Leaves every other hook alone.
import fs from "node:fs";
import path from "node:path";

/** Where the agents on this computer look for skills. Only those that are installed have the folder. */
export const AGENTS = [".claude", ".codex", ".gemini/config", ".gemini", ".cursor", ".config/opencode"];

/** Where each agent keeps its hooks, under the user's home. Only agents that are installed get one. */
const HOSTS = [{ dir: ".claude", file: "settings.json" }, { dir: ".codex", file: "hooks.json", note: "Codex asks to trust a new hook once: open codex and run /hooks." }];
const isOurs = (h) => typeof h?.command === "string" && h.command.includes("mention.mjs") && /mnm/i.test(h.command);
const SIGN = "<!-- mnm-swarm: written by MnM's setup -->";
export const COMMAND = `---
description: Bring in MnM, the team of AIs in T3 Code
---
${SIGN}
Load the mnm-swarm skill now and follow it. What the user wants from MnM: $ARGUMENTS
`;

const readJson = (file) => {
  if (!fs.existsSync(file)) return {};
  try { const o = JSON.parse(fs.readFileSync(file, "utf8")); return o && typeof o === "object" && !Array.isArray(o) ? o : null; } catch { return null; }
};

/** The settings without our hook. Groups that only held it go; everything else stays as it was. */
function without(o) {
  const ev = o.hooks?.UserPromptSubmit;
  if (!Array.isArray(ev)) return o;
  const kept = ev.map((g) => (Array.isArray(g?.hooks) ? { ...g, hooks: g.hooks.filter((h) => !isOurs(h)) } : g)).filter((g) => !Array.isArray(g?.hooks) || g.hooks.length);
  const hooks = { ...o.hooks, UserPromptSubmit: kept };
  if (!kept.length) delete hooks.UserPromptSubmit;
  const out = { ...o, hooks };
  if (!Object.keys(hooks).length) delete out.hooks;
  return out;
}

/** Writes only when something changes, so running setup again does nothing. A file that isn't JSON is left alone. */
function change(file, f) {
  const o = readJson(file);
  if (!o) return false;
  const next = f(o), before = JSON.stringify(o), after = JSON.stringify(next);
  if (before === after) return true;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.mnm-backup`);
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  return true;
}

/** Adds the hook that runs `script` (the installed mention.mjs) and the /mnm command. Returns notes for the user. */
export function hookUp(user, script) {
  const command = `node "${script.replace(/\\/g, "/")}"`, notes = [];
  for (const h of HOSTS.filter((x) => fs.existsSync(path.join(user, x.dir)))) {
    const file = path.join(user, h.dir, h.file);
    const ev = readJson(file)?.hooks?.UserPromptSubmit, mine = (Array.isArray(ev) ? ev : []).flatMap((g) => (Array.isArray(g?.hooks) ? g.hooks : [])).filter(isOurs);
    const had = mine.length === 1 && mine[0].command === command;
    const ok = had || change(file, (o) => {
      const clean = without(o), ev = clean.hooks?.UserPromptSubmit ?? [];
      return { ...clean, hooks: { ...clean.hooks, UserPromptSubmit: [...ev, { hooks: [{ type: "command", command, timeout: 10 }] }] } };
    });
    if (!ok) notes.push(`${file} isn't plain JSON, so MnM's hook wasn't added there.`);
    else if (!had && h.note) notes.push(h.note);
  }
  const claude = path.join(user, ".claude");
  if (fs.existsSync(claude)) {
    const file = path.join(claude, "commands/mnm.md"), now = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (now === null || (now.includes(SIGN) && now !== COMMAND)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, COMMAND); }
  }
  return notes;
}

/** Takes out what hookUp put in, and nothing else. */
export function unhook(user) {
  for (const h of HOSTS) {
    const file = path.join(user, h.dir, h.file);
    if (fs.existsSync(file)) change(file, without);
  }
  const file = path.join(user, ".claude/commands/mnm.md");
  try { if (fs.readFileSync(file, "utf8").includes(SIGN)) fs.rmSync(file); } catch {}
}
