// Is somebody at this computer? Away: MnM may use all of it. Here, in a game or a film too: gently. On battery: little. It only decides how much runs
// at once, never what is checked. No key or window is looked at, only how long ago the last input was, and nothing leaves the computer.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { readJson } from "../basics/files.mjs";

/** Which part of the cores all checks together may take. */
export const SHARE = { away: 1, here: 0.75, battery: 0.4 };
const AWAY_AFTER = 5 * 60; // seconds without a key or a mouse move
const FRESH = 60000, OLD = 5 * 60000; // milliseconds: look again after the first, don't believe it after the second

/** From what the computer says. `busy`: a game, a film or a presentation fills the screen. What nobody knows counts as here. */
export const moodOf = ({ idle = null, busy = false, battery = false }) => (battery ? "battery" : idle !== null && idle >= AWAY_AFTER && !busy ? "away" : "here");

const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 8000, windowsHide: true }, (e, out) => ok(e ? "" : out)));
const WINDOWS = `$ErrorActionPreference='Stop'
Add-Type -Namespace M -Name U -MemberDefinition '[StructLayout(LayoutKind.Sequential)] public struct L { public uint s; public uint t; } [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref L l); [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int s);'
$l=New-Object M.U+L; $l.s=8; if (-not [M.U]::GetLastInputInfo([ref]$l)) { exit 1 }; $q=0; [void][M.U]::SHQueryUserNotificationState([ref]$q)
$now=[BitConverter]::ToUInt32([BitConverter]::GetBytes([Environment]::TickCount),0); $ms=([int64]$now-[int64]$l.t+4294967296)%4294967296
"$([int64]($ms/1000)) $q $(@(Get-CimInstance Win32_Battery | Where-Object BatteryStatus -eq 1).Count)"`;
/** "<seconds idle> <state> <batteries in use>". States 2 to 4 are a full screen, a game and a presentation. */
export function windowsSays(out) {
  const m = /^(\d+) (\d+) (\d+)\s*$/.exec(out);
  return m ? { idle: Number(m[1]), busy: ["2", "3", "4"].includes(m[2]), battery: m[3] !== "0" } : {};
}
export const macSays = (io, power) => { const m = /"HIDIdleTime"\s*=\s*(\d+)/.exec(io); return { idle: m ? Number(m[1]) / 1e9 : null, battery: /'Battery Power'/.test(power) }; };

async function ask() {
  if (process.platform === "win32") return windowsSays(await run("powershell", ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(WINDOWS, "utf16le").toString("base64")]));
  if (process.platform === "darwin") return macSays(...await Promise.all([run("ioreg", ["-r", "-d", "1", "-c", "IOHIDSystem"]), run("pmset", ["-g", "batt"])]));
  const at = "/sys/class/power_supply";
  let battery = false;
  try { battery = fs.readdirSync(at).some((d) => /^BAT/.test(d) && fs.readFileSync(path.join(at, d, "status"), "utf8").trim() === "Discharging"); } catch {}
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return { idle: Infinity, battery }; // a server: nobody sits there
  const ms = (await run("xprintidle", [])).trim();
  return { idle: /^\d+$/.test(ms) ? Number(ms) / 1000 : null, battery };
}

const file = () => path.join(home(), "presence.json");
const age = (seen) => { const ms = Date.now() - (seen?.at ?? 0); return ms >= 0 ? ms : Infinity; };
/** What was seen last: away, here or battery. MNM_PRESENCE sets it by hand. */
export function mood() {
  if (Object.hasOwn(SHARE, process.env.MNM_PRESENCE ?? "")) return process.env.MNM_PRESENCE;
  const seen = readJson(file());
  return age(seen) < OLD && Object.hasOwn(SHARE, seen.mood ?? "") ? seen.mood : "here";
}
let looking = null;
/** Looks again when that is a minute ago, once for all of MnM on this computer. Only waits for it when nothing recent is known. */
export async function look() {
  if (process.env.MNM_PRESENCE) return;
  const old = age(readJson(file()));
  if (old < FRESH) return;
  looking ??= ask().then((x) => {
    const tmp = `${file()}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ at: Date.now(), mood: moodOf(x) }));
    fs.renameSync(tmp, file());
  }).catch(() => {}).finally(() => { looking = null; });
  if (old >= OLD) await looking;
}
/** Cores that all checks together may use now. */
export const coresNow = (cores = os.availableParallelism(), now = mood()) => Math.max(1, cores) * SHARE[now];
