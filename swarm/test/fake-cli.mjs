// Stands in for the T3 command line in tests. It writes down what is sent to a thread, and knows the error of one, from thread-errors.json in MNM_HOME.
import fs from "node:fs";
import path from "node:path";

const [what, how, id] = process.argv.slice(2);
if (what === "thread" && how === "send") fs.appendFileSync(path.join(process.env.MNM_HOME, "sent.jsonl"), `${JSON.stringify(process.argv.slice(4))}\n`);
if (what !== "thread" || how !== "show") process.exit(how === "send" ? 0 : 1);
let errors = {};
try { errors = JSON.parse(fs.readFileSync(path.join(process.env.MNM_HOME, "thread-errors.json"), "utf8")); } catch {}
console.log(JSON.stringify({ thread: { id }, messages: [], error: errors[id] ?? null }));
