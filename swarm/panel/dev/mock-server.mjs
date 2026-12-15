// Development fixture: speaks the SWARM.md contract on 127.0.0.1:47821 with canned data.
// Run: PORT=47822 SCENE=ask node swarm/panel/dev/mock-server.mjs   (SCENE: idle, plan, build, ask, done)
import fs from "node:fs";
import http from "node:http";

const PORT = Number(process.env.PORT ?? 47821);
const RUN = "2026-12-15T09-00-00-login";
const t = (s) => new Date(Date.parse("2026-12-15T09:00:00Z") + s * 1000).toISOString();
const O = "claudeAgent:claude-opus-5-5", G = "antigravity:gemini-4-neon", S5 = "claudeAgent:claude-sonnet-5-5", D = "opencode:opencode/deepseek-v4.1-flash-free", A = "codex:gpt-5.6-sol", K = "opencode:opencode/kimi-k3";
const lanes = [
  { id: "api", title: "API", goal: "Login routes", tasks: [{ id: "a1", title: "Login route" }, { id: "a2", title: "Reset route" }, { id: "a3", title: "Log out" }] },
  { id: "ui", title: "Screens", goal: "Login screens", tasks: [{ id: "u1", title: "Login form" }, { id: "u2", title: "Reset form" }] },
  { id: "mail", title: "Email", goal: "Reset email", tasks: [{ id: "m1", title: "Email text" }, { id: "m2", title: "Send email" }] },
];
const job = (at, job, lane, label, model, state, plain, seconds) => ({ at: t(at), type: "job", job, lane, label, model, state, plain, seconds, why: "Best score for this kind of job: 74 coding, 74% quota left" });
const ask = { type: "question", id: "q1", wait: "ask-q1", title: "How should people log in?", choices: ["Email and password", "A link by email", "You decide"] };
const script = [
  ["plan", { at: t(0), type: "start", goal: "Add email login with a reset flow", project: "C:\\code\\shop", branch: "mnm/email-login", runId: "wf_8f3a", plain: "Started." }],
  ["plan", { at: t(2), type: "phase", phase: "questions", plain: "Thinking about what to ask you." }],
  ["plan", { at: t(8), type: "said", who: "Questioner", role: "council", model: G, ok: true, plain: "I need to know how people should log in before we start." }],
  ["plan", { at: t(20), type: "phase", phase: "plan", plain: "Planning." }],
  ["plan", { at: t(21), type: "thinking", who: "Lead", model: O }],
  ["plan", { at: t(24), type: "said", who: "Scout", role: "council", model: A, ok: true, plain: "Your project already has a user table, so we can reuse it." }],
  ["ask", { at: t(25), ...ask, state: "open", plain: "Question for you." }],
  ["ask", { at: t(25), ...ask, id: "q2", wait: "ask-q2", title: "Should it remember people?", choices: ["Yes, for a month", "No", "You decide"], state: "open" }],
  ["build", { at: t(26), ...ask, state: "answered", choice: "A link by email" }],
  ["build", { at: t(26), ...ask, id: "q2", wait: "ask-q2", title: "Should it remember people?", state: "answered", choice: "You decide" }],
  ["build", { at: t(30), type: "said", who: "Lead", role: "council", model: O, ok: true, plain: "We split the work into three parts." }],
  ["build", { at: t(34), type: "plan", summary: "Three parts.", lanes, plain: "The plan is ready." }],
  ["build", { at: t(36), type: "phase", phase: "build", plain: "Building." }],
  ["build", { at: t(37), type: "said", who: "API manager", role: "manager", model: S5, ok: true, plain: "Login comes first, then reset." }],
  ["build", { at: t(37), type: "said", who: "Email manager", role: "manager", model: G, ok: true, plain: "The email text is easy, so a free model can do it." }],
  ["build", { at: t(38), type: "thinking", who: "Screens manager", model: O }],
  ["build", job(40, "a1", "api", "Login route", D, "done", "The login page now works.", 92)],
  ["build", job(41, "a2", "api", "Reset route", S5, "working", "Started on password reset.")],
  ["build", job(42, "m1", "mail", "Email text", K, "done", "The reset email is written.", 41)],
  ["build", job(43, "m2", "mail", "Send email", D, "failed", "The email did not send.", 60)],
  ["build", job(44, "u1", "ui", "Login form", A, "working", "Drawing the login form.")],
  ["done", job(90, "a2", "api", "Reset route", S5, "done", "Password reset works.", 120)],
  ["done", job(91, "u1", "ui", "Login form", A, "done", "The login form is ready.", 70)],
  ["done", job(92, "u2", "ui", "Reset form", D, "done", "The reset form is ready.", 50)],
  ["done", job(93, "a3", "api", "Log out", D, "done", "Log out works.", 30)],
  ["done", job(94, "m2", "mail", "Send email", S5, "done", "The email now sends.", 80)],
  ["done", { at: t(120), type: "phase", phase: "review" }],
  ["done", { at: t(130), type: "said", who: "Harsh test writer", role: "council", model: A, ok: true, plain: "I could not break it." }],
  ["done", { at: t(140), type: "said", who: "Reviewer", role: "council", model: O, ok: true, plain: "No real bugs found." }],
  ["done", { at: t(150), type: "said", who: "Referee", role: "council", model: G, ok: true, plain: "It does what you asked." }],
  ["done", { at: t(160), type: "gate", name: "final", ok: true, results: ["types", "lint", "tests", "harsh tests"].map((name) => ({ name, ok: true })) }],
  ["done", { at: t(312), type: "end", ok: true, branch: "mnm/email-login", summary: "Done", unfinished: [], openFindings: [], plain: "All done." }],
];
const SCENES = ["idle", "plan", "ask", "build", "done"];
const scene = SCENES.indexOf(process.env.SCENE ?? "build");
const events = script.filter(([s]) => SCENES.indexOf(s) <= scene).map(([, e]) => e);
const config = {
  roles: { council: ["claude-opus-*", "gemini-*"], manager: ["claude-sonnet-*", "gemini-*"], worker: ["*deepseek*", "*kimi*", "claude-sonnet-*", "gpt-*"] },
  effort: { council: "max", manager: "high", worker: { easy: "low", medium: "medium", hard: "high" } },
  quotaFloor: { council: 30, manager: 20, worker: 5 }, providers: { codex: true }, freeModels: true, workers: 4, askTimeout: "30 minutes",
};
const row = (id, free = false) => ({ id, provider: id.split(":")[0], free });
const pick = (id) => ({ id, score: 0.8, why: "Best score" });
const models = () => ({
  providers: [
    { id: "claudeAgent", name: "Claude", quota: { left: 82 } },
    { id: "codex", name: "Codex", quota: { left: 12 } },
    { id: "antigravity", name: "Antigravity", quota: { left: 35 } },
    { id: "opencode", name: "OpenCode", quota: null },
  ].map((p) => ({ ...p, enabled: config.providers[p.id] !== false })),
  models: [row(O), row(S5), row(G), row(A), row(D, true), row(K)],
  picks: { council: [pick(O), pick(G)], manager: [pick(S5), pick(G)], easy: [pick(D), pick(K)], medium: [pick(D)], hard: [pick(S5), pick(A)] },
});

const clients = new Set();
const push = (event) => { events.push(event); for (const c of clients) c.write(`data: ${JSON.stringify({ run: RUN, event })}\n\n`); };
const summary = () => ({ id: RUN, runId: "wf_8f3a", goal: events[0].goal, project: events[0].project, startedAt: events[0].at, endedAt: events.find((e) => e.type === "end")?.at ?? null, phase: [...events].reverse().find((e) => e.type === "phase")?.phase ?? null, ok: events.find((e) => e.type === "end")?.ok ?? null });

http.createServer((req, res) => {
  const origin = req.headers.origin;
  if (origin) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); }
  if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, X-MnM" }); return res.end(); }
  const p = new URL(req.url, "http://x").pathname;
  const json = (d, s = 200) => { res.writeHead(s, { "Content-Type": "application/json" }); res.end(JSON.stringify(d)); };
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const data = body ? JSON.parse(body) : {};
    if (p === "/") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end(fs.readFileSync(new URL("../../panel.html", import.meta.url))); }
    if (p === "/api/pick-folder") return json({ path: "C:\\code\\picked" });
    if (p === "/api/health") return json({ ok: true, version: "fixture" });
    if (p === "/api/runs" && req.method === "GET") return json(events.length ? [summary()] : []);
    if (p === `/api/runs/${RUN}`) return json({ id: RUN, events });
    if (p === "/api/models") return json(models());
    if (p === "/api/config" && req.method === "GET") return json(config);
    if (p === "/api/config") { for (const [k, v] of Object.entries(data)) config[k] = v && typeof v === "object" && !Array.isArray(v) ? { ...config[k], ...v } : v; return json(config); }
    if (p === "/api/stream") { res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" }); res.write(": hello\n\n"); clients.add(res); res.on("close", () => clients.delete(res)); return; }
    if (p === `/api/runs/${RUN}/answer`) { push({ at: new Date().toISOString(), type: "question", id: data.wait.replace("ask-", ""), wait: data.wait, title: ask.title, state: "answered", choice: data.choice }); return json({ ok: true }); }
    if (p === `/api/runs/${RUN}/cancel`) { push({ at: new Date().toISOString(), type: "end", ok: false, branch: "mnm/email-login", summary: "Cancelled from the Swarm Inspector", unfinished: ["Reset route"], droppedTests: [], openFindings: [] }); return json({ ok: true }); }
    if (p === "/api/runs" && req.method === "POST") return json({ ok: true }, 202);
    json({ error: "Not found" }, 404);
  });
}).listen(PORT, "127.0.0.1", () => console.log(`fixture on http://127.0.0.1:${PORT}`));
