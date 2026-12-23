// Writes and reads Show & Tell report files (.html, .md and .json) for a run and logs report events.
import fs from "node:fs";
import path from "node:path";
import { jsonLines, readJson, readText } from "../basics/files.mjs";
import { slug } from "../run/plan.mjs";
import { longStep, longStepLimit, reportOf } from "./report.mjs";
import { htmlReport } from "./reporthtml.mjs";
import { markdown } from "./reportmd.mjs";
import { note, runFile, runsDir } from "../run/runs.mjs";
import { spend } from "./spend.mjs";

const VALID_FILE = /^[a-z0-9-]{1,80}$/;
const validRun = (run) => typeof run === "string" && run.length > 0 && !/[\\/]|\.\./.test(run);

/** Folder holding a run's Show & Tell report files. */
export const reportDir = (run) => path.join(runsDir(), String(run));

function writeAtomic(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, content, "utf8");
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch {}
    throw err;
  }
}

function nextStep(dir) {
  let max = 0;
  try {
    for (const f of fs.readdirSync(dir)) {
      const m = /^step-(\d+)-[a-z0-9-]+\.(?:md|json)$/.exec(f);
      if (m) max = Math.max(max, Number(m[1]));
    }
  } catch {}
  return max + 1;
}

function readEvents(run) {
  if (!validRun(run)) return null;
  const events = jsonLines(readText(runFile(run)));
  const start = events.find((e) => e?.type === "start");
  return start?.showAndTell === true ? events : null;
}

async function safeSpend(run) {
  try { return await spend(run); } catch { return null; }
}

async function writeAndLog(run, file, rep, step, events = [], cost = null) {
  const dir = reportDir(run);
  const jsonPath = path.resolve(dir, `${file}.json`);
  const mdPath = path.resolve(dir, `${file}.md`);
  const htmlPath = path.resolve(dir, `${file}.html`);
  writeAtomic(jsonPath, `${JSON.stringify(rep, null, 2)}\n`);
  writeAtomic(mdPath, markdown(rep));
  writeAtomic(htmlPath, htmlReport(rep, events, cost));
  const event = {
    type: "report",
    file,
    path: mdPath,
    html: htmlPath,
    title: rep.title,
    final: rep.final,
    ...(step ? { step } : {}),
    plain: rep.final ? "The report is ready." : "A report on the work so far is ready.",
  };
  note(run, event);
  return event;
}

/** Writes the final report for a run (using `end` if given, else the last end event in the log). Returns the report event or null. */
export async function finalReport(run, end) {
  try {
    const events = readEvents(run);
    if (!events) return null;
    const now = Date.now();
    const all = end && typeof end === "object"
      ? [...events, { type: "end", at: new Date(now).toISOString(), ...end }]
      : events;
    if (!all.some((e) => e?.type === "end")) return null;
    const cost = await safeSpend(run);
    const rep = reportOf(all, { run, file: "report", step: null, spend: cost, now });
    return await writeAndLog(run, "report", rep, null, all, cost);
  } catch {
    return null;
  }
}

/** Writes an interim report when the current phase took at least the limit. Returns the report event or null. */
export async function stepReport(run, now = Date.now()) {
  try {
    const events = readEvents(run);
    if (!events) return null;
    const hit = longStep(events, now);
    if (!hit) return null;
    const cost = await safeSpend(run); // before the number: two parts that end together would get the same one
    const file = `step-${nextStep(reportDir(run))}-${slug(hit.step)}`;
    const rep = reportOf(events, { run, file, step: hit.step, spend: cost, now });
    return await writeAndLog(run, file, rep, hit.step, events, cost);
  } catch {
    return null;
  }
}

/** Writes an interim report when one part of a build took at least the limit. Returns the report event or null. */
export async function partReport(run, { id, title, since } = {}, now = Date.now()) {
  try {
    if (!id || typeof since !== "number" || !Number.isFinite(since)) return null;
    const nowMs = typeof now === "number" && Number.isFinite(now) ? now : Date.now();
    if (Math.max(0, (nowMs - since) / 60000) < longStepLimit()) return null;
    const events = readEvents(run);
    if (!events) return null;
    const cost = await safeSpend(run);
    const file = `step-${nextStep(reportDir(run))}-${slug(String(id))}`;
    const step = `part ${id}`;
    const rep = reportOf(events, { run, file, step, label: title, spend: cost, now: nowMs });
    return await writeAndLog(run, file, rep, step, events, cost);
  } catch {
    return null;
  }
}

/** Reads a report ({ file, path, markdown, report }) or null. Without `file`: final, else newest interim. */
export function readReport(run, file) {
  try {
    if (!validRun(run)) return null;
    const dir = reportDir(run);
    let name = null;
    if (file !== undefined && file !== null) {
      if (typeof file !== "string" || !VALID_FILE.test(file)) return null;
      name = file;
    } else if (fs.existsSync(path.join(dir, "report.md")) && fs.existsSync(path.join(dir, "report.json"))) {
      name = "report";
    } else {
      let entries = [];
      try { entries = fs.readdirSync(dir); } catch { return null; }
      let best = null;
      for (const f of entries) {
        const m = /^(step-(\d+)-[a-z0-9-]+)\.md$/.exec(f);
        if (!m) continue;
        const base = m[1], n = Number(m[2]);
        if (!VALID_FILE.test(base) || !fs.existsSync(path.join(dir, `${base}.json`))) continue;
        const mtime = fs.statSync(path.join(dir, f)).mtimeMs;
        if (!best || n > best.n || (n === best.n && mtime > best.mtime)) best = { base, n, mtime };
      }
      if (!best) return null;
      name = best.base;
    }
    const mdPath = path.resolve(dir, `${name}.md`);
    const jsonPath = path.resolve(dir, `${name}.json`);
    if (!fs.existsSync(mdPath) || !fs.existsSync(jsonPath)) return null;
    const md = readText(mdPath);
    const report = readJson(jsonPath);
    if (!md || !report || typeof report !== "object") return null;
    return { file: name, path: mdPath, markdown: md, report };
  } catch {
    return null;
  }
}
