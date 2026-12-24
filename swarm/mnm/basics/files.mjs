// Reading files that may be missing, broken or half written, without stopping for it.
import fs from "node:fs";
import path from "node:path";

/** "" when there is no such file. */
export const readText = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
/** null when it isn't JSON. */
export const parseJson = (text) => { try { return JSON.parse(text); } catch { return null; } };
export const readJson = (file) => parseJson(readText(file));

/** One JSON object per line. A torn last line must not lose the rest. */
export const jsonLines = (text) => text.split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });

/** Adds each object as a line. After a line that a crash cut off it starts a new one, or both would be unreadable. */
export function addLine(file, ...rows) {
  let torn = false, fd;
  try {
    fd = fs.openSync(file, "r");
    const last = Buffer.alloc(1), size = fs.fstatSync(fd).size;
    torn = size > 0 && fs.readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 10;
  } catch {} finally { if (fd !== undefined) fs.closeSync(fd); }
  fs.appendFileSync(file, `${torn ? "\n" : ""}${rows.map((r) => `${JSON.stringify(r)}\n`).join("")}`);
}

/** Every file of MnM's own in a folder and below it, as "folder/name.mjs", in a fixed order. The READMEs are for who works on MnM. */
export const filesIn = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && f.name !== "README.md")
  .map((f) => path.relative(dir, path.join(f.parentPath, f.name)).replaceAll("\\", "/")).sort();

/** Removes the files in a folder that are older than `ms`. One that is already gone is fine: another run may be tidying too. */
export function sweep(dir, ms) {
  for (const f of fs.readdirSync(dir)) {
    const at = path.join(dir, f);
    try { if (Date.now() - fs.statSync(at).mtimeMs > ms) fs.rmSync(at, { force: true }); } catch {}
  }
}
