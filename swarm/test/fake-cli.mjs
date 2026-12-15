// Stands in for the T3 command line in tests. It knows the error of a thread, from thread-errors.json in MNM_HOME.
import fs from "node:fs";
import path from "node:path";

const [what, how, id] = process.argv.slice(2);
if (what !== "thread" || how !== "show") process.exit(1);
let errors = {};
try { errors = JSON.parse(fs.readFileSync(path.join(process.env.MNM_HOME, "thread-errors.json"), "utf8")); } catch {}
console.log(JSON.stringify({ thread: { id }, messages: [], error: errors[id] ?? null }));
