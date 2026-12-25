// Mods, without the drawing: what the server says about them, mended; which wait for the user; and the page a mod's own screen lives in.
import { bag, bags, str, trimmed } from "./tidy";
import type { Mod, ModNeed, ModShelf, ModStatus } from "./types";

const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x) => typeof x === "string" && !!x.trim()) : []) as string[];

function statusOf(v: unknown): ModStatus | null {
  const s = bag(v);
  if (!s) return null;
  const at = typeof s.at === "number" ? new Date(s.at) : new Date(str(s.at) || NaN);
  return {
    level: s.level === "ok" || s.level === "warn" ? s.level : "bad",
    text: trimmed(s.text),
    at: Number.isNaN(at.getTime()) ? "" : at.toISOString(),
    data: s.data ?? null,
  };
}

const iconIn = (v: unknown) => (/^\s*<svg[\s>]/i.test(str(v)) && str(v).length < 12000 ? { icon: str(v) } : {});
const https = (v: unknown) => (/^https:\/\//.test(str(v)) ? str(v) : "");
const needsIn = (v: unknown): ModNeed[] =>
  bags(v).flatMap((n) => {
    const kind = n.kind === "key" || n.kind === "cli" || n.kind === "mcp" ? n.kind : null, name = str(n.name);
    return kind && name ? [{ kind, name, why: trimmed(n.why), url: https(n.url), install: trimmed(n.install), optional: n.optional === true, have: n.have === true }] : [];
  });
/** What it can't do without and isn't there. */
export const missing = (needs: ReadonlyArray<ModNeed>) => needs.filter((n) => !n.have && !n.optional);

export function tidyMods(raw: unknown): Mod[] {
  return bags(bag(raw)?.mods).flatMap((m): Mod[] => {
    const id = str(m.id);
    if (!id) return [];
    const update = bag(m.update), ask = bag(m.ask);
    return [{
      id,
      name: trimmed(m.name) || id,
      about: trimmed(m.about),
      version: str(m.version),
      state: m.state === "on" || m.state === "off" ? m.state : "waiting",
      changed: m.changed === true,
      hash: str(m.hash),
      from: trimmed(m.from),
      runs: texts(m.runs),
      panel: m.panel === true,
      ...(m.app === true && { app: true }),
      ...iconIn(m.icon),
      skill: m.skill === true,
      ...(m.team === true && { team: true }),
      actions: bags(m.actions).flatMap((a) => (str(a.id) ? [{ id: str(a.id), label: trimmed(a.label) || str(a.id), confirm: trimmed(a.confirm) }] : [])),
      needs: needsIn(m.needs),
      status: statusOf(m.status),
      ask: ask && trimmed(ask.why) ? { why: trimmed(ask.why), by: trimmed(ask.by) || "Your agent", at: str(ask.at) } : null,
      official: m.official === true,
      used: Object.fromEntries(Object.entries(bag(m.used) ?? {}).filter((x): x is [string, string] => typeof x[1] === "string")),
      update: update ? { version: str(update.version), hash: str(update.hash), from: trimmed(update.from), runs: texts(update.runs), needs: needsIn(update.needs) } : null,
    }];
  });
}

export function tidyLibrary(raw: unknown): ModShelf {
  const all = bag(raw);
  return {
    why: trimmed(all?.why),
    mods: bags(all?.mods).flatMap((m) => {
      const id = str(m.id), have = m.have === "yes" || m.have === "older" || m.have === "other" ? m.have : "no";
      return id ? [{ id, name: trimmed(m.name) || id, about: trimmed(m.about), version: str(m.version), runs: texts(m.runs), needs: needsIn(m.needs), hash: str(m.hash), panel: m.panel === true, ...iconIn(m.icon), skill: m.skill === true, ...(m.team === true && { team: true }), have }] : [];
    }),
  };
}

/** Something about it needs the user's click: it is new, its files changed, or there is a newer one. */
export const needsYou = (m: Mod) => m.state === "waiting" || m.update !== null;
export const modsWaiting = (mods: ReadonlyArray<Mod> | null) => (mods ?? []).filter(needsYou).length;

const HOUR = 3600000;
/** The mods whose screens belong beside this job: those it used, and what an agent in a chat used in the last hour. The latest first. */
export function inUse(mods: ReadonlyArray<Mod> | null, run: string | null, now: number): Mod[] {
  const at = (m: Mod) => {
    const chat = Date.parse(m.used.chat ?? "") || 0;
    return Math.max(run ? Date.parse(m.used[run] ?? "") || 0 : 0, now - chat < HOUR ? chat : 0);
  };
  return (mods ?? []).filter((m) => m.state === "on" && at(m) > 0).sort((a, b) => at(b) - at(a));
}

/** The dot and the words beside it. */
export function standOf(m: Mod): { tone: "ok" | "warn" | "bad" | "off"; text: string } {
  if (m.state === "off") return { tone: "off", text: "Off" };
  if (m.state === "waiting") return { tone: "warn", text: "Waits for you" };
  if (!m.status) return { tone: "ok", text: "On" };
  return { tone: m.status.level, text: m.status.text || { ok: "All good", warn: "Needs a look", bad: "Something is wrong" }[m.status.level] };
}

/** `runs` holds the watch's command and one for each action, so one more than the actions means that it watches something. */
export const canCheck = (m: Mod) => m.state === "on" && (m.status !== null || m.runs.length > m.actions.length);

/** A command as it really is: signs that nobody sees, or that turn the text around, are written out, so none can hide what will run. */
export const plainCommand = (cmd: string) =>
  cmd.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, (c) => (c === "\n" ? "\n" : `\\u{${c.codePointAt(0)!.toString(16)}}`));

// ---- its own screen

export type Theme = "dark" | "light";
export const LOWEST = 60, HIGHEST = 6000, FIRST = 220;

/** Nothing from the network, in or out. T3 Code's own rules for its window are wider, and a frame only ever gets stricter. */
const RULES = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";
const HEAD = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${RULES}">`;
const quoted = (html: string) => html.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
const painted = `addEventListener("message",(e)=>{if(e.source===parent&&e.data?.type==="mnm-state")document.documentElement.style.colorScheme=e.data.theme})`;

/** The rules have no word that browsers follow for calls between browsers, so those are taken away first. A page that is out to get around this still can, with a frame of its own. */
const calls = `delete self.RTCPeerConnection;delete self.webkitRTCPeerConnection`;
/** A frame that isn't laid out yet measures nothing, so a mod's screen hears the same again once it has another width, and says its height anew. */
const again = `{let last,wide=innerWidth;addEventListener("message",(e)=>{if(e.source===parent&&e.data?.type==="mnm-state")last=e.data});addEventListener("resize",()=>{if(innerWidth===wide)return;wide=innerWidth;if(last)dispatchEvent(new MessageEvent("message",{data:last,source:parent}))})}`;

/**
 * The page is a frame in a frame. The rules of a page don't stop it from leaving for another address, with what it knows in that address;
 * the rules of the page around it do. That one only hands messages on, between the mod's screen and the panel.
 */
export function screenDoc(html: string, theme: Theme): string {
  const inside = `${HEAD}<style>:root{color-scheme:${theme}}body{margin:12px 16px;font:15px/1.45 system-ui,sans-serif;overflow-wrap:anywhere}</style><script>${calls};${painted};${again}</script>${html}`;
  return `${HEAD}<style>:root{color-scheme:${theme}}html,body{height:100%;margin:0;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style><script>${painted}
addEventListener("message",(e)=>{const f=document.querySelector("iframe")?.contentWindow;if(!f)return;if(e.source===f)parent.postMessage(e.data,"*");else if(e.source===parent)f.postMessage(e.data,"*")})</script><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" title="Screen" srcdoc="${quoted(inside)}"></iframe>`;
}

export type Heard = { readonly type: "ready" } | { readonly type: "act"; readonly action: string } | { readonly type: "height"; readonly px: number };

/** What a mod's screen may say. Anything else, and an action the mod doesn't have, is nothing. */
export function heard(data: unknown, actions: Mod["actions"]): Heard | null {
  const d = bag(data);
  if (d?.type === "mnm-ready") return { type: "ready" };
  if (d?.type === "mnm-act") return actions.some((a) => a.id === d.action) ? { type: "act", action: d.action as string } : null;
  if (d?.type === "mnm-height" && typeof d.px === "number" && Number.isFinite(d.px)) return { type: "height", px: Math.min(HIGHEST, Math.max(LOWEST, Math.ceil(d.px))) };
  return null;
}
