import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { installService, removeService, renderService, serviceInstalled, spawnDetached, startupPath, winCommand } from "../mnm/service.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "mnm-svc-"));

test("winCommand quotes paths and appends stdout and stderr to the log", () => {
  const cmd = winCommand("C:\\Program Files\\nodejs\\node.exe", ["C:\\Users\\a b\\server.mjs", "--port", "47821"], "C:\\Users\\a b\\server.log");
  assert.equal(cmd, 'cmd.exe /c ""C:\\Program Files\\nodejs\\node.exe" "C:\\Users\\a b\\server.mjs" "--port" "47821" >> "C:\\Users\\a b\\server.log" 2>&1"');
});

test("spawnDetached on win32 uses Win32_Process.Create with hidden window and env vars", () => {
  const dir = tmp();
  let got = null;
  try {
    const r = spawnDetached("C:\\node.exe", ["C:\\app\\server.mjs", "--port", "47821"], {
      cwd: dir,
      log: path.join(dir, "server.log"),
      platform: "win32",
      exec: (exe, args, opts) => { got = { exe, args, opts }; return "12345\n"; },
    });
    assert.deepEqual(r, { detached: true, pid: 12345 });
    assert.equal(got.exe, "powershell.exe");
    assert.match(got.args.at(-1), /Win32_Process/);
    assert.match(got.args.at(-1), /ShowWindow = \[uint16\]0/);
    assert.equal(got.opts.env.MNM_DETACH_CWD, dir);
    assert.match(got.opts.env.MNM_DETACH_CMD, /--port" "47821" >>/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("renderService produces valid launchd plist and XDG desktop entry with escaping", () => {
  const plist = renderService({ platform: "darwin", node: "/opt/node & co/node", app: "/u/app", port: 47821, log: "/u/server.log" });
  assert.match(plist, /<key>RunAtLoad<\/key><true\/>/);
  assert.match(plist, /<key>KeepAlive<\/key><dict><key>SuccessfulExit<\/key><false\/><\/dict>/);
  assert.match(plist, /\/opt\/node &amp; co\/node/);

  const desktop = renderService({ platform: "linux", node: "/usr/bin/node", app: "/home/u/my app", port: 47821 });
  assert.match(desktop, /Type=Application/);
  assert.match(desktop, /X-GNOME-Autostart-enabled=true/);
  assert.match(desktop, /ui" "--background" "--port" "47821"/);
});

test("installService, serviceInstalled, and removeService handle win32, darwin, and linux", () => {
  const dir = tmp();
  const app = path.join(dir, "app");
  const cli = path.join(app, "swarm", "cli.mjs");
  try {
    // Missing cli.mjs: no-op.
    assert.equal(installService({ app, platform: "linux", user: dir, env: { XDG_CONFIG_HOME: path.join(dir, "cfg") } }).installed, false);
    fs.mkdirSync(path.dirname(cli), { recursive: true });
    fs.writeFileSync(cli, "");

    // Linux
    const envL = { XDG_CONFIG_HOME: path.join(dir, "cfg") };
    const lin = installService({ app, platform: "linux", user: dir, env: envL });
    assert.equal(lin.installed, true);
    assert.equal(serviceInstalled({ platform: "linux", user: dir, env: envL }), true);
    assert.equal(lin.file, startupPath({ platform: "linux", user: dir, env: envL }));
    assert.equal(removeService({ platform: "linux", user: dir, env: envL }), true);
    assert.equal(serviceInstalled({ platform: "linux", user: dir, env: envL }), false);

    // macOS
    const mac = installService({ app, platform: "darwin", user: dir, env: {} });
    assert.equal(mac.installed, true);
    assert.match(fs.readFileSync(mac.file, "utf8"), /io\.mnm\.swarm/);
    assert.equal(removeService({ platform: "darwin", user: dir, env: {} }), true);

    // Windows (fake exec creates the .lnk marker)
    const envW = { APPDATA: path.join(dir, "roaming"), SystemRoot: "C:\\Windows" };
    let wOpts = null;
    const win = installService({
      app,
      platform: "win32",
      user: dir,
      node: "C:\\node.exe",
      env: envW,
      exec: (exe, args, opts) => {
        wOpts = { exe, args, opts };
        fs.writeFileSync(opts.env.MNM_LNK_PATH, "lnk");
        return "";
      },
    });
    assert.equal(win.installed, true);
    assert.match(wOpts.opts.env.MNM_LNK_TARGET, /conhost\.exe$/i);
    assert.match(wOpts.opts.env.MNM_LNK_ARGS, /--headless "C:\\node\.exe".*ui --background --port 47821$/);
    assert.equal(serviceInstalled({ platform: "win32", user: dir, env: envW }), true);
    assert.equal(removeService({ platform: "win32", user: dir, env: envW }), true);
    assert.equal(removeService({ platform: "win32", user: dir, env: envW }), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
