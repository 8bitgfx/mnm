// Reads the mod.json of a folder and says in plain words what is wrong with it.
import fs from "node:fs";
import path from "node:path";
import { parseJson, readText } from "../basics/files.mjs";
import { keyName } from "../basics/mykeys.mjs";
import { filesOf, refuse } from "./tree.mjs";

export const ID = /^[a-z0-9][a-z0-9-]{1,40}$/;
const RESERVED = /^(?:con|prn|aux|nul|com\d|lpt\d)$/; // Windows can't have a folder of that name
const MAX_SCREEN = 2 * 1024 * 1024, MAX_ICON = 10 * 1024;
/** In a command: a path that leads out of the mod's folder, where a file could change without the user's yes. */
const OUTSIDE = /(?:^|[\s"'=;&|(])(?:~[\\/]|[A-Za-z]:[\\/]|\/[\w.-]+\/)|(?:^|[\s"'=;&|(\\/])\.\.(?:[\s"'\\/]|$)/;

const isObject = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
function line(value, name, most) {
  if (typeof value !== "string" || !value.trim()) refuse(`mod.json: ${name} must be text`);
  if (value.length > most || /[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value)) refuse(`mod.json: ${name} must be one line of at most ${most} characters`);
  return value.trim();
}
function command(value, name) {
  const run = line(value, name, 500);
  if (OUTSIDE.test(run)) refuse(`mod.json: ${name} leads out of the mod's folder. Use paths inside it`);
  return run;
}
/** A path inside the folder, as "a/b". */
function inside(value, name) {
  const parts = line(value, name, 200).replace(/^\.[\\/]/, "").replace(/[\\/]$/, "").split(/[\\/]/);
  if (parts.some((p) => ["", ".", ".."].includes(p) || p.includes(":"))) refuse(`mod.json: ${name} must be a path inside the mod's folder`);
  return parts.join("/");
}

const KINDS = ["key", "cli", "mcp"];
/** What it needs from the user or the computer: { kind, name, why, url?, install?, optional? } each. */
function needs(all) {
  if (!Array.isArray(all) || all.length > 6) refuse("mod.json: needs must be a list of at most 6");
  return all.map((n) => {
    const kinds = isObject(n) ? KINDS.filter((k) => n[k] !== undefined) : [], [kind] = kinds, name = n?.[kind];
    if (kinds.length !== 1) refuse('mod.json: each of needs must have one of "key", "cli" or "mcp"');
    if (kind === "key" ? !keyName(name) : typeof name !== "string" || !/^[A-Za-z0-9][\w.-]{0,59}$/.test(name)) refuse(`mod.json: needs.${kind} must be ${kind === "key" ? "the name of a key, such as HF_TOKEN" : "a plain name"}`);
    if (n.url !== undefined && !/^https:\/\/[^\s"'`<>\\]+$/.test(n.url)) refuse("mod.json: the url of a need must be an https address");
    if (n.optional !== undefined && typeof n.optional !== "boolean") refuse("mod.json: optional must be true or false");
    return { kind, name, why: line(n.why, "the why of a need", 160), ...(n.url && { url: line(n.url, "the url of a need", 300) }), ...(n.install !== undefined && kind !== "key" && { install: line(n.install, "the install of a need", 300) }), ...(n.optional && { optional: true }) };
  });
}

const some = (value, name, most) => (value === undefined ? [] : Array.isArray(value) && value.length <= most ? value : refuse(`mod.json: ${name} must be a list of at most ${most}`));
const RULES = 3 * 1024;
/** What it brings to MnM's team on a job of its field: { signs, experts, rules?, checks }. */
function team(t, dir, files) {
  if (!isObject(t)) refuse('mod.json: team must be { "signs", "experts", "rules", "checks" }');
  const signs = [...new Set(some(t.signs, "team.signs", 40).map((s) => line(s, "each of team.signs", 60)))];
  if (signs.length < 3) refuse("mod.json: team.signs must be 3 to 40 words or phrases");
  const odd = signs.find((s) => s !== s.toLowerCase() || s.length < 2 || !/\p{L}/u.test(s));
  if (odd) refuse(`mod.json: each of team.signs must be a word or phrase in small letters, and "${odd}" isn't`);
  const experts = some(t.experts, "team.experts", 3).map((e) => ({ field: line(e?.field, "the field of an expert", 60), eyes: line(e?.eyes, "the eyes of an expert", 240) })), checks = [];
  for (const c of some(t.checks, "team.checks", 3)) {
    if (!isObject(c) || typeof c.id !== "string" || !ID.test(c.id) || checks.some((b) => b.id === c.id)) refuse("mod.json: each of team.checks needs an id of its own, in small letters");
    checks.push({ id: c.id, why: line(c.why, "the why of a check", 200), run: command(c.run, "the run of a check") });
  }
  const rules = t.rules === undefined ? undefined : inside(t.rules, "team.rules");
  if (rules !== undefined) {
    if (!/\.md$/i.test(rules) || !files.includes(rules)) refuse(`mod.json: team.rules must be an .md file in the mod, and ${rules} isn't one`);
    if (fs.statSync(path.join(dir, rules)).size > RULES) refuse("The file of team.rules can be 3 KB");
    if (!readText(path.join(dir, rules)).trim()) refuse("The file of team.rules is empty");
  }
  if (!experts.length && !checks.length && !rules) refuse("mod.json: team needs experts, rules or checks beside its signs");
  return { signs, experts, ...(rules && { rules }), checks };
}

/** What a mod.json says, checked against the `files` that are there. Throws with one plain sentence. */
export function check(json, dir, files) {
  if (!isObject(json)) refuse("mod.json must be a JSON object");
  if (typeof json.id !== "string" || !ID.test(json.id) || RESERVED.test(json.id)) refuse('mod.json: id must be 2 to 41 small letters, digits or "-", such as "colab-gpu"');
  const mod = { id: json.id, name: line(json.name, "name", 60), about: line(json.about, "about", 200), version: line(json.version, "version", 40), actions: [], ...(json.needs !== undefined && { needs: needs(json.needs) }) };
  if (json.watch !== undefined) {
    if (!isObject(json.watch)) refuse('mod.json: watch must be { "run", "every" }');
    const every = json.watch.every ?? 300;
    if (typeof every !== "number" || !(every >= 15 && every <= 86400)) refuse("mod.json: watch.every must be seconds, from 15 to 86400");
    mod.watch = { run: command(json.watch.run, "watch.run"), every };
  }
  if (json.panel !== undefined) {
    mod.panel = inside(json.panel, "panel");
    if (!/\.html?$/i.test(mod.panel) || !files.includes(mod.panel)) refuse(`mod.json: panel must be an HTML file in the mod, and ${mod.panel} isn't one`);
    if (fs.statSync(path.join(dir, mod.panel)).size > MAX_SCREEN) refuse("The panel file can be 2 MB");
    if (json.app !== undefined && typeof json.app !== "boolean") refuse("mod.json: app must be true or false");
    if (json.app) mod.app = true; // its screen fills MnM's and brings its own buttons
  }
  if (json.icon !== undefined) {
    mod.icon = inside(json.icon, "icon");
    if (!/\.svg$/i.test(mod.icon) || !files.includes(mod.icon)) refuse(`mod.json: icon must be an SVG file in the mod, and ${mod.icon} isn't one`);
    if (fs.statSync(path.join(dir, mod.icon)).size > MAX_ICON) refuse("The icon can be 10 KB");
    if (!/^\s*<svg[\s>]/i.test(readText(path.join(dir, mod.icon)))) refuse(`${mod.icon} must begin with <svg`);
  }
  if (json.skill !== undefined) {
    mod.skill = inside(json.skill, "skill");
    if (!files.includes(`${mod.skill}/SKILL.md`)) refuse(`mod.json: skill must be a folder with a SKILL.md, and ${mod.skill} has none`);
    const head = /^---\r?\n([^]*?)\r?\n---/.exec(readText(path.join(dir, mod.skill, "SKILL.md")))?.[1] ?? "";
    if (!/^name:/m.test(head) || !/^description:/m.test(head)) refuse("SKILL.md must begin with ---, a name:, a description: and ---");
  }
  if (json.actions !== undefined) {
    if (!Array.isArray(json.actions) || json.actions.length > 12) refuse("mod.json: actions must be a list of at most 12");
    for (const a of json.actions) {
      if (!isObject(a) || typeof a.id !== "string" || !ID.test(a.id) || mod.actions.some((b) => b.id === a.id)) refuse("mod.json: every action needs an id of its own, in small letters");
      mod.actions.push({ id: a.id, label: line(a.label, "an action's label", 40), run: command(a.run, "an action's run"), ...(a.confirm !== undefined && { confirm: line(a.confirm, "an action's confirm", 200) }) });
    }
  }
  if (json.team !== undefined) mod.team = team(json.team, dir, files);
  if (!mod.watch && !mod.panel && !mod.skill && !mod.actions.length && !mod.team) refuse("mod.json: a mod needs at least one of watch, panel, skill, actions or team");
  return mod;
}

/** A mod and its files. `o` is for `filesOf`. */
export function readMod(dir, o) {
  const files = filesOf(dir, o);
  if (!files.includes("mod.json")) refuse(`There is no mod.json in ${dir}`);
  const json = parseJson(readText(path.join(dir, "mod.json")).replace(/^\uFEFF/, ""));
  if (json === null) refuse("mod.json is not valid JSON");
  return { mod: check(json, dir, files), files };
}

/** Its icon as text, or nothing. The panel only ever shows it as a picture, where no script in it runs. */
export const iconOf = (mod, dir) => { try { return mod?.icon ? { icon: readText(path.join(dir, mod.icon)) } : {}; } catch { return {}; } };

/** Every command it would ever run. */
export const runsOf = (mod) => [...(mod.watch ? [mod.watch.run] : []), ...mod.actions.map((a) => a.run), ...(mod.team?.checks ?? []).map((c) => c.run)];
