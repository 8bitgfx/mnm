// The whole test run on your own computer, in place of GitHub's paid ones: `npm run ci`. It tests the last commit in a clean copy, on this system and
// on Linux in Docker, and marks it as passed or failed on GitHub, which is free. MnM only updates itself to a version with the mark (swarm/app/update.mjs).
//   npm run ci               the last commit here
//   npm run ci -- 6          pull request 6 (its code runs on this computer), or a branch or commit
//   npm run ci -- --push     and put it on main when it passed
//   npm run ci -- --release  and also on main of the public repo, for everybody. The owner's call
//   --no-linux               without Docker; the mark says so
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** The name of the mark. update.mjs looks for the same one. */
export const MARK = "mnm/local-ci";
/** Where everybody gets MnM from. */
const PUBLIC = "8bitgfx/mnm", PUBLIC_URL = `https://github.com/${PUBLIC}.git`;
const IMAGE = "node:22-trixie"; // its git is new enough for MnM (2.40)

/** What to do, from the words behind the command. */
export function options(args) {
  const flags = args.filter((a) => a.startsWith("-")), odd = flags.find((f) => !["--push", "--release", "--no-linux"].includes(f)), [what = "HEAD", more] = args.filter((a) => !a.startsWith("-"));
  if (odd || more) throw new Error(`Unknown: ${odd ?? more}`);
  const release = flags.includes("--release");
  if (release && flags.includes("--no-linux")) throw new Error("A release is tested on Linux too.");
  return { what, push: release || flags.includes("--push"), release, linux: !flags.includes("--no-linux") };
}

/** Each step: [name, folder, command]. The same as in .github/workflows/ci.yml. */
export const steps = (dir, linux) => [
  ["lint", ".", "npm run lint"],
  ["installer", ".", "node bin/mnm.mjs doctor && node bin/mnm.mjs uninstall --dry-run"],
  ["panel", "swarm/panel", "npm ci --ignore-scripts --no-audit --no-fund && npm run build && npm test"],
  [`tests on ${{ win32: "Windows", darwin: "macOS" }[process.platform] ?? "this Linux"}`, "swarm", "npm ci --no-audit --no-fund && npm test"],
  // The copy is only read there, and everything happens in the container. The user is called as on GitHub: the image's own, "node", is a word the privacy check then takes for a name.
  ...(linux ? [["tests on Linux", ".", `docker run --rm --init -v "${dir}:/src:ro" -e MNM_TEST_GIT=real ${IMAGE} bash -c "git config --system safe.directory '*' && useradd -m runner && su runner -c 'git clone -q /src /tmp/mnm && cd /tmp/mnm/swarm && npm ci --no-audit --no-fund && npm test'"`]] : []),
];

function main() {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url))), { what, push, release, linux } = options(process.argv.slice(2));
  const run = (cmd, args, o = {}) => { const r = spawnSync(cmd, args, { cwd: root, encoding: "utf8", windowsHide: true, ...o }); if (r.error || r.status) throw new Error(`${cmd} ${args[0]}: ${(r.stderr || r.error?.message || "failed").trim()}`); return r.stdout.trim(); };
  const git = (...a) => run("git", a);
  const repo = /github\.com[/:]([^/]+\/[^/]+?)(?:\.git)?$/.exec(git("remote", "get-url", "origin"))?.[1];
  if (!repo) throw new Error("origin is not on GitHub.");
  if (linux && spawnSync("docker", ["info"], { stdio: "ignore", windowsHide: true }).status) throw new Error("Docker isn't running, and the Linux half needs it. Start it, or add --no-linux.");
  if (/^\d{1,6}$/.test(what)) git("fetch", "-q", "origin", `pull/${what}/head`);
  const sha = git("rev-parse", "--verify", `${/^\d{1,6}$/.test(what) ? "FETCH_HEAD" : what}^{commit}`), short = sha.slice(0, 7);
  if (push) {
    git("fetch", "-q", "origin", "main");
    if (git("rev-list", "--count", `${sha}..origin/main`) !== "0") throw new Error("main on GitHub has commits this one doesn't have. Merge them in first.");
  }
  if (release) {
    git("fetch", "-q", PUBLIC_URL, "main");
    if (git("rev-list", "--count", `${sha}..FETCH_HEAD`) !== "0") throw new Error("The public main has commits this one doesn't have. Merge them in first.");
  }
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "mnm-ci-")), dir = path.join(top, "mnm"), done = [];
  let failed = null;
  try {
    run("git", ["-c", "core.autocrlf=false", "-c", "core.longpaths=true", "clone", "-q", "--no-hardlinks", "--no-checkout", root, dir]);
    // A pull request's commit is on no branch, so a clone doesn't bring it.
    run("git", ["fetch", "-q", root, sha], { cwd: dir });
    run("git", ["config", "core.autocrlf", "false"], { cwd: dir });
    run("git", ["checkout", "-q", "-B", "main", sha], { cwd: dir });
    console.log(`Testing ${short} in ${dir}`);
    for (const [name, at, cmd] of steps(dir, linux)) {
      const from = Date.now(), log = path.join(top, `${name.replaceAll(" ", "-")}.log`), out = fs.openSync(log, "w");
      const r = spawnSync(cmd, { cwd: path.join(dir, at), shell: true, stdio: ["ignore", out, out], windowsHide: true });
      fs.closeSync(out);
      const ok = r.status === 0;
      console.log(`${ok ? "ok    " : "FAILED"} ${name}, ${Math.round((Date.now() - from) / 1000)} s`);
      if (ok) { done.push(name); continue; }
      failed = name;
      console.log(`${fs.readFileSync(log, "utf8").split("\n").slice(-40).join("\n")}\nAll of it: ${log}`);
      break;
    }
  } finally {
    // The logs stay when something failed.
    fs.rmSync(failed ? dir : top, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
  if (push && !failed) { git("push", "-q", "origin", `${sha}:refs/heads/main`); console.log(`${short} is on main.`); }
  if (release && !failed) { git("push", "-q", PUBLIC_URL, `${sha}:refs/heads/main`); console.log(`${short} is on main of ${PUBLIC}.`); }
  const says = failed ? `Failed: ${failed}` : `Passed: ${done.join(", ")}`;
  try {
    for (const at of new Set([repo, ...(release && !failed ? [PUBLIC] : [])])) run("gh", ["api", "-X", "POST", `repos/${at}/statuses/${sha}`, "-f", `state=${failed ? "failure" : "success"}`, "-f", `context=${MARK}`, "-f", `description=${says.slice(0, 140)}`]);
    console.log(`${short} is marked on GitHub. ${says}`);
  } catch (e) { console.log(`${says}. NOT marked on GitHub: ${/No commit found|422/.test(e.message) ? "the commit isn't there yet. Push it, or use --push." : e.message}`); process.exitCode = 1; }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) try { main(); } catch (e) { console.error(e.message); process.exitCode = 1; }
