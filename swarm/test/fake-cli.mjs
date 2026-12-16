// Stands in for the T3 command line in tests. It writes down what is sent to a thread, and knows the error of one, from thread-errors.json in MNM_HOME.
// With MNM_TEST_T3 (a port) it hands the whole command to the engine in live.mjs, which runs the real workflow.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";

if (process.env.MNM_TEST_T3) {
  await new Promise(() => {
    const req = http.request({ host: "127.0.0.1", port: process.env.MNM_TEST_T3, method: "POST" }, (res) => {
      let text = "";
      res.setEncoding("utf8").on("data", (c) => (text += c)).on("end", () => {
        const { code, out } = JSON.parse(text);
        (code ? process.stderr : process.stdout).write(`${out}\n`, () => process.exit(code));
      });
    });
    req.on("error", () => { console.error("Could not reach the T3 Code server. Is T3 Code open?"); process.exit(1); });
    req.end(JSON.stringify(process.argv.slice(2)));
  });
}

const [what, how, id] = process.argv.slice(2);
if (what === "thread" && how === "send") fs.appendFileSync(path.join(process.env.MNM_HOME, "sent.jsonl"), `${JSON.stringify(process.argv.slice(4))}\n`);
if (what !== "thread" || how !== "show") process.exit(how === "send" ? 0 : 1);
let errors = {};
try { errors = JSON.parse(fs.readFileSync(path.join(process.env.MNM_HOME, "thread-errors.json"), "utf8")); } catch {}
console.log(JSON.stringify({ thread: { id }, messages: [], error: errors[id] ?? null }));
