import { tidyEntries } from "./shelf";
import { tidySpend } from "./tidy";
import type { Chats, ContextResponse, FirstRun, Keyring, ModelsResponse, Reports, Rule, RunOptions, RunSummary, ShareRow, Sharing, SwarmConfig, SwarmEvent, UpdateState } from "./types";

export const DEFAULT_BASE = "http://127.0.0.1:47821";

export class ApiError extends Error {
  readonly status: number;
  /** The message already says what the user can do. */
  readonly advice: boolean;
  constructor(status: number, message: string, advice = false) {
    super(message);
    this.status = status;
    this.advice = advice;
  }
}

async function call<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  const method = init?.method ?? "GET";
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: method === "GET" ? {} : { "Content-Type": "application/json", "X-MnM": "1" },
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg =
      data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new ApiError(res.status, msg, !!data && (data as { advice?: unknown }).advice === true);
  }
  return data as T;
}

const enc = encodeURIComponent;
const json = (body: unknown) => ({ body: JSON.stringify(body) });
/** Changes a mod. The answer holds the whole list as it is now. */
const mod = <T extends object = object>(base: string, what: string, body: object) => call<T & { mods: unknown }>(base, `/api/mods/${what}`, { method: "POST", ...json(body) });

export const api = {
  health: (base: string) =>
    // v=2: this panel puts a waiting one in place by itself, so `news` needn't ask for a restart.
    call<{ version?: string; news?: string | null; waiting?: boolean; workflows?: boolean | null }>(base, "/api/health?v=2"),
  runs: (base: string) => call<RunSummary[]>(base, "/api/runs"),
  run: (base: string, id: string) =>
    call<{ id: string; events: SwarmEvent[] }>(base, `/api/runs/${enc(id)}`),
  models: (base: string) => call<ModelsResponse>(base, "/api/models"),
  refreshScores: (base: string) => call<ModelsResponse>(base, "/api/models/refresh", { method: "POST", ...json({}) }),
  context: (base: string) => call<ContextResponse>(base, "/api/context"),
  config: (base: string) => call<SwarmConfig>(base, "/api/config"),
  saveConfig: (base: string, partial: unknown) =>
    call<SwarmConfig>(base, "/api/config", { method: "PUT", ...json(partial) }),
  update: (base: string) => call<UpdateState>(base, "/api/update"),
  checkUpdate: (base: string) => call<UpdateState>(base, "/api/update/check", { method: "POST", ...json({}) }),
  showUpdate: (base: string) => call<{ shown: boolean }>(base, "/api/update/show", { method: "POST", ...json({}) }),
  updateNow: (base: string) => call<UpdateState>(base, "/api/update", { method: "POST", ...json({}) }),
  reports: (base: string) => call<Reports>(base, "/api/improve"),
  feedback: (base: string, text: string, wish: boolean, project: string | null) =>
    call<Reports>(base, "/api/improve", { method: "POST", ...json({ text, wish, project }) }),
  sendReport: (base: string, id: string, print: string) =>
    call<Reports>(base, "/api/improve/send", { method: "POST", ...json({ id, print }) }),
  fixReport: (base: string, id: string) =>
    call<Reports>(base, "/api/improve/fix", { method: "POST", ...json({ id }) }),
  dropReport: (base: string, id: string) =>
    call<Reports>(base, "/api/improve/drop", { method: "POST", ...json({ id }) }),
  sharing: (base: string, project: string) => call<Sharing>(base, `/api/share?project=${enc(project)}`),
  setSharing: (base: string, project: string, on: boolean) => call<Sharing>(base, "/api/share", { method: "PUT", ...json({ project, on }) }),
  chats: (base: string, project: string | null) => call<Chats>(base, `/api/chat${project ? `?project=${enc(project)}` : ""}`),
  /** Connects a project to the user's own bot. `need`: MnM has no bot of theirs yet, so it needs the key of one. */
  connectChat: (base: string, chat: string, project: string, more: { key?: string; server?: string; me?: string; remote?: string } = {}) =>
    call<{ need?: string; place?: string; step?: string; remotes?: ReadonlyArray<{ name: string; url: string }> }>(base, more.key ? "/api/chat/key" : "/api/chat/start", { method: "POST", ...json({ chat, project, ...more }) }),
  chatPerson: (base: string, id: string, user: string, name: string, allow: boolean) =>
    call<Chats>(base, "/api/chat/people", { method: "POST", ...json({ id, user, name, allow }) }),
  chatCancel: (base: string, chat: string) => call<Chats>(base, "/api/chat/cancel", { method: "POST", ...json({ chat }) }),
  shares: (base: string) => call<ReadonlyArray<ShareRow>>(base, "/api/shares"),
  setShare: (base: string, id: string, what: "yes" | "no" | "end") => call<ReadonlyArray<ShareRow>>(base, "/api/shares", { method: "POST", ...json({ id, do: what }) }),
  keys: (base: string) => call<Keyring>(base, "/api/keys"),
  keySave: (base: string, name: string, value: string, about: string) => call<Keyring & { saved: string }>(base, "/api/keys", { method: "POST", ...json({ name, value, about }) }),
  keyRemove: (base: string, name: string) => call<Keyring>(base, "/api/keys/remove", { method: "POST", ...json({ name }) }),
  keyNo: (base: string, name: string) => call<Keyring>(base, "/api/keys/no", { method: "POST", ...json({ name }) }),
  mods: (base: string) => call<{ mods: unknown }>(base, "/api/mods"),
  /** A folder or a git link. It waits for the user's click after that. */
  modAdd: (base: string, from: string) => mod(base, "add", { from }),
  /** `hash` is of the files the user was shown, so changed ones don't go in on that click. */
  modInstall: (base: string, id: string, hash: string) => mod(base, "install", { id, hash }),
  /** `fresh`: look now, also when the copy on this computer is new enough. */
  modLibrary: (base: string, fresh = false) => call<unknown>(base, `/api/mods/library${fresh ? "?fresh=1" : ""}`),
  modGet: (base: string, id: string, hash: string) => mod(base, "get", { id, hash }),
  modTurn: (base: string, id: string, on: boolean) => mod(base, "turn", { id, on }),
  modRemove: (base: string, id: string) => mod(base, "remove", { id }),
  /** Turns down what waits. What is installed stays. */
  modNo: (base: string, id: string) => mod(base, "no", { id }),
  /** Asks for its missing keys again, with the card in the corner. */
  modNeeds: (base: string, id: string) => mod(base, "needs", { id }),
  modCheck: (base: string, id: string) => mod(base, "check", { id }),
  modAct: (base: string, id: string, action: string) => mod<{ ok?: boolean; text?: string }>(base, "act", { id, action }),
  modScreen: (base: string, id: string) => call<{ html?: string }>(base, `/api/mods/screen?id=${enc(id)}`),
  chatOff: (base: string, id: string) => call<Chats>(base, "/api/chat/off", { method: "POST", ...json({ id }) }),
  firstRun: (base: string) => call<FirstRun>(base, "/api/setup"),
  saveScoresKey: (base: string, key: string) =>
    call<{ works: boolean }>(base, "/api/setup/scores-key", { method: "POST", ...json({ key }) }),
  start: (base: string, project: string, goal: string, options?: RunOptions, notes?: string) =>
    call<{ run: string }>(base, "/api/runs", { method: "POST", ...json({ project, goal, options, notes }) }),
  /** A new run that goes on from a finished one, with what is new. */
  goOn: (base: string, id: string, text: string) =>
    call<{ run: string }>(base, `/api/runs/${enc(id)}/continue`, { method: "POST", ...json({ text }) }),
  /** `always`: it is a rule for every run of this project. */
  tell: (base: string, id: string, to: string, text: string, always = false) =>
    call<unknown>(base, `/api/runs/${enc(id)}/tell`, { method: "POST", ...json({ to, text, always }) }),
  library: (base: string, project: string) => call<unknown>(base, `/api/library?project=${enc(project)}`).then(tidyEntries),
  libraryEntry: (base: string, project: string, id: string) =>
    call<{ full?: string }>(base, `/api/library?project=${enc(project)}&id=${enc(id)}`),
  rules: (base: string, project: string) => call<{ rules: Rule[] }>(base, `/api/rules?project=${enc(project)}`),
  addRule: (base: string, project: string, text: string) =>
    call<{ rules: Rule[] }>(base, "/api/rules", { method: "POST", ...json({ project, text }) }),
  removeRule: (base: string, project: string, id: string) =>
    call<{ rules: Rule[] }>(base, "/api/rules/remove", { method: "POST", ...json({ project, id }) }),
  spend: (base: string, id: string) => call<unknown>(base, `/api/runs/${enc(id)}/spend`).then(tidySpend),
  /** Without `file`: the final report, else the newest one so far. */
  report: (base: string, id: string, file?: string) =>
    call<{ file: string; path: string; markdown: string; report: unknown }>(base, `/api/runs/${enc(id)}/report${file ? `?file=${enc(file)}` : ""}`),
  explain: (base: string, id: string) => call<unknown>(base, `/api/runs/${enc(id)}/explain`, { method: "POST", ...json({}) }),
  resume: (base: string, id: string) => call<unknown>(base, `/api/runs/${enc(id)}/resume`, { method: "POST", ...json({}) }),
  pickFolder: (base: string, from: string | null) =>
    call<{ path: string | null }>(base, "/api/pick-folder", { method: "POST", ...json({ from }) }),
  cancel: (base: string, id: string) =>
    call<unknown>(base, `/api/runs/${enc(id)}/cancel`, { method: "POST", ...json({}) }),
  answer: (base: string, id: string, wait: string, choice: string, reason?: string) =>
    call<unknown>(base, `/api/runs/${enc(id)}/answer`, {
      method: "POST",
      ...json({ wait, choice, reason }),
    }),
};
