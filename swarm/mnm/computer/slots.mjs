// A limit on heavy checks across every run on this computer: so many at once, with CPU and memory kept free for the user.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { goingOn } from "./halt.mjs";
import { look as lookForUser } from "./presence.mjs";

export const MIN_FREE_RATIO = 0.1; // of the memory, which stays free
export const MIN_CPU_HEADROOM = 0.1; // of the CPU, which no check reserves
export const DEFAULT_CPU_PER_CHECK = 0.3;
export const MEM_PER_CHECK_RATIO = 0.1;
export const MAX_MEM_PER_CHECK = 4 * 1024 ** 3;
/**
 * Something always holds memory: Docker or a browser can keep more than three quarters of it all day. Then the headroom above may never come, and
 * eleven workers stood behind one place for a quarter of an hour. So whoever has waited this long, or is `light`, only needs LEAST free.
 */
export const PATIENCE_MS = 2 * 60000;
export const LEAST_FREE_RATIO = 0.08, LEAST_FREE = 3 * 1024 ** 3;
export const DEFAULT_COOLDOWN_MS = 3000; // between two starts, so that the first one's memory shows before the next is let in

/** How many checks may run at once on this computer: two, or three where there are 8 cores and 9 GB for each. A test suite often fills every core by itself. MNM_CHECKS overrides it. */
export const most = (cores = os.availableParallelism(), memory = os.totalmem()) => Math.max(1, Math.floor(Number(process.env.MNM_CHECKS)) || Math.min(3, Math.max(2, Math.floor(Math.min(cores / 8, memory / (9 * 1024 ** 3))))));

/** Milliseconds between two starts. MNM_SLOT_COOLDOWN overrides it, and "0" means none. */
export function cooldownMs() {
  const raw = process.env.MNM_SLOT_COOLDOWN?.trim(), ms = Number(raw);
  return raw && Number.isFinite(ms) && ms >= 0 ? Math.floor(ms) : DEFAULT_COOLDOWN_MS;
}

/** MNM_HEADROOM=0 leaves only the number of checks and the cooldown. */
export const headroomOn = () => process.env.MNM_HEADROOM !== "0";

/** What one check reserves (cpu, mem) and what all of them together must leave (minFree) or stay under (maxCpu). */
export function budget({ totalMem = os.totalmem(), cores = os.availableParallelism() } = {}) {
  const total = Math.max(0, totalMem);
  return {
    cpu: Math.max(DEFAULT_CPU_PER_CHECK, 1 / Math.max(1, cores)),
    mem: Math.min(MAX_MEM_PER_CHECK, Math.round(total * MEM_PER_CHECK_RATIO)),
    minFree: Math.round(total * MIN_FREE_RATIO),
    maxCpu: 1 - MIN_CPU_HEADROOM,
  };
}

/** May one more check start beside `active` others? By what is reserved, never by how busy the CPU is this instant. One may always run. */
export function canAdmit({
  active = 0, limit = most(), freeMem = os.freemem(), totalMem = os.totalmem(), cores = os.availableParallelism(), sinceLaunch = Infinity,
  cooldown = cooldownMs(), headroom = headroomOn(), cpuBudget, memBudget, minFreeRatio = MIN_FREE_RATIO, minCpuHeadroom = MIN_CPU_HEADROOM, waited = 0, light = false,
} = {}) {
  if (active <= 0) return { ok: true, reason: "first" };
  if (active >= limit) return { ok: false, reason: "slots" };
  if (cooldown > 0 && sinceLaunch < cooldown) return { ok: false, reason: "cooldown" };
  if (headroom) {
    const b = budget({ totalMem, cores }), floor = Math.round(Math.max(0, totalMem) * minFreeRatio);
    if ((active + 1) * (cpuBudget ?? b.cpu) > 1 - minCpuHeadroom + 1e-9) return { ok: false, reason: "cpu" };
    const need = light || waited >= PATIENCE_MS ? Math.min(LEAST_FREE, totalMem * LEAST_FREE_RATIO) : floor + (active + 1) * (memBudget ?? b.mem);
    if (totalMem > 0 && freeMem < need) return { ok: false, reason: "memory" };
  }
  return { ok: true, reason: "ok" };
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/** The places in use, and when the newest was taken. A place whose owner has died is freed first. */
function look(dir) {
  const used = new Set();
  let newest = 0;
  for (const name of fs.readdirSync(dir).filter((f) => /^\d+$/.test(f))) {
    const at = path.join(dir, name);
    try {
      const pid = Number(fs.readFileSync(at, "utf8").trim());
      if (pid && pid !== process.pid && !alive(pid)) { fs.rmSync(at, { force: true }); continue; }
      newest = Math.max(newest, fs.statSync(at).mtimeMs);
    } catch (e) {
      if (e.code === "ENOENT") continue; // given back while we looked
    }
    used.add(Number(name));
  }
  return { used, newest };
}

const readLast = (file) => { try { return Number(fs.readFileSync(file, "utf8")) || 0; } catch { return 0; } };

/** Those that wait, the first to come first. A name is a time and a pid. One whose owner has died is cleared away. */
function queue(dir) {
  return fs.readdirSync(dir).sort().filter((name) => {
    const pid = Number(name.split("-")[1]);
    if (pid === process.pid || alive(pid)) return true;
    fs.rmSync(path.join(dir, name), { force: true });
    return false;
  });
}
/** What goes on at the places on this computer: for how many minutes each has run, and how many wait. For people and agents who wonder why nothing moves. */
export function traffic(now = Date.now()) {
  const dir = path.join(home(), "slots"), minutes = (t) => Math.max(0, Math.floor((now - t) / 60000));
  const names = (d) => { try { return fs.readdirSync(d); } catch { return []; } };
  const running = names(dir).filter((f) => /^\d+$/.test(f)).flatMap((f) => { try { return alive(Number(fs.readFileSync(path.join(dir, f), "utf8"))) ? [minutes(fs.statSync(path.join(dir, f)).mtimeMs)] : []; } catch { return []; } });
  const waiting = names(path.join(home(), "slots.queue")).filter((f) => alive(Number(f.split("-")[1]))).map((f) => minutes(Number(f.split("-")[0])));
  return { running, waiting: waiting.length, longest: Math.max(0, ...waiting) };
}
/** Among how many checks the computer is shared now, the one that asks included. Alone, it may have all of it. */
export const sharing = () => { const { running, waiting } = traffic(); return Math.min(most(), Math.max(1, running.length + waiting)); };
/** The same in one line, or "" when nobody waits. */
export const trafficLine = ({ running, waiting, longest } = traffic()) => (waiting ? `${waiting} waiting for a turn on this computer, the first for ${longest} min; ${running.length} running (${running.map((m) => `${m} min`).join(", ") || "just ended"})` : "");

/** `place`: of the one that asks, 0 for a light one, which stands in no line. For whoever waits. */
export const waitLine = (place, l = trafficLine()) => (l || place ? `${[l, place && `This one is number ${place} in line`].filter(Boolean).join(". ")}. It starts by itself.` : "");
const TELL_MS = 3 * 60000;
let tickets = 0;

/**
 * Runs `job` once there is room for it (canAdmit) and gives its place back after. `wait` is told that it waits, at once and then every few minutes (TELL_MS), with its place in the line. Tests look
 * more often, with MNM_SLOT_WAIT. In slots/ is one file per check, named by number and holding only a pid: older versions of MnM
 * that still run read them too. So the time of the last start, for the cooldown, is beside it in slots.last, and who waits in slots.queue/.
 * Whoever came first goes first. `light`, such as one test file, doesn't stand in line behind whole suites: it reserves half as much CPU,
 * hardly any memory, and may take one place more than the others.
 */
export async function inTurn(job, {
  wait, every = Math.max(1, Number(process.env.MNM_SLOT_WAIT) || 1000), cooldown = cooldownMs(), headroom = headroomOn(), limit = most(),
  mem = () => ({ free: os.freemem(), total: os.totalmem() }), cores = os.availableParallelism(), now = Date.now, light = false, ...budgets
} = {}) {
  const dir = path.join(home(), "slots"), lastFile = path.join(home(), "slots.last"), line = path.join(home(), "slots.queue");
  const ticket = `${String(Date.now()).padStart(15, "0")}-${process.pid}-${String(tickets++).padStart(6, "0")}`;
  if (light) { limit += 1; budgets = { cpuBudget: budget().cpu / 2, ...budgets }; }
  fs.mkdirSync(dir, { recursive: true });
  if (!light) { fs.mkdirSync(line, { recursive: true }); fs.writeFileSync(path.join(line, ticket), ""); }
  await lookForUser();
  const since = now();
  let at, told = -Infinity, refused = 0;
  try {
    while (!at) {
      goingOn(); // a stopped run leaves the queue
      const { used, newest } = look(dir), time = now();
      // Another process may have taken its place and not yet written slots.last. A test's own clock can't be compared with file times.
      const last = Math.max(readLast(lastFile), now === Date.now ? newest : 0);
      const { free: freeMem, total: totalMem } = mem();
      const { ok } = canAdmit({
        ...budgets, active: used.size, limit, freeMem, totalMem, cores: typeof cores === "function" ? cores() : cores, cooldown, headroom, light, waited: time - since,
        sinceLaunch: last <= 0 || last > time + 5000 ? Infinity : Math.max(0, time - last), // a time in the future: the clock was set back
      });
      if (ok && (light || queue(line)[0] === ticket)) {
        let i = 0;
        while (used.has(i)) i++;
        const place = path.join(dir, String(i));
        try {
          fs.writeFileSync(place, String(process.pid), { flag: "wx" });
          at = place;
          try { fs.writeFileSync(lastFile, String(time)); } catch {} // the file's own time still tells the others
          break;
        } catch (e) {
          if (e.code === "EEXIST") continue; // somebody was quicker: count again
          // Windows says this for a moment about a file that is just being deleted. If it stays, the folder can't be written.
          if (!["EPERM", "EACCES", "EBUSY"].includes(e.code) || ++refused > 20) throw e;
        }
      } else if (time - told >= TELL_MS) { told = time; wait?.(light ? 0 : queue(line).indexOf(ticket) + 1); }
      await new Promise((r) => setTimeout(r, every));
    }
  } finally { if (!light) fs.rmSync(path.join(line, ticket), { force: true }); }
  try { return await job(); } finally { fs.rmSync(at, { force: true }); }
}
