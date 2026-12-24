// One question to one model through T3 Code: what it is asked, what comes back, and that its thread doesn't stay open.
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { askT3 } from "../mnm/models/ask.mjs";

const m = { instanceId: "claudeAgent", model: "claude-haiku", effort: "low", effortId: "effort" };
const ask = (reply, options = {}) => {
  const seen = { rested: [] };
  const t3 = async (args, { input }) => { const at = args.indexOf("--output-schema"); Object.assign(seen, { args, input, schema: at < 0 ? null : JSON.parse(fs.readFileSync(args[at + 1], "utf8")) }); return JSON.stringify({ threadId: "t1", error: null, ...reply }); };
  return { seen, answer: askT3(m, "Is it so? sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789", { project: "p", t3, rest: async (x) => { seen.rested.push(x); }, ...options }) };
};

test("it goes through T3 Code with the model and its level, without keys, and its thread is put to rest", async () => {
  const schema = { type: "object" }, { seen, answer } = ask({ reply: "Yes.", output: { yes: true } }, { schema }), r = await answer;
  assert.deepEqual([r.text, r.output, r.thread], ["Yes.", { yes: true }, "t1"]);
  assert.match(seen.args.join(" "), /^thread start p - .*--provider claudeAgent --model claude-haiku --option effort=low .*--wait --json$/);
  assert.deepEqual(seen.schema, schema); assert.deepEqual(seen.rested, ["t1"]);
  assert.match(seen.input, /open no file[^]*Is it so\?/); assert.doesNotMatch(seen.input, /abcdefghijkl/);
});

test("no answer is an error with T3 Code's own words, and the thread is still put to rest", async () => {
  const bad = ask({ reply: "", error: "limit reached" }); await assert.rejects(bad.answer, /limit reached/); assert.deepEqual(bad.seen.rested, ["t1"]);
  await assert.rejects(ask({ reply: "I did it." }, { schema: {} }).answer, /no answer/, "words where data was asked for");
});
