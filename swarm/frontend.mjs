// The folder T3 Code loads as its Custom Frontend, made in two steps. Quick: T3 Code's own finished frontend, copied out of
// the installed app, with the panel added (seconds). Full: built from source, so the panel can also see T3's threads (minutes).
// The installed app is only ever read.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { home, t3Home } from "./mnm/config.mjs";
import { parseJson, readJson, readText } from "./mnm/files.mjs";

// ---- finding T3 Code

/** Folders that may hold T3 Code's app files. The first comes from the `t3` command T3 Code itself wrote. */
function places() {
  const user = os.homedir(), out = [];
  for (const f of [path.join(t3Home(), "bin/t3.cmd"), path.join(t3Home(), "bin/t3"), path.join(user, ".local/bin/t3")]) {
    const asar = /["']?([^"'\n]+)[\\/](?:app|server)\.asar/.exec(readText(f))?.[1];
    if (asar) out.push(asar);
  }
  if (process.platform === "win32") {
    for (const base of [path.join(process.env.LOCALAPPDATA ?? path.join(user, "AppData/Local"), "Programs"), process.env.ProgramFiles ?? "C:/Program Files"]) {
      for (const name of ["t3code", "T3 Code"]) out.push(path.join(base, name, "resources"));
    }
  } else if (process.platform === "darwin") {
    for (const base of ["/Applications", path.join(user, "Applications")]) {
      for (const name of ["T3 Code", "T3 Code (Nightly)"]) out.push(path.join(base, `${name}.app/Contents/Resources`));
    }
  } else for (const name of ["/opt/T3 Code", "/opt/t3code", "/usr/lib/t3code"]) out.push(path.join(name, "resources"));
  return [...new Set(out)];
}

/** Electron's archive: a header with every file's place, then the files one after another. */
function openAsar(file) {
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    const list = Buffer.alloc(head.readUInt32LE(12));
    fs.readSync(fd, list, 0, list.length, 16);
    const start = 8 + head.readUInt32LE(4), root = JSON.parse(list.toString());
    return {
      find: (at) => at.split("/").reduce((dir, name) => dir?.files?.[name], root),
      read(entry) {
        const out = Buffer.alloc(entry.size);
        fs.readSync(fd, out, 0, entry.size, start + Number(entry.offset));
        return out;
      },
      close: () => fs.closeSync(fd),
    };
  } catch (e) { fs.closeSync(fd); throw e; }
}

const versionIn = (resources) => {
  let asar;
  try {
    asar = openAsar(path.join(resources, "app.asar"));
    return parseJson(asar.read(asar.find("package.json")).toString())?.version ?? null;
  } catch { return null; } finally { asar?.close(); }
};

/** { version, resources } of the T3 Code on this computer. Either can be null: nothing installed, or files we can't read. */
export function findT3(looked = places()) {
  const last = readText(path.join(t3Home(), "userdata/desktop-last-started-version")).trim() || null;
  const all = looked.map((resources) => ({ resources, version: versionIn(resources) })).filter((x) => x.version);
  // With two installed, the one the user opens.
  return all.find((x) => x.version === last) ?? all[0] ?? { resources: null, version: last };
}

// ---- making the folder

const CLIENT = "apps/server/dist/client";

/** Copies T3 Code's own frontend to `into` and adds the panel. False when this T3 Code doesn't look as expected. */
export function quick(resources, page, into) {
  const css = /<style>([\s\S]*?)<\/style>/.exec(page)?.[1], js = /<script type="module">([\s\S]*)<\/script>/.exec(page)?.[1];
  if (!resources || !css || !js) return false;
  const file = ["server.asar", "app.asar"].map((f) => path.join(resources, f)).find((f) => {
    if (!fs.existsSync(f)) return false;
    const asar = openAsar(f);
    try { return !!asar.find(CLIENT); } finally { asar.close(); }
  });
  if (!file) return false;
  fs.rmSync(into, { recursive: true, force: true, maxRetries: 5 });
  const asar = openAsar(file);
  try {
    const copy = (dir, at, to) => {
      fs.mkdirSync(to, { recursive: true });
      for (const [name, entry] of Object.entries(dir.files)) {
        if (!name || /[\\/]/.test(name) || name === "..") throw new Error(`Odd file name in ${file}: ${name}`);
        if (entry.files) copy(entry, `${at}/${name}`, path.join(to, name));
        else if (entry.unpacked) fs.copyFileSync(path.join(`${file}.unpacked`, at, name), path.join(to, name));
        else if (!entry.link) fs.writeFileSync(path.join(to, name), asar.read(entry));
      }
    };
    copy(asar.find(CLIENT), CLIENT, into);
  } finally { asar.close(); }
  const index = path.join(into, "index.html"), html = readText(index);
  if (!html.includes("</head>") || !html.includes('id="root"')) { fs.rmSync(into, { recursive: true, force: true }); return false; }
  fs.writeFileSync(path.join(into, "assets/mnm-panel.css"), css);
  fs.writeFileSync(path.join(into, "assets/mnm-panel.js"), js);
  fs.writeFileSync(index, html.replace("</head>", () =>
    '  <link rel="stylesheet" href="/assets/mnm-panel.css">\n    <script type="module" src="/assets/mnm-panel.js"></script>\n  </head>'));
  return true;
}

/** Where a new frontend is made, so that T3 Code never loads half of one. */
export const aside = () => path.join(home(), "t3-next");

/** Puts a finished frontend in the folder T3 Code watches. index.html goes last: that is the file T3 Code reloads for. */
export function place(from, dist) {
  const index = path.join(from, "index.html");
  fs.cpSync(from, dist, { recursive: true, filter: (f) => f !== index });
  fs.copyFileSync(index, path.join(dist, "index.html"));
  for (const f of fs.readdirSync(dist, { recursive: true, withFileTypes: true })) {
    const at = path.join(f.parentPath, f.name);
    if (f.isFile() && !fs.existsSync(path.join(from, path.relative(dist, at)))) fs.rmSync(at, { force: true });
  }
  fs.rmSync(from, { recursive: true, force: true, maxRetries: 5 });
}

// ---- what the user has switched on. Read only: these are T3 Code's own trust switches

const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
/** True once the user chose this folder with View > Use Custom Frontend. */
export function trusted(dist) {
  const chosen = readJson(path.join(t3Home(), "userdata/desktop-settings.json"))?.customFrontend?.directory;
  return typeof chosen === "string" && real(chosen) === real(dist);
}

/** As short as T3 Code's own box takes it, and then the same on every computer. */
export function shortPath(dist) {
  const at = path.relative(os.homedir(), dist);
  return at.startsWith("..") || path.isAbsolute(at) ? dist : `~/${at.replace(/\\/g, "/")}`;
}
