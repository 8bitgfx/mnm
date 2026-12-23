// Keeps MnM's local panel server alive across closed terminals and logins. Node 22+ built-ins only.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { home } from "../basics/config.mjs";
import { openLog } from "./logged.mjs";

const xml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const desktopArg = (s) => `"${String(s).replace(/([\\"`$])/g, "\\$1")}"`;
const cmdQuote = (s) => `"${String(s).replace(/"/g, '""')}"`;

/** The Windows command line that runs a script, with what it says and its startup errors in `log`. */
export function winCommand(node, args, log) {
  return [node, ...(log ? [fileURLToPath(new URL("./logged.mjs", import.meta.url)), log] : []), ...args].map(cmdQuote).join(" ");
}

/**
 * Starts a background process that survives its parent exiting.
 * On Windows, plain `detached: true` still inherits the caller's Job Object (so shells, agent runners and PTYs kill it on exit);
 * `Win32_Process.Create` with `ShowWindow = 0` starts it detached and hidden instead.
 */
export function spawnDetached(node, args, { cwd = home(), log, platform = process.platform, exec = execFileSync } = {}) {
  fs.mkdirSync(cwd, { recursive: true });
  if (platform === "win32") {
    try {
      const ps = "$si = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; " +
        "$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = $env:MNM_DETACH_CMD; CurrentDirectory = $env:MNM_DETACH_CWD; ProcessStartupInformation = $si }; " +
        "if ($r.ReturnValue -ne 0) { throw \"Win32_Process.Create returned $($r.ReturnValue)\" }; $r.ProcessId";
      const out = exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 15000,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, MNM_DETACH_CMD: winCommand(node, args, log), MNM_DETACH_CWD: cwd },
      });
      const pid = Number(String(out ?? "").trim());
      return { detached: true, pid: Number.isInteger(pid) && pid > 0 ? pid : null };
    } catch {
      // Fall through to Node's detached spawn if WMI/CIM is disabled by policy.
    }
  }
  const fd = log ? openLog(log) : "ignore";
  try {
    const child = spawn(node, args, { cwd, detached: true, stdio: ["ignore", fd, fd], windowsHide: true });
    child.unref();
    return { detached: false, pid: child.pid ?? null };
  } finally {
    if (typeof fd === "number") fs.closeSync(fd);
  }
}

/** Where the login autostart entry lives on this platform. MNM_STARTUP_DIR moves it: tests must never touch the real one. */
export function startupPath({ platform = process.platform, user = os.homedir(), env = process.env } = {}) {
  if (env.MNM_STARTUP_DIR) return path.join(env.MNM_STARTUP_DIR, platform === "win32" ? "MnM Swarm.lnk" : platform === "darwin" ? "io.mnm.swarm.plist" : "mnm-swarm.desktop");
  if (platform === "win32") {
    const appData = env.APPDATA || path.join(user, "AppData", "Roaming");
    return path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "MnM Swarm.lnk");
  }
  if (platform === "darwin") return path.join(user, "Library", "LaunchAgents", "io.mnm.swarm.plist");
  const cfg = env.XDG_CONFIG_HOME || path.join(user, ".config");
  return path.join(cfg, "autostart", "mnm-swarm.desktop");
}

export const serviceInstalled = (opts) => fs.existsSync(startupPath(opts));

/** The launchd plist (macOS) or XDG autostart desktop file (Linux). */
export function renderService({ platform, node, app, port = 47821, log = path.join(home(), "server.log") }) {
  if (platform === "darwin") {
    const args = [node, path.join(app, "swarm/app/server.mjs"), "--port", String(port)];
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>io.mnm.swarm</string>
  <key>ProgramArguments</key>
  <array>
${args.map((a) => `    <string>${xml(a)}</string>`).join("\n")}
  </array>
  <key>WorkingDirectory</key><string>${xml(home())}</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>${xml(log)}</string>
  <key>StandardErrorPath</key><string>${xml(log)}</string>
</dict>
</plist>
`;
  }
  const cli = path.join(app, "swarm", "cli.mjs");
  return `[Desktop Entry]
Type=Application
Name=MnM Swarm Server
Exec=${[node, cli, "ui", "--background", "--port", String(port)].map(desktopArg).join(" ")}
X-GNOME-Autostart-enabled=true
Terminal=false
`;
}

/** Installs a user-level login autostart entry (no admin needed). Safe to repeat. */
export function installService({
  app = path.join(home(), "app"),
  port = 47821,
  node = process.execPath,
  platform = process.platform,
  user = os.homedir(),
  env = process.env,
  exec = execFileSync,
} = {}) {
  const cli = path.join(app, "swarm", "cli.mjs");
  const file = startupPath({ platform, user, env });
  if (!fs.existsSync(cli)) return { file, installed: false };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (platform === "win32") {
    const conhost = path.join(env.SystemRoot || "C:\\Windows", "System32", "conhost.exe");
    const args = `--headless "${node}" "${cli}" ui --background --port ${port}`;
    const ps = "$sh = New-Object -ComObject WScript.Shell; " +
      "$lnk = $sh.CreateShortcut($env:MNM_LNK_PATH); " +
      "$lnk.TargetPath = $env:MNM_LNK_TARGET; " +
      "$lnk.Arguments = $env:MNM_LNK_ARGS; " +
      "$lnk.WorkingDirectory = $env:MNM_LNK_CWD; " +
      "$lnk.Description = 'Starts the local MnM Swarm panel server'; " +
      "$lnk.Save()";
    exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", ps], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 15000,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...env, MNM_LNK_PATH: file, MNM_LNK_TARGET: conhost, MNM_LNK_ARGS: args, MNM_LNK_CWD: home() },
    });
    return { file, installed: true };
  }
  fs.writeFileSync(file, renderService({ platform, node, app, port }));
  return { file, installed: true };
}

/** Removes the login autostart entry if it exists. */
export function removeService(opts) {
  const file = startupPath(opts);
  if (!fs.existsSync(file)) return false;
  fs.rmSync(file, { force: true });
  return true;
}
