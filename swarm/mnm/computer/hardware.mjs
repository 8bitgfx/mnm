// What this computer has, in one line for whoever writes or runs heavy things here: nobody uses a graphics card they don't know about.
import { execFile } from "node:child_process";
import os from "node:os";
import { look, mood } from "./presence.mjs";

const GB = 1024 ** 3;
const run = (cmd, args) => new Promise((done) => execFile(cmd, args, { timeout: 8000, windowsHide: true }, (e, out) => done(e ? "" : out)));
/** Not a card anybody can compute on. */
const NONE = /basic|virtual|remote|parsec|vmware|virtio|cirrus|aspeed|matrox|llvmpipe|display adapter/i;
/** Names of other cards, such as AMD or Intel. How much memory is free on them, nobody says in the same way everywhere. */
export const namesIn = (out) => [...new Set(out.split(/\r?\n/).map((l) => l.replace(/^.*(?:VGA compatible controller|3D controller|Display controller):\s*/, "").trim()).filter((l) => l && !NONE.test(l)))];
let others;
/** They don't change while MnM runs, so they are looked up once. */
const otherCards = () => (others ??= process.platform === "win32" ? run("powershell", ["-NoProfile", "-Command", "(Get-CimInstance Win32_VideoController).Name"]).then(namesIn)
  : process.platform === "linux" ? run("lspci", []).then((out) => namesIn(out.split("\n").filter((l) => /VGA|3D controller|Display controller/.test(l)).join("\n"))) : Promise.resolve([]));

/** NVIDIA cards as [{ name, total, free }] in GB. Its own tool comes with the driver; without one there is nothing to say. */
const cards = async () => {
  const nvidia = cardsIn(await run("nvidia-smi", ["--query-gpu=name,memory.total,memory.free", "--format=csv,noheader,nounits"]));
  return nvidia.length ? nvidia : (await otherCards()).map((name) => ({ name }));
};
export const cardsIn = (out) => out.split(/\r?\n/).map((l) => l.split(",").map((x) => x.trim())).filter((x) => x.length === 3 && Number(x[1]) > 0).map(([name, total, free]) => ({ name, total: Math.round(total / 1024), free: Math.round(free / 1024) }));

export async function hardware({ cores = os.availableParallelism(), total = os.totalmem(), free = os.freemem(), gpus, now } = {}) {
  gpus ??= await cards();
  if (!now) { await look(); now = mood(); }
  const apple = process.platform === "darwin" && process.arch === "arm64" ? ["an Apple GPU that shares this memory (Metal)"] : [];
  return [`${cores} CPU threads`, `${Math.round(total / GB)} GB memory (${Math.round(free / GB)} free now)`, ...gpus.map((g) => (g.total ? `${g.name} with ${g.total} GB (${g.free} free now)` : g.name)), ...apple].join(", ") + { away: ". Nobody is using it now, so take all of it", here: ". The user is working on it, so leave them a quarter", battery: ". It runs on battery, so run only what has to be" }[now];
}
