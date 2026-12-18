// How many workers one check's test runner may start, set through its environment or command line and never in the project's files.
import os from "node:os";
import path from "node:path";
import { parseJson, readText } from "./files.mjs";
import { most } from "./slots.mjs";

/** Workers for one check: all checks that may run at once share half the cores, the rest stays for the user. MNM_RUNNER_WORKERS overrides it. */
export function runnerWorkers({ cores = os.availableParallelism(), slots = most(), env = process.env } = {}) {
  const own = Number(env.MNM_RUNNER_WORKERS);
  if (Number.isFinite(own) && own >= 1) return Math.floor(own);
  return Math.max(1, Math.floor(Math.max(1, cores) / 2 / Math.max(1, slots)));
}

const whole = (n) => Math.max(1, Math.floor(n));
const KEYS = ["VITEST_MAX_WORKERS", "PYTEST_XDIST_AUTO_NUM_WORKERS", "JEST_WORKERS", "PLAYWRIGHT_WORKERS", "MNM_TEST_JOBS", "CARGO_BUILD_JOBS", "RUST_TEST_THREADS", "GOMAXPROCS"];

/** The variables that cap a runner, without those the user has set already. */
export const runnerEnv = (workers = runnerWorkers(), baseEnv = process.env) =>
  Object.fromEntries(KEYS.filter((k) => !baseEnv[k]).map((k) => [k, String(whole(workers))]));

/** More than one command, or one inside another: a flag at the end could reach the wrong one. */
const CHAINED = /[;|&\n`]|\$\(/;
/** The first word after `node` has to be a flag: in `node app.mjs --test` the flag belongs to app.mjs. */
const NODE_TEST = /^\s*(?:"[^"]*node(?:\.exe)?"|node(?:\.exe)?)\s+(?=-)(?:.*\s)?--test(?=\s|$)/i;
/** Nothing but flags, so that one more at the end still comes before any file: Node ignores it after one. */
const NODE_FLAGS = /^\s*node\s+--test(?:\s+--[\w./:=-]+)*\s*$/;
/** These read their cap only from the command line. `has` is a cap that is there already, or a bare `--`, after which a flag counts as a file. */
const RUNNERS = [
  { is: /^\s*(?:(?:npx|pnpm\s+exec|yarn|bunx)\s+)?jest(?=\s|$)/, has: /(?:^|\s)(?:--max-?workers(?=[=\s]|$)|--run-?in-?band(?=[=\s]|$)|-w(?=[=\s\d]|$)|-i(?=\s|$)|--(?=\s|$))/i, flag: "--maxWorkers" },
  { is: /^\s*(?:(?:npx|pnpm\s+exec|yarn|bunx)\s+)?playwright\s+test(?=\s|$)/, has: /(?:^|\s)(?:--workers(?=[=\s]|$)|-j(?=[=\s\d]|$)|--(?=\s|$))/, flag: "--workers" },
];
const flagFor = (cmd) => RUNNERS.find((r) => r.is.test(cmd) && !r.has.test(cmd))?.flag;

/** `cmd`, run in `dir`, with its test runner capped: run the `cmd` this returns with the `env` it returns. Only reads package.json. */
export function capCommand(cmd, dir = "", { workers = runnerWorkers(), env = process.env } = {}) {
  const n = whole(workers);
  return { cmd: rewrite(cmd, dir, n), env: runnerEnv(n, env), workers: n };
}

function rewrite(cmd, dir, n) {
  if (CHAINED.test(cmd)) return cmd;
  if (NODE_TEST.test(cmd)) return cmd.includes("--test-concurrency") ? cmd : cmd.replace(/(\s--test)(?=\s|$)/, `$1 --test-concurrency=${n}`);
  const direct = flagFor(cmd);
  if (direct) return `${cmd} ${direct}=${n}`;
  const [, pm, name] = /^\s*(npm|pnpm|yarn|bun)\s+run\s+([\w:.-]+)\s*$/.exec(cmd) ?? [];
  const script = pm && dir && parseJson(readText(path.join(dir, "package.json")))?.scripts?.[name];
  if (typeof script !== "string" || CHAINED.test(script)) return cmd;
  const flag = NODE_FLAGS.test(script) && !script.includes("--test-concurrency") ? "--test-concurrency" : flagFor(script);
  // pnpm, since version 7, and yarn hand a "--" on to the script, where the flag after it counts as a file.
  return flag ? `${cmd}${pm === "npm" || pm === "bun" ? " -- " : " "}${flag}=${n}` : cmd;
}
