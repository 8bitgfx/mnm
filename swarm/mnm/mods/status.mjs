// What each mod said last, kept next to its own data so that it is still known after a restart.
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";
import { statusOf } from "./command.mjs";

/** A mod's own folder: kept through updates, gone when it is removed. */
export const dataDir = (id) => path.join(home(), "mods-data", id);
const file = (id) => path.join(dataDir(id), ".status.json");

/** The mod can write in this folder too, so what is read is checked again. */
export function lastStatus(id) {
  const s = readJson(file(id)), ok = statusOf(s);
  return ok && !Number.isNaN(Date.parse(s.at)) ? { ...ok, at: new Date(s.at).toISOString() } : null;
}
export function keepStatus(id, status) {
  fs.mkdirSync(dataDir(id), { recursive: true });
  const tmp = `${file(id)}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...status, at: new Date().toISOString() }));
  fs.renameSync(tmp, file(id));
}
export const forgetStatus = (id) => fs.rmSync(file(id), { force: true });
