// P1: the Wildcard's prompt file.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { read, ROOT } from "./help.mjs";

test("P1 the prompt is there, under 3600 bytes, and swarm/mnm stays flat", () => {
  // "wildcard.md exists directly under swarm/mnm/ (flat), has LF-normalized byte length strictly under 3600 bytes"
  const size = Buffer.byteLength(read("swarm/mnm/wildcard.md"), "utf8"); // bytes, not characters
  assert.ok(size > 0 && size < 3600, `${size} bytes`);
  // "keep swarm/mnm/ completely flat (no subdirectories)"
  assert.deepEqual(fs.readdirSync(path.join(ROOT, "swarm/mnm"), { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => f.name), []);
});

test("P1 the prompt asks for all four parts of an idea, bans contrarians, and leaves the verdict to code and tests", () => {
  const text = read("swarm/mnm/wildcard.md");
  // "Every bold idea MUST state: idea, whyBetter, disprove, cheapTest"
  for (const field of ["idea", "whyBetter", "disprove", "cheapTest"]) assert.match(text, new RegExp(`\\b${field}\\b`), field);
  // "instructs Wildcard not to be contrarian for its own sake", "never disagree just to be different"
  assert.match(text, /contrarian|disagree|different|opposite/i);
  // "if the safe plan is already the boldest sound move, pass (return empty `idea`)"
  assert.match(text, /\bpass\b|\bempty\b/i);
  // "States that plain code, tests, and the Referee decide whether it wins; never touch `tests/evil/`"
  assert.match(text, /\bcode\b/i); assert.match(text, /\btests\b/i); assert.match(text, /Referee/i); assert.match(text, /tests\/evil/);
});
