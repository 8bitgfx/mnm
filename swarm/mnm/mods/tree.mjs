// The files of a mod: which there are, one hash over all of them, and a copy. A link is refused, never followed.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const MAX_FILES = 200, MAX_BYTES = 20 * 1024 * 1024;
/** Something is wrong with the mod, or with what was asked. `status` is for the server. */
export const refuse = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const gone = (at) => fs.rmSync(at, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });

/** Every file as "folder/name", in a fixed order. `git`: leaves out the .git folder of a mod that still is where it was made. */
export function filesOf(dir, { git = false } = {}) {
  const top = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!top?.isDirectory()) refuse(top?.isSymbolicLink() ? `${dir} is a link. Name the folder itself` : `There is no folder ${dir}`);
  const files = [];
  let bytes = 0;
  const into = (sub) => {
    for (const f of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const name = sub ? `${sub}/${f.name}` : f.name;
      if (git && name === ".git") continue;
      if (f.isDirectory()) { into(name); continue; }
      if (!f.isFile()) refuse(`${name} is a link or no plain file. A mod can't have those`);
      bytes += fs.lstatSync(path.join(dir, name)).size;
      if (files.push(name) > MAX_FILES) refuse(`A mod can have ${MAX_FILES} files, and this has more`);
      if (bytes > MAX_BYTES) refuse(`A mod can be ${MAX_BYTES / 1024 / 1024} MB, and this is bigger`);
    }
  };
  into("");
  return files.sort();
}

export function hashOf(dir, files = filesOf(dir)) {
  const hash = crypto.createHash("sha256");
  for (const f of files) { const bytes = fs.readFileSync(path.join(dir, f)); hash.update(`${JSON.stringify(f)} ${bytes.length}\n`).update(bytes); }
  return hash.digest("hex");
}

/** Puts exactly these files in `to`, in place of what is there. */
export function copy(from, to, files) {
  gone(to);
  fs.mkdirSync(to, { recursive: true });
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true });
    fs.copyFileSync(path.join(from, f), path.join(to, f));
  }
}

/** One git address, however it is written. */
export const same = (a, b) => { const plain = (x) => String(x ?? "").trim().toLowerCase().replace(/^(?:https:\/\/|ssh:\/\/(?:[^/@]*@)?|[\w.-]+@(?=[\w.-]+:))/, "").replace(":", "/").replace(/\/+$/, "").replace(/\.git$/, ""); return plain(a) === plain(b); };
