// Wildcard end-to-end: its idea in plans and builds, limits, switches, CLI, server and turn counts.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { startServer } from "../server.mjs";
import { localFetch, project, script, sized, swarm, write } from "./fake-swarm.mjs";

const claim = (text) => ({ text, how: "checked", basis: "measured" });
const answer = (decision, claims = [claim("A holds")], o = {}) => ({ decision, why: "Sound.", claims, rejected: [], unsure: [], next: [], ...o });
const held = (...states) => () => ({ verdicts: states.map((state, i) => ({ n: i + 1, state, how: "checked" })) });
const plan = { config: { mode: "plan" } };
const info = (t3, name) => t3.seen.find((s) => s.name === name);
const effortOf = (t3, name) => info(t3, name)?.model.options?.[0]?.value;

test("plan mode: Wildcard runs at medium on another family, its bold idea reaches settle and keeps scripts, and passing adds no settle", async () => {
  let sawWild = "";
  const bold = await swarm({
    ...sized("small"),
    lead: ({ dir }) => answer("Keep cache.", [claim("Cache helps")], { worktree: dir }),
    check: held("held"),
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
    "check again": held("held"),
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
    check: held("held"),
    wildcard: () => ({}),
  }, {}, plan);
  assert.equal(pass.out.ok, true, JSON.stringify(pass.out));
  assert.ok(pass.names.includes("wildcard"));
  assert.ok(!pass.names.includes("settle"), pass.names.join(","));
  assert.ok(!pass.events.some((e) => e.type === "debate" && e.from === "Wildcard"));
});

test("build mode: the idea comes before anything is built, the Lead takes it or says why not, and nothing is built twice", async () => {
  const idea = { idea: "Add with one reduce", whyBetter: "Any number of arguments for free", disprove: "It is slower", cheapTest: "time it" };
  for (const stance of ["agree", "dispute"]) {
    const { out, t3, names, events } = await swarm({
      ...sized("normal"), wildcard: () => idea,
      settle: ({ brief }) => {
        const { questions: _, ...small } = script()({ name: "lead" }), n = Number(/(\d+)\. Wildcard \(refine\) on a bold alternative: Add with one reduce/.exec(brief)[1]);
        return { ...small, contract: stance === "agree" ? "src/add.js exports add(...numbers), one reduce" : small.contract, rulings: [{ n, stance, text: "Because." }] };
      },
    });
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.ok(names.indexOf("wildcard") < names.indexOf("1-core add 0"), names.join());
    assert.equal(names.filter((x) => x.startsWith("1-core")).length, 1, "one build");
    assert.equal(/one reduce/.test(info(t3, "1-core add 0").brief), stance === "agree");
    assert.ok(events.some((e) => e.type === "debate" && e.from === "Lead" && e.to === "Wildcard" && e.stance === stance));
  }
});

test("Wildcard failure or usage limit never retries or escalates to a second model in plan or build mode", async () => {
  const council = { ...sized("small"), lead: ({ dir }) => answer("Use A.", [claim("A holds")], { worktree: dir }), check: held("held") };
  try {
    for (const reason of ["boom", "Claude usage limit reached"]) {
      const broken = () => { throw new Error(reason); };
      for (const [mode, over] of [["build", sized("normal")], ["plan", council]]) {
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
  const planAgents = { ...sized("small"), lead: ({ dir }) => answer("Use A.", [claim("A holds")], { worktree: dir }), check: held("held") };
  const planOn = await swarm(planAgents, {}, { config: { mode: "plan", wildcard: true } });
  const planOff = await swarm(planAgents, {}, { config: { mode: "plan", wildcard: false } });
  assert.equal(planOn.names.filter((n) => n === "wildcard").length, 1);
  assert.equal(planOff.names.filter((n) => n === "wildcard").length, 0);
  assert.equal(planOn.names.length, planOff.names.length + 1, `plan turns: on=${planOn.names.length}, off=${planOff.names.length}`);

  const buildAgents = { ...sized("normal") };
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
