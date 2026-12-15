// A whole plan run and a whole build on a project that shares its notes.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { FOLDER, setSharing } from "../mnm/share.mjs";
import { git, project, swarm } from "./fake-swarm.mjs";

const answer = { decision: "Use a plain sum.", why: "Short.", claims: [], rejected: [], unsure: [], next: [] };

test("plan mode leaves its notes for the next commit, a build commits them on its own branch, and both merge", async () => {
  const dir = project(), head = git(dir, "rev-parse", "HEAD");
  await setSharing(dir, true);
  const plan = await swarm({ lead: ({ dir: worktree }) => ({ ...answer, worktree }), referee: () => ({ verdicts: [], missing: [] }) }, {}, { dir, config: { mode: "plan" } });
  assert.match(plan.out.notes.join(), /go along with your next commit/);
  assert.equal(git(dir, "status", "--porcelain"), `?? ${FOLDER}/`);
  assert.equal(git(dir, "rev-parse", "HEAD"), head);

  const { out, t3 } = await swarm({}, {}, { dir });
  assert.equal(out.ok, true, JSON.stringify(out));
  assert.doesNotMatch(out.notes.join(), /unsaved|changed during|could not be shared/);
  const added = git(dir, "diff", "--name-only", `${head}..${out.branch}`).split("\n");
  assert.equal(added.filter((f) => f.startsWith(`${FOLDER}/`)).length, 1);
  assert.equal(git(dir, "log", "-1", "--format=%s", out.branch), "Add MnM's notes");
  assert.doesNotMatch(out.size, new RegExp(`${added.length} files`), "the size is that of the work");
  assert.ok(!t3.seen.filter((s) => s.name === "reviewer").some((s) => s.brief.includes(FOLDER)));
  git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "merge", "-q", "--no-edit", out.branch);
  assert.ok(fs.readdirSync(path.join(dir, FOLDER)).length >= 3);

  // The next build starts from a commit that has them.
  const again = await swarm({}, {}, { dir });
  assert.doesNotMatch(JSON.stringify(again.out.notes), /unsaved/);
});
