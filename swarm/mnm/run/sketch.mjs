// What a project looks like from outside, counted by code, so that the Dispatcher can size a job without opening anything.
import fs from "node:fs";
import path from "node:path";
import { listed, sources } from "../kit/code.mjs";

const lines = (text) => text.split("\n").length;

/** A few lines: how much code there is and where, and the files the goal names, with their length. Never fails. */
export async function sketch(dir, goal) {
  try {
    // The settings file is MnM's own, see context.mjs.
    const all = await listed(dir, (f) => f !== ".claude/settings.local.json"), code = new Map(await sources(dir)), folders = new Map();
    for (const [f, text] of code) {
      const top = f.includes("/") ? `${f.split("/")[0]}/` : "top folder", x = folders.get(top) ?? [0, 0];
      folders.set(top, [x[0] + 1, x[1] + lines(text)]);
    }
    const biggest = [...folders].sort((a, b) => b[1][1] - a[1][1]).slice(0, 8).map(([name, [n, l]]) => `${name} ${n} files, ${l} lines`);
    const text = goal.replace(/\\/g, "/");
    const named = all.filter((f) => new RegExp(`(^|[^\\w.-])${path.posix.basename(f).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w-])`).test(text) && path.posix.basename(f).includes("."))
      .sort((a, b) => text.includes(b) - text.includes(a)).slice(0, 12)
      .map((f) => `${f} (${lines(code.get(f) ?? fs.readFileSync(path.join(dir, f), "utf8"))} lines)`);
    return [`${all.length} files, ${code.size} of them code`, ...biggest, ...(named.length ? [`Named in the job: ${named.join(", ")}`] : [])];
  } catch { return []; }
}
