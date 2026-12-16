// What the tests share: a folder with files in it, and a model as readModels() returns it.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { familyOf } from "../mnm/providers.mjs";

/** A new folder with these files. What isn't text is written as JSON. */
export const folder = (files) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-t-"));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), typeof t === "string" ? t : JSON.stringify(t)); }
  return d;
};
/** The same, as a git project with one commit. */
export const repo = (files) => {
  const d = folder(files);
  for (const a of [["init", "--quiet"], ["config", "core.autocrlf", "false"], ["add", "."], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--quiet", "-m", "x"]]) execFileSync("git", a, { cwd: d });
  return d;
};
export const model = (id, left, extra = {}) => {
  const [instanceId, m] = id.split(":");
  return { id, instanceId, model: m, name: m, family: familyOf(m), effortId: "effort", efforts: ["low", "medium", "high", "xhigh", "max"], quota: left == null ? null : { left, ahead: 50 }, free: /-free$/.test(m), ...extra };
};
/** Runs `f` with a home of its own, and puts the old one back. */
export async function withHome(files, f) {
  const before = process.env.MNM_HOME;
  process.env.MNM_HOME = folder(files);
  try { return await f(); } finally { if (before === undefined) delete process.env.MNM_HOME; else process.env.MNM_HOME = before; }
}
