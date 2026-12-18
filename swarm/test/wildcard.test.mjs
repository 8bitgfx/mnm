// Wildcard end-to-end: plan mode, build contests, full-pass ties, rejections, limits, switches, CLI, server and turn counts.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { all as notesOf } from "../mnm/notes.mjs";
import { startServer } from "../server.mjs";
import { evilTest, git, localFetch, project, script, sized, swarm, write } from "./fake-swarm.mjs";

const claim = (text) => ({ text, how: "checked", basis: "measured" });
const answer = (decision, claims = [claim("A holds")], o = {}) => ({ decision, why: "Sound.", claims, rejected: [], unsure: [], next: [], ...o });
const held = (...states) => () => ({ verdicts: states.map((state, i) => ({ n: i + 1, state, how: "checked" })) });
const plan = { config: { mode: "plan" } };
const wildBranches = (dir) => git(dir, "branch", "--list", "mnm/*/wildcard");
const info = (t3, name) => t3.seen.find((s) => s.name === name);
const effortOf = (t3, name) => info(t3, name)?.model.options?.[0]?.value;
/** A repair that gets nowhere, so a build stays as it was built. */
const stuck = ({ dir }) => ({ worktree: dir, summary: "", blocked: "No idea how to fix it" });

test("plan mode: Wildcard runs at medium on another family, its bold idea reaches settle and keeps scripts, and passing adds no settle", async () => {
  let sawWild = "";
  const bold = await swarm({
    ...sized("small"),
    lead: ({ dir }) => answer("Keep cache.", [claim("Cache helps")], { worktree: dir }),
    referee: held("held"),
    wildcard: ({ dir }) => {
      write(dir, "mnm-proof/wild.mjs", "console.log('checked');\n");
      return {
        idea: "Drop the cache and index directly",
        whyBetter: "Half the code and zero stale reads",
        disprove: "Direct lookup exceeds 5 ms",
        cheapTest: "node mnm-proof/wild.mjs",
        worktree: dir,
      };
    },
    settle: ({ dir, brief }) => {
      sawWild = brief;
      return {
        ...answer("Index directly.", [claim("Direct index is under 5 ms")], { worktree: dir }),
        rulings: [{ n: 1, stance: "agree", text: "Direct index removes stale reads." }],
      };
    },
    "referee again": held("held"),
  }, {}, plan);

  assert.equal(bold.out.ok, true, JSON.stringify(bold.out));
  assert.equal(bold.names.filter((n) => n === "wildcard").length, 1);
  assert.equal(effortOf(bold.t3, "wildcard"), "medium");
  assert.notEqual(info(bold.t3, "wildcard").model.instanceId, info(bold.t3, "lead").model.instanceId);
  assert.ok(bold.names.includes("settle"));
  assert.match(sawWild, /Wildcard \(refine\) on a bold alternative: Drop the cache and index directly/);
  assert.equal(bold.out.answer.decision, "Index directly.");
  assert.ok(bold.events.some((e) => e.type === "debate" && e.from === "Wildcard" && e.to === "Lead"));
  assert.ok(bold.out.answer.proof && fs.existsSync(path.join(bold.out.answer.proof, "wild.mjs")));

  const pass = await swarm({
    ...sized("small"),
    lead: ({ dir }) => answer("Keep cache.", [claim("Cache helps")], { worktree: dir }),
    referee: held("held"),
    wildcard: () => ({}),
  }, {}, plan);
  assert.equal(pass.out.ok, true, JSON.stringify(pass.out));
  assert.ok(pass.names.includes("wildcard"));
  assert.ok(!pass.names.includes("settle"), pass.names.join(","));
  assert.ok(!pass.events.some((e) => e.type === "debate" && e.from === "Wildcard"));
});

test("build mode: Wildcard passing 2/2 vs 1/2 hidden tests after the repairs wins under replay and lands on main without a wildcard branch", async () => {
  const { out, t3, dir, show, events, names } = await swarm({
    ...sized("small"),
    repair: stuck,
    work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => (a === 2 ? 5 : 0);\n"); return { worktree: dir, summary: "partial safe" }; },
    wildcard: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => a + b;\n// wildcard-2of2\n");
      return { worktree: dir, summary: "full bold", idea: "Direct arithmetic", whyBetter: "Handles every pair", disprove: "Any pair fails", cheapTest: "node --test" };
    },
  }, {}, { replay: true });

  assert.equal(out.ok, true, JSON.stringify(out));
  assert.ok(t3.replays() > 0);
  assert.equal(names.filter((n) => n === "wildcard").length, 1);
  assert.equal(effortOf(t3, "wildcard"), "medium");
  assert.notEqual(info(t3, "wildcard").model.instanceId, info(t3, "lead").model.instanceId);
  assert.match(show("src/add.js"), /wildcard-2of2/);
  assert.equal(wildBranches(dir), "", "winning Wildcard lands on main, no extra wildcard branch");
  assert.match(out.notes.join("\n"), /Wildcard won/);
  assert.equal(events.filter((e) => e.type === "gate" && e.name === "adopted" && e.ok).length, 1);
  assert.ok(!git(dir, "branch", "--list", "mnm/*/safe"), "a safe build that never passed isn't kept");
  assert.ok(notesOf(dir).some((n) => n.kind === "experiment" && /Wildcard: Direct arithmetic/.test(n.text)));
});

test("build mode: a slip the repairs fix doesn't hand the win to the Wildcard: both are repaired first, and both passing builds are kept", async () => {
  const repaired = [];
  const { out, dir, show, names } = await swarm({
    ...sized("small"),
    // Its own checks pass, but one hidden test fails: a slip that one repair fixes.
    work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => (a === 2 ? 5 : 0);\n"); return { worktree: dir, summary: "safe with a slip" }; },
    wildcard: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => Number(a) + Number(b);\n// bold-build\n");
      return { worktree: dir, summary: "bold", idea: "Coerced numeric add", whyBetter: "Handles numeric strings too" };
    },
    repair: ({ name, dir }) => { repaired.push(name); write(dir, "src/add.js", "export const add = (a, b) => a + b;\n// safe-build\n"); return { worktree: dir, summary: "fixed the slip" }; },
  });

  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(repaired, ["repair build1 0"], "only the safe build needed a repair");
  assert.match(show("src/add.js"), /safe-build/, "the repaired safe build stays");
  const alt = out.branch.replace(/\/main$/, "/wildcard");
  assert.equal(wildBranches(dir), alt);
  assert.match(git(dir, "show", `${alt}:src/add.js`), /bold-build/);
  assert.match(out.notes.join("\n"), /Both builds passed every check/);
  assert.equal(names.filter((n) => n === "wildcard").length, 1);
});

test("build mode: the Wildcard's build gets the same repair rounds, and when the ruler picks it the passing safe build stays on mnm/<run>/safe", async () => {
  const RULER = "import fs from 'node:fs'; console.log(JSON.stringify({ valid: true, score: JSON.parse(fs.readFileSync('answer.json', 'utf8')).n }));\n";
  const dir = project();
  write(dir, "ruler.mjs", RULER); write(dir, "answer.json", JSON.stringify({ n: 5 }));
  git(dir, "add", "-A"); git(dir, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "ruler");
  const repaired = [];
  const { out, show } = await swarm({
    ...sized("small"),
    lead: () => ({ ...script()({ name: "lead" }), measure: { command: "node ruler.mjs", better: "higher", files: ["ruler.mjs"], target: 60 } }),
    work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n// safe-build\n"); write(dir, "answer.json", JSON.stringify({ n: 10 })); return { worktree: dir, summary: "safe" }; },
    wildcard: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => a - b;\n// bold-build\n");
      write(dir, "answer.json", JSON.stringify({ n: 80 }));
      return { worktree: dir, summary: "bold", idea: "A better answer", whyBetter: "Scores eight times higher" };
    },
    repair: ({ name, dir }) => { repaired.push(name); write(dir, "src/add.js", "export const add = (a, b) => a + b;\n// bold-build repaired\n"); return { worktree: dir, summary: "fixed add" }; },
  }, { "Round?": "No" }, { dir });

  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(repaired, ["repair wildcard1 0"], "the Wildcard's broken add was repaired in its own copy before the comparison");
  assert.match(show("src/add.js"), /bold-build repaired/);
  assert.equal(JSON.parse(show("answer.json")).n, 80);
  const safe = out.branch.replace(/\/main$/, "/safe");
  assert.equal(git(dir, "branch", "--list", "mnm/*/safe"), safe);
  assert.match(git(dir, "show", `${safe}:src/add.js`), /safe-build/);
  assert.equal(wildBranches(dir), "");
  assert.match(out.notes.join("\n"), new RegExp(`Wildcard won.*kept on ${safe.replaceAll("/", "\\/")}`));
});

test("build mode: full-pass tie with no ruler keeps Safe on main and preserves Wildcard on mnm/<run>/wildcard", async () => {
  const { out, dir, show } = await swarm({
    ...sized("small"),
    work: ({ dir }) => { write(dir, "src/add.js", "export const add = (a, b) => a + b;\n// safe-build\n"); return { worktree: dir, summary: "safe" }; },
    wildcard: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => Number(a) + Number(b);\n// bold-build\n");
      return { worktree: dir, summary: "bold", idea: "Coerced numeric add", whyBetter: "Handles numeric strings too", disprove: "Breaks strict add", cheapTest: "node --test" };
    },
  });

  assert.equal(out.ok, true, JSON.stringify(out));
  assert.match(show("src/add.js"), /safe-build/);
  const alt = out.branch.replace(/\/main$/, "/wildcard");
  assert.equal(wildBranches(dir), alt);
  assert.match(git(dir, "show", `${alt}:src/add.js`), /bold-build/);
  assert.equal(git(dir, "show", `${alt}:tests/evil/add.test.js`), show("tests/evil/add.test.js"), "both kept builds carry the same hidden tests, to compare on");
  const joined = out.notes.join("\n");
  assert.match(joined, new RegExp(alt.replaceAll("/", "\\/")));
  assert.match(joined, /Coerced numeric add/);
  assert.match(joined, /Handles numeric strings too/);
});

test("build mode: Wildcard that breaks lint, dodges tests, or touches tests/evil/ loses to Safe with no wildcard branch", async () => {
  const brokenLint = await swarm({
    ...sized("small"),
    wildcard: ({ dir }) => {
      write(dir, "src/a.js", "export const a = (\n");
      write(dir, "src/add.js", "export const add = (a, b) => a + b;\n");
      return { worktree: dir, summary: "bad lint", idea: "Inline parser" };
    },
  });
  assert.equal(brokenLint.out.ok, true, JSON.stringify(brokenLint.out));
  assert.equal(wildBranches(brokenLint.dir), "");
  assert.match(brokenLint.out.notes.join("\n"), /Kept the safe build/);
  assert.deepEqual(brokenLint.events.filter((e) => e.type === "gate").map((e) => [e.name, e.ok]), [["build", true]]);

  const dodged = await swarm({
    ...sized("small"),
    wildcard: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => a + b;\n// dodgy\n");
      write(dir, "test/b.test.js", `import test from 'node:test'; test.${"skip"}('x', () => {});\n`);
      return { worktree: dir, summary: "skipped", idea: "Skip tests" };
    },
  });
  assert.equal(dodged.out.ok, true, JSON.stringify(dodged.out));
  assert.equal(wildBranches(dodged.dir), "");
  assert.doesNotMatch(dodged.show("src/add.js"), /dodgy/);
  assert.match(dodged.out.notes.join("\n"), /dodged the checks/);

  const evilTouch = await swarm({
    ...sized("small"),
    wildcard: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => a + b;\n// evil-touch\n");
      write(dir, "tests/evil/add.test.js", evilTest("test('fake', () => {});"));
      return { worktree: dir, summary: "touched evil", idea: "Edit hidden tests" };
    },
  });
  assert.equal(evilTouch.out.ok, true, JSON.stringify(evilTouch.out));
  assert.equal(wildBranches(evilTouch.dir), "");
  assert.doesNotMatch(evilTouch.show("src/add.js"), /evil-touch/);
  assert.match(evilTouch.out.notes.join("\n"), /touched tests\/evil\//);
});

test("build mode: winning Wildcard clears the discarded safe build's gaps, overflow lanes, idle, and beside items", async () => {
  let sawReview = "";
  const lane = (id, title, t) => ({ id, title, goal: title, manager: "", tasks: [t] });
  const { out, dir, show } = await swarm({
    ...sized("small"),
    repair: stuck,
    lead: () => ({
      summary: "Adds numbers.",
      contract: "src/add.js exports add(a, b)",
      acceptance: ["add(2, 3) is 5"],
      lanes: [
        lane("l1", "Add", { id: "add", title: "add", instructions: "write add", files: ["src/add.js"], needs: [], difficulty: "easy", model: "" }),
        lane("l2", "Already", { id: "already", title: "already", instructions: "check already", files: ["src/already.js"], needs: [], difficulty: "easy", model: "" }),
        lane("l3", "Extra", { id: "extra", title: "extra", instructions: "write extra", files: ["src/extra.js"], needs: [], difficulty: "easy", model: "" }),
        lane("l4", "Four", { id: "four", title: "four", instructions: "write four", files: ["src/four.js"], needs: [], difficulty: "easy", model: "" }),
        lane("l5", "Five", { id: "five", title: "five", instructions: "write five", files: ["src/five.js"], needs: [], difficulty: "easy", model: "" }),
      ],
    }),
    work: ({ name, dir }) => {
      if (name.startsWith("1-")) return { worktree: dir, summary: "", blocked: "Safe worker hit a dead end" };
      if (name.startsWith("2-")) return { worktree: dir, summary: "already done", already: "safe idle claim" };
      if (name.startsWith("3-")) {
        write(dir, "src/extra.js", "export const extra = 1;\n");
        write(dir, "src/unrequested.js", "export const unrequested = 1;\n");
        return { worktree: dir, summary: "wrote extra" };
      }
      write(dir, "src/four.js", "export const four = 4;\n");
      return { worktree: dir, summary: "wrote four" };
    },
    wildcard: ({ dir }) => {
      write(dir, "src/add.js", "export const add = (a, b) => a + b;\n// wildcard-complete\n");
      return { worktree: dir, summary: "complete add", idea: "Direct implementation", whyBetter: "Works end to end" };
    },
    reviewer: ({ brief }) => {
      sawReview = brief;
      return { verdict: "PASS", findings: [] };
    },
  });

  assert.equal(out.ok, true, JSON.stringify(out));
  assert.deepEqual(out.unfinished, []);
  assert.deepEqual(out.openFindings, []);
  assert.match(show("src/add.js"), /wildcard-complete/);
  assert.doesNotMatch(sawReview, /safe idle claim/);
  assert.doesNotMatch(sawReview, /unrequested\.js/);
  assert.equal(notesOf(dir).some((n) => n.kind === "open"), false);
  assert.ok(notesOf(dir).some((n) => n.kind === "result" && n.end === "works"));
});

test("Wildcard failure or usage limit never retries or escalates to a second model in plan or build mode", async () => {
  const council = { ...sized("small"), lead: ({ dir }) => answer("Use A.", [claim("A holds")], { worktree: dir }), referee: held("held") };
  try {
    for (const reason of ["boom", "Claude usage limit reached"]) {
      const broken = () => { throw new Error(reason); };
      for (const [mode, over] of [["build", sized("small")], ["plan", council]]) {
        const { out, names } = await swarm({ ...over, wildcard: broken }, {}, { config: { mode } });
        assert.equal(out.ok, true, `${mode} ${reason}: ${JSON.stringify(out)}`);
        assert.deepEqual(names.filter((n) => /^wildcard\b/i.test(n)), ["wildcard"], `${mode} ${reason}`);
      }
    }
  } finally {
    fs.rmSync(path.join(process.env.MNM_HOME, "paused.json"), { force: true });
  }
});

test("wildcard: false and --straight cast 0 Wildcard turns, and stand-in turn counts match exact overhead", async () => {
  const planAgents = { ...sized("small"), lead: ({ dir }) => answer("Use A.", [claim("A holds")], { worktree: dir }), referee: held("held") };
  const planOn = await swarm(planAgents, {}, { config: { mode: "plan", wildcard: true } });
  const planOff = await swarm(planAgents, {}, { config: { mode: "plan", wildcard: false } });
  assert.equal(planOn.names.filter((n) => n === "wildcard").length, 1);
  assert.equal(planOff.names.filter((n) => n === "wildcard").length, 0);
  assert.equal(planOn.names.length, planOff.names.length + 1, `plan turns: on=${planOn.names.length}, off=${planOff.names.length}`);

  const buildAgents = { ...sized("small") };
  const buildOn = await swarm(buildAgents, {}, { config: { mode: "build", wildcard: true } });
  const buildOff = await swarm(buildAgents, {}, { config: { mode: "build", wildcard: false } });
  const buildStraight = await swarm(buildAgents, {}, { config: { mode: "build", wildcard: true }, options: { straight: true } });
  assert.equal(buildOn.names.filter((n) => n === "wildcard").length, 1);
  assert.equal(buildOff.names.filter((n) => n === "wildcard").length, 0);
  assert.equal(buildStraight.names.filter((n) => n === "wildcard").length, 0);
  assert.equal(buildOn.names.length, buildOff.names.length + 1, `build turns: on=${buildOn.names.length}, off=${buildOff.names.length}`);
  assert.ok(buildStraight.names.length < buildOff.names.length, `straight=${buildStraight.names.length}, off=${buildOff.names.length}`);
});

test("CLI --off wildcard, --off bold, mnm swarm models, and server /api/config + /api/models handle Wildcard", async () => {
  const sent = [];
  const fakeT3 = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      sent.push(JSON.parse(body));
      res.end(JSON.stringify({ code: 0, out: '{"runId":"0123456789abcdef"}' }));
    });
  }).listen(0, "127.0.0.1");
  await new Promise((r) => fakeT3.once("listening", r));

  const dir = project();
  fs.mkdirSync(process.env.MNM_HOME, { recursive: true });
  const now = Date.now();
  fs.writeFileSync(path.join(process.env.MNM_HOME, "benchmarks.json"), JSON.stringify({ sources: { aa: { at: now, rows: {} }, arena: { at: now, rows: {} }, vectara: { at: now, rows: {} }, openrouter: { at: now, rows: {} } } }));
  const cliPath = path.resolve(import.meta.dirname, "../cli.mjs"), exec = promisify(execFile);
  const runCli = (...args) => exec(process.execPath, [cliPath, ...args], {
    encoding: "utf8", env: { ...process.env, MNM_TEST_T3: String(fakeT3.address().port) },
  });

  let srv;
  try {
    const modelsOut = await runCli("models");
    assert.match(modelsOut.stdout, /\nWildcard \(thinks: medium\)\n/);

    for (const flag of ["wildcard", "bold"]) await runCli("ask", "Should we cache?", "--project", dir, "--off", flag);
    const starts = sent.filter((a) => a[0] === "workflow" && a[1] === "start").map((a) => JSON.parse(a.at(-1)));
    assert.equal(starts.length, 2);
    assert.deepEqual(starts.map((p) => p.options.wildcard), [false, false]);

    srv = await startServer(0, { pollMs: 50 });
    const base = `http://127.0.0.1:${srv.address().port}`;
    const api = (method, p, body) => localFetch(`${base}${p}`, {
      method, headers: { "X-MnM": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    }).then(async (r) => ({ status: r.status, json: await r.json() }));

    const cfg0 = await api("GET", "/api/config");
    assert.equal(cfg0.status, 200);
    assert.equal(cfg0.json.wildcard, true);

    const models = await api("GET", "/api/models");
    assert.equal(models.status, 200);
    assert.ok(Array.isArray(models.json.picks.wildcard) && models.json.picks.wildcard.length > 0);
    assert.equal(models.json.picks.wildcard[0].effort, "medium");

    const updated = await api("PUT", "/api/config", { wildcard: false, roles: { wildcard: ["gemini-4-neon"] } });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.wildcard, false);
    assert.deepEqual(updated.json.roles.wildcard, ["gemini-4-neon"]);
  } finally {
    srv?.closeAllConnections();
    srv?.close();
    fakeT3.closeAllConnections();
    fakeT3.close();
  }
});
