// A limit on heavy checks across every run on this computer, so that several jobs don't run their test suites at once.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { home } from "./config.mjs";

/** How many checks may run at once on this computer. A test suite often fills every core by itself. MNM_CHECKS overrides it. */
export const most = () => Math.max(1, Number(process.env.MNM_CHECKS) || Math.min(2, Math.floor(os.availableParallelism() / 8) || 1));

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/** Takes a free place, or null. A place whose owner has died is free. */
function take(dir, n) {
  for (let i = 0; i < n; i++) {
    const at = path.join(dir, String(i));
    try {
      fs.writeFileSync(at, String(process.pid), { flag: "wx" });
      return at;
    } catch {
      const pid = Number(fs.readFileSync(at, "utf8").trim() || 0);
      if (pid && pid !== process.pid && !alive(pid)) { fs.rmSync(at, { force: true }); i--; }
    }
  }
  return null;
}

/** Runs `job` once a place is free and gives the place back after. `wait` is told once that it waits. Tests look more often, with MNM_SLOT_WAIT. */
export async function inTurn(job, { wait, every = Number(process.env.MNM_SLOT_WAIT) || 1000 } = {}) {
  const dir = path.join(home(), "slots");
  fs.mkdirSync(dir, { recursive: true });
  let at = take(dir, most()), told = false;
  while (!at) {
    if (!told) { told = true; wait?.(); }
    await new Promise((r) => setTimeout(r, every));
    at = take(dir, most());
  }
  try { return await job(); } finally { fs.rmSync(at, { force: true }); }
}
