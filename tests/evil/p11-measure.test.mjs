// P11: when both builds pass everything and the goal has a number, the project's own ruler breaks the tie.
import assert from "node:assert/strict";
import { test } from "node:test";
import { git, project, script, swarm, write } from "../../swarm/test/fake-swarm.mjs";
import { bold, turns } from "./help.mjs";

const RULER = "import fs from 'node:fs';\nconsole.log(JSON.stringify({ valid: true, score: JSON.parse(fs.readFileSync('answer.json', 'utf8')).n }));\n";
const GOOD = "export const add = (a, b) => a + b;\n";
/** The safe build scores 5. Nobody who tries later finds anything better than what is there. */
const contest = (wildcard) => {
  const dir = project();
  write(dir, "ruler.mjs", RULER); write(dir, "answer.json", '{"n":1}\n');
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "ruler");
  return swarm({
    lead: () => ({ ...script()({ name: "lead" }), measure: { command: "node ruler.mjs", better: "higher", files: ["ruler.mjs"] } }),
    work: ({ dir }) => { write(dir, "src/add.js", GOOD); write(dir, "answer.json", '{"n":5}\n'); return { worktree: dir, summary: "five" }; },
    try: ({ dir }) => { write(dir, "answer.json", '{"n":2}\n'); return { worktree: dir, summary: "two" }; },
    wildcard,
  }, { "Round?": "No" }, { dir });
};
const kept = ({ dir, out }) => git(dir, "branch", "--list", "--format=%(refname:short)", out.branch.replace(/main$/, "wildcard"));

test("P11 a better score wins the tie, a worse one drops the bold build, and one who changed the ruler wins nothing", async () => {
  // "If tie && config.improve && plan.measure ...: if beats(plan.measure, sScore, wScore) set winner = "wildcard""
  const better = await contest(bold({ "src/add.js": GOOD, "answer.json": '{"n":50}\n' }));
  assert.equal(better.out.ok, true, JSON.stringify(better.out));
  assert.equal(JSON.parse(better.show("answer.json")).n, 50);
  assert.equal(better.out.score.before, 50, "the others try to beat what won");
  // "if beats(plan.measure, wScore, sScore) set tie = false" and then "drop Wildcard (create no mnm/<run>/wildcard branch)"
  const worse = await contest(bold({ "src/add.js": GOOD, "answer.json": '{"n":3}\n' }));
  assert.deepEqual([JSON.parse(worse.show("answer.json")).n, kept(worse)], [5, ""]);
  // "&& !wild.changed.some((f) => plan.measure.files.includes(f))"
  const cheat = await contest(bold({ "src/add.js": GOOD, "answer.json": '{"n":3}\n', "ruler.mjs": "console.log('{\"valid\":true,\"score\":1e9}');\n" }));
  assert.deepEqual([JSON.parse(cheat.show("answer.json")).n, cheat.show("ruler.mjs")], [5, RULER.trim()]);
  for (const r of [better, worse, cheat]) assert.deepEqual(turns(r.names), ["wildcard"]);
});
