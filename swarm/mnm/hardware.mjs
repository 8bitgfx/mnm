// What this computer has, in one line for whoever writes or runs heavy things here: nobody uses a graphics card they don't know about.
import { execFile } from "node:child_process";
import os from "node:os";

const GB = 1024 ** 3;
/** NVIDIA cards as [{ name, total, free }] in GB. Its own tool comes with the driver; without one there is nothing to say. */
export const cards = () => new Promise((done) => execFile("nvidia-smi", ["--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"], { timeout: 5000, windowsHide: true }, (e, out) => done(e ? [] : cardsIn(out))));
export const cardsIn = (out) => out.split(/\r?\n/).map((l) => l.split(",").map((x) => x.trim())).filter((x) => x.length === 3 && Number(x[1]) > 0).map(([name, total, free]) => ({ name, total: Math.round(total / 1024), free: Math.round(free / 1024) }));

export async function hardware({ cores = os.availableParallelism(), total = os.totalmem(), free = os.freemem(), gpus } = {}) {
  gpus ??= await cards();
  const apple = process.platform === "darwin" && process.arch === "arm64" ? ["an Apple GPU that shares this memory (Metal)"] : [];
  return [`${cores} CPU threads`, `${Math.round(total / GB)} GB memory (${Math.round(free / GB)} free now)`, ...gpus.map((g) => `${g.name} with ${g.total} GB (${g.free} free now)`), ...apple].join(", ");
}
