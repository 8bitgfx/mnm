// A made-up job on a hard question, for the README's pictures and for STORY=ml in mock-server.mjs: does a small model beat a big one, or did the test set leak? Example data, but its numbers fit each other:
// 5,000 test images. Our 100M gets 4,205 right (84.1%), the 4B 4,080 (81.6%). 312 images have a near-copy in the training data; there ours gets 309 right and the 4B 255.
// Without them 4,688 are left: 3,896 (83.1%) against 3,825 (81.6%), so the lead goes from 2.5 to 1.5 points. The 95% intervals fit a paired bootstrap in which the two disagree on about 11% of the images.
const O = "claudeAgent:claude-opus-5-5", S = "claudeAgent:claude-sonnet-5-5", G = "antigravity:gemini-4-neon", A = "codex:gpt-5.6-sol", D = "opencode:opencode/deepseek-v4.1-flash-free", K = "opencode:opencode/kimi-k3";
export const RUN = "2026-12-15T09-00-00-beat-the-4b", BRANCH = "mnm/beat-the-4b", GOAL = "Does our 100M model beat the 4B?";

const phase = (phase) => ({ type: "phase", phase });
const thinking = (who, model, step) => ({ type: "thinking", who, model, ...(step && { step }) });
const said = (who, model, plain) => ({ type: "said", who, role: "council", model, ok: true, plain });
const lanes = [
  { id: "splits", title: "Splits", goal: "A test set nobody trained on", tasks: [{ id: "d1", title: "Lock the test set" }, { id: "d2", title: "Look for copies" }] },
  { id: "scores", title: "Scores", goal: "Both models on the same images", tasks: [{ id: "m1", title: "Score the 4B" }, { id: "m2", title: "Score our 100M" }, { id: "m3", title: "Same settings" }] },
  { id: "stats", title: "Stats", goal: "Is the lead real?", tasks: [{ id: "s1", title: "Paired bootstrap" }, { id: "s2", title: "Each category" }] },
];
const job = (id, model, state, plain, seconds) => {
  const lane = lanes.find((l) => l.tasks.some((t) => t.id === id));
  return { type: "job", job: id, step: `${id} ${model}`, lane: lane.id, label: lane.tasks.find((t) => t.id === id).title, model, state, plain, ...(seconds && { seconds }), ...(state === "done" && { checks: [{ name: "test", ok: true }] }) };
};
export const question = { type: "question", id: "q1", wait: "ask-q1", who: "Lead", title: "What counts as a win: the average, or every category?", choices: ["The average", "Every category", "In my own words", "You decide"], timeout: "10 minutes" };
export const answered = (choice) => ({ ...question, state: "answered", choice });

const NAMES = ["types", "test", "harsh tests"];
export const checks = (...states) => ({ type: "checks", name: "build", checks: NAMES.map((name, i) => ({ name, state: states[i] ?? "wait", ...(states[i] === "now" && { percent: 55 }) })) });
const gate = (name, ok) => ({ type: "gate", name, ok, plain: ok ? "All automatic checks passed." : "A hidden test failed.", results: [
  { name: "types", ok: true, cmd: "mypy src" }, { name: "test", ok: true, cmd: "pytest -q", counts: { passed: 31, failed: 0 } },
  { name: "harsh tests", ok, cmd: "pytest -q tests/hidden", counts: { passed: ok ? 12 : 11, failed: ok ? 0 : 1 }, ...(!ok && { failing: ["tests/hidden/test_no_near_copies.py"] }) },
], ...(!ok && { problem: "312 of 5,000 test images have a near-copy in the training data" }) });

/** What happens, in order. A picture shows some of it at once and plays the rest. */
export const beats = {
  start: [
    { type: "start", mode: "build", steps: ["questions", "plan", "build", "join", "test", "review"], team: ["Questioner", "Lead", "Wildcard", "Checker"], goal: GOAL, project: "C:\\code\\refiner", branch: BRANCH, runId: "wf_1" },
    phase("questions"), thinking("Lead", O),
  ],
  ask: [question],
  answer: [answered("Every category")],
  council: [
    thinking("Questioner", G, "examine 1"), said("Questioner", G, "Could it win because it has seen the test images before?"),
    phase("plan"), thinking("Lead", O, "answer 1"), thinking("Wildcard", K), said("Wildcard", K, "Compare them image by image, not by two averages."),
  ],
  plan: [said("Lead", O, "First a clean test set, then the scores, then the statistics."), { type: "plan", summary: "Three parts.", lanes }],
  build: [
    phase("build"), job("d1", D, "working", "Locking the test set."), job("m1", S, "working", "Scoring the 4B."), job("m3", K, "working", "Comparing the settings."), thinking("Checker", A),
    job("d1", D, "done", "5,000 test images are locked.", 41), job("d2", D, "working", "Looking for copies."), job("m3", K, "done", "Same crops, same labels, same prompt.", 66), job("m2", S, "working", "Scoring ours."),
    job("d2", D, "done", "No exact copies in the training data.", 92), job("m1", S, "done", "The 4B gets 81.6%.", 540), job("s1", G, "working", "Running the bootstrap."),
    job("m2", S, "done", "Ours gets 84.1%.", 120), job("s2", K, "working", "Going through the categories."), job("s1", G, "done", "Ours leads by 2.5 points.", 58), job("s2", K, "done", "Ours leads in 8 of 10 categories.", 47),
    said("Checker", A, "My hidden tests are ready."),
  ],
  test: [phase("join"), phase("test")],
  fails: [gate("build", false)],
  ruling: [thinking("Judge", G), said("Judge", G, "The test is right: 312 test images have a near-copy in the training data.")],
  repair: [job("d2", S, "retrying", "Taking out the near-copies.")],
  repaired: [job("d2", S, "done", "312 near-copies are out, 4,688 images are left. Ours now leads by 1.5 points, not 2.5.", 210)],
  passes: [gate("build1", true)],
  review: [phase("review"), thinking("Checker", A)],
  end: [
    said("Checker", A, "I tried to explain the lead away and could not."), phase("done"),
    { type: "report", file: "report", path: "C:\\Users\\you\\.mnm\\runs\\beat-the-4b\\report.md", title: "100M against 4B", final: true, plain: "The report is ready." },
    { type: "end", ok: true, branch: BRANCH, summary: "Not in every category. Ours wins by 1.5 points on average, but the 4B is still ahead in 2 of 10.", unfinished: [], openFindings: [], plain: "All done." },
  ],
};
/** Everything up to and with this beat. */
export const upTo = (last) => { const all = Object.keys(beats); return all.slice(0, all.indexOf(last) + 1).flatMap((b) => beats[b]); };

export const report = { final: true, step: null, ok: true, title: "Our 100M against the 4B", verdict: "Done, and everything passed", blocks: [
  { kind: "bars", title: "Right answers, clean test set", unit: "%", items: [["Our 100M", 83.1], ["The 4B", 81.6]].map(([label, value]) => ({ label, value, of: 100, say: `${value}%` })) },
  { kind: "table", title: "The lead, before and after", head: ["Test set", "Lead", "95% interval"], rows: [["With near-copies", "2.5", "1.6 to 3.4"], ["Without them", "1.5", "0.6 to 2.4"]] },
  { kind: "flow", title: "Why the number changed", nodes: [{ id: "a", label: "312 test images had a near-copy in the training data", state: "bad" }, { id: "b", label: "4,688 clean images are left", state: "ok" }, { id: "c", label: "Ours leads by 1.5 points, not 2.5", state: "ok" }], edges: [{ from: "a", to: "b", label: "taken out" }, { from: "b", to: "c", label: "both scored again" }] },
  { kind: "text", title: "What is left", items: ["The 4B is still ahead in 2 of 10 categories."] },
] };

/** The answer of the Checker to a message. */
export const REPLY = "312 images. I looked at 40 of the pairs myself: each shows the same photo, cropped or resized.";

const now = () => new Date().toISOString(), mod = (m) => ({ version: "1.0.0", state: "on", from: "https://github.com/8bitgfx/mnm-mods", official: true, runs: ["node watch.mjs"], panel: true, skill: true, actions: [], ...m });
/** The mods of the job; Long jobs still has to be asked for. */
export const mods = () => [
  mod({ id: "colab-gpu", name: "Colab GPU", about: "Shows whether a Colab GPU is on and how long your units last.", used: { chat: now() }, status: { level: "ok", text: "An A100 is on, 84 units left", at: now() } }),
  mod({ id: "long-jobs", name: "Long jobs", about: "Shows how far your long jobs are, and warns when one is stuck.", state: "waiting", hash: "h1", ask: { why: "Watches the 4B while it goes through 5,000 images, and warns if it gets stuck", by: "MnM's team", at: now() } }),
];
/** What Long jobs says once it is in. */
export const installed = () => ({ used: { chat: now() }, status: { level: "ok", text: "Score the 4B: 3,100 of 5,000 images", at: now() } });
export const keys = () => ({ keys: [{ name: "WANDB_API_KEY", about: "Draws the training curves", at: now(), used: now(), safe: true }], asks: [{ name: "HF_TOKEN", why: "Downloads the 4B model from Hugging Face", by: "MnM's team", url: "https://huggingface.co/settings/tokens", at: now(), had: false }] });
export const spend = { agents: [["Lead", O, 1.24e6, 1.12], ["Checker", A, 9.6e5, 0.88], ["Score the 4B", S, 7.1e5, 0.41], ["Judge", G, 3.2e5, 0.22], ["Questioner", G, 2.4e5, 0.16], ["Each category", K, 1.8e5, 0.05]].map(([who, model, tokens, usd]) => ({ who, model, tokens, cached: tokens * 0.8, usd, context: null })), total: { tokens: 3.65e6, usd: 2.84, priced: true }, missing: 0 };
