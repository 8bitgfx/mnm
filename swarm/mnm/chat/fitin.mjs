// Before MnM makes its place in a server, a small AI looks at how that one is laid out and says what it should be called, where it goes and how its tags look, so that
// it fits in. Code checks every word of it. Nothing that is there is ever changed, and without an AI the plain rules below do it.
import path from "node:path";
import { reviewer } from "../agents/approver.mjs";
import { loadConfig } from "../basics/config.mjs";
import { t3Async } from "../basics/t3.mjs";
import { askT3 } from "../models/ask.mjs";
import { put, quoted } from "../tasks/asking.mjs";
import { line } from "../tasks/task.mjs";

const TAGS = { open: ["Open", "🟢"], taken: ["Taken", "🔨"], handed: ["Handed in", "📬"], merged: ["Merged", "✅"], stopped: ["Stopped", "⛔"] };
const PICTURE = "\\p{Extended_Pictographic}(?:\\uFE0F|\\u200D\\p{Extended_Pictographic})*", STARTS = new RegExp(`^${PICTURE}([^\\p{L}\\p{N}]*)`, "u"), ONE = new RegExp(`^${PICTURE}$`, "u");

/** Without an AI: a picture in front when most channels have one, with the same sign after it, and the group whose name sounds like work. */
export function plainly(at, name) {
  const all = at.channels.filter((c) => c.kind !== "voice"), signs = all.map((c) => STARTS.exec(c.name)?.[1]).filter((x) => x !== undefined), styled = all.length > 1 && signs.length * 2 >= all.length;
  const most = signs.sort((a, b) => signs.filter((x) => x === b).length - signs.filter((x) => x === a).length)[0];
  return {
    name: styled ? `🤖${most}mnm-${name}` : `mnm-${name}`, about: "",
    group: at.groups.find((g) => /\b(work|projects?|dev|develop\w*|build\w*|code|team|arbeit|projekte?)\b/i.test(g.name))?.id ?? null,
    tags: Object.fromEntries(Object.entries(TAGS).map(([k, [n, e]]) => [k, { name: n, emoji: styled ? e : null }])),
  };
}

/** What of the AI's answer may be used. Everything else is as in `plain`. */
export function checked(out, at, plain) {
  const name = line(out?.name, 80).replace(/[@#:`]/g, "").replace(/\s+/g, "-"), taken = new Set(at.channels.map((c) => c.name.toLowerCase()));
  const tags = Object.keys(TAGS).map((k) => { const t = out?.tags?.[k]; return [k, { name: line(t?.name, 40), emoji: ONE.test(t?.emoji ?? "") ? t.emoji : null }]; }), names = new Set(tags.map(([, t]) => t.name.toLowerCase()));
  return {
    name: /mnm/i.test(name) && name.length <= 60 && !taken.has(name.toLowerCase()) ? name : plain.name,
    about: /https?:|[@<>`]|mnm:/i.test(out?.about ?? "") ? "" : line(out?.about, 200),
    group: at.groups.some((g) => g.id === out?.group) ? out.group : plain.group,
    tags: names.size === tags.length && tags.every(([, t]) => t.name && t.name.length <= 20 && !/[@<>`]/.test(t.name)) ? Object.fromEntries(tags) : plain.tags,
  };
}

const text = { type: "string" }, tag = { type: "object", additionalProperties: false, required: ["name", "emoji"], properties: { name: text, emoji: text } };
const SHAPE = {
  type: "object", additionalProperties: false, required: ["name", "about", "group", "tags"],
  properties: { name: text, about: text, group: text, tags: { type: "object", additionalProperties: false, required: Object.keys(TAGS), properties: Object.fromEntries(Object.keys(TAGS).map((k) => [k, tag])) } },
};
const show = (at) => at.groups.concat({ id: "", name: "(in no group)" }).map((g) => `${g.name}${g.id ? ` [id ${g.id}]` : ""}\n${at.channels.filter((c) => (c.group ?? "") === g.id).slice(0, 40).map((c) => `  ${c.kind}: ${c.name}${c.topic ? ` (${line(c.topic, 100)})` : ""}`).join("\n")}`).join("\n").slice(0, 12000);

/** { name, about, group, tags } for the place of this project, or null where the chat can't show what it looks like. Never throws. */
export async function fitIn(chat, { root, name = path.basename(root), t3 = t3Async, ask = askT3, pick = reviewer, config = loadConfig() }) {
  const at = await chat.layout?.().catch(() => null);
  if (!at) return null;
  const plain = plainly(at, name), slack = chat.chat === "slack";
  if (!at.channels.length) return plain;
  try {
    return checked(await put({ t3, ask, pick, config, timeout: 60000 }, root, "MnM: how its channel fits in", `MnM adds one ${slack ? "channel to a Slack workspace" : "forum to a Discord server"}, where the shared tasks of the project "${line(name, 60)}" are shown, one thread for each. It should look as if whoever designed the ${slack ? "workspace" : "server"} had made it. You only choose; nothing that is there is changed.

${quoted([["what is there now", show(at)]])}

Return:
- name: in the style of the other names: the same kind of picture, sign and capitals in front or between, or none when they have none. It has "mnm" in it, is unlike every other name, and is 30 characters at most.${slack ? " Slack takes only small letters, digits, - and _." : ""}
- about: one short sentence on what it is for, in the language people use there.
- group: the id of the group it fits in best${slack ? '. Slack has none, so ""' : ', or "" when none fits'}.
- tags: for a task that is open, taken (somebody works on it), handed (finished, being checked), merged (done and in the project) and stopped: a name of 1 to 2 words in that language, 20 characters at most, and one emoji, or "" when pictures aren't their style.`, SHAPE), at, plain);
  } catch { return plain; }
}
