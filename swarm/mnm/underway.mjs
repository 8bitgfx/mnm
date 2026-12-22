// What a command has started or put down, to end it and tidy up when the user presses Ctrl-C. Programs in a group of their own don't hear that key.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const open = new Set();
let listening = false;

/** `undo` runs when this program is told to stop. Gives back what takes it off the list. */
function until(undo) {
  if (!listening) {
    listening = true;
    for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) process.once(signal, () => { for (const f of [...open].reverse()) try { f(); } catch {} process.exit(code); });
  }
  open.add(undo);
  return () => open.delete(undo);
}

/** Ends a program with everything it started. */
export function endTree(p) {
  if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  else try { process.kill(-p.pid, "SIGKILL"); } catch {}
}

/** Watches over a program that was started `detached`, until it closes. */
export function watch(p) {
  const off = until(() => endTree(p));
  p.once("close", off).once("error", off);
  return p;
}

/** An empty folder of our own: { dir, done }. */
export function scratch(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name)), gone = () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }), off = until(gone);
  return { dir, done: () => { off(); gone(); } };
}
