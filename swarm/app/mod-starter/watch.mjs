// Runs every few minutes. The last line it prints is what the panel shows.
import fs from "node:fs";

const { bavail, blocks, bsize } = fs.statfsSync(process.env.MNM_MOD_DATA ?? ".");
const free = Math.round((bavail * bsize) / 1e9), total = Math.round((blocks * bsize) / 1e9);
const level = free < 5 ? "bad" : free < 20 ? "warn" : "ok";
console.log(JSON.stringify({ level, text: `${free} GB of ${total} GB free`, data: { free, total } }));
