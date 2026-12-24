// `kit state`: what runs, what is odd and what each command should take, each line with an id to act on. Also whose processes are whose, and ending what a finished job left.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { home } from "../basics/config.mjs";
import { failing } from "../checks/gates.mjs";
import { expect, fold, limit, nameOf, rowsOf, topOf } from "../checks/observe.mjs";
import { reading } from "../memory/reading.mjs";
import { culprit } from "../run/sherlock.mjs";
import { git } from "../basics/shell.mjs";
import { trafficLine } from "../computer/slots.mjs";
import { ready } from "../computer/tools.mjs";
import { origin } from "../checks/venv.mjs";

const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { timeout: 15000, windowsHide: true, maxBuffer: 1 << 26 }, (e, out) => ok(e ? "" : out)));
const WINDOWS = `Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,WorkingSetSize,KernelModeTime,UserModeTime,CommandLine | ForEach-Object { if ($_.CommandLine) { "$($_.ProcessId) $($_.ParentProcessId) 0 $(([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()) $([int]($_.WorkingSetSize/1MB)) $([int](($_.KernelModeTime+$_.UserModeTime)/1e7)) $($_.CommandLine -replace '\\s+',' ')" } }`;
const clock = (t) => { const [, d, rest] = /^(?:(\d+)-)?(.+)$/.exec(t); return rest.split(":").reduce((n, x) => n * 60 + Number(x), 0) + Number(d ?? 0) * 86400; };
/** One line each from Windows or `ps`: pid, parent, group, start, memory, CPU time, command. */
export function read(out, now = Date.now()) {
  return out.split(/\r?\n/).flatMap((l) => {
    const m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d:.-]+)\s+(\d+)\s+([\d:.-]+)\s+(.+)$/.exec(l), ps = m?.[4].includes(":");
    return m ? [{ pid: Number(m[1]), parent: Number(m[2]), group: Number(m[3]), at: ps ? now - clock(m[4]) * 1000 : Number(m[4]), mb: ps ? Math.round(m[5] / 1024) : Number(m[5]), cpu: Math.round(clock(m[6])), args: m[7] }] : [];
  });
}
/** Every process of this computer, by one call of about half a second. Only at the end of a job, before a gate, and when somebody asks. */
export const processes = async () => (process.env.MNM_PROCESSES === "off" ? [] : read(await (process.platform === "win32"
  ? run("powershell", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS]) : run("ps", ["-axww", "-o", "pid=,ppid=,pgid=,etime=,rss=,time=,args="]))));

const RUNS_CODE = /^(?:node|bun|deno|tsx|python[\d.w]*|ruby|php|java)(?:\.exe)?$/i;
/** Never ours to end, whatever started it. */
const NEVER = /docker|containerd|t3[ -]?code|claude|codex|opencode|antigravity|gemini|cursor|electron|code(?:\.exe)?$/i;
const plain = (f) => { const p = f.replace(/\\/g, "/"); return process.platform === "win32" ? p.toLowerCase() : p; };
const inside = (f, dir) => plain(f).startsWith(`${plain(dir).replace(/\/$/, "")}/`);
const words = (args) => [...args.matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2]);
/** The file a process runs: its own program, or the script of an interpreter. A folder that is only an argument says nothing: an editor has that too. */
const code = (args) => { const [exe = "", ...rest] = words(args); return [exe, ...(RUNS_CODE.test(path.basename(exe.replace(/\\/g, "/"))) ? [rest.find((w) => !w.startsWith("-")) ?? ""] : [])]; };

/**
 * Which processes surely belong to these starts and copies, each with `of`: the start it came from. Proof is only: the shell a start wrote down with its children, whatever
 * is left of its process group, or code that lies in one of `dirs` and began after `since`. Anything else, and all of NEVER with its children, belongs to somebody else.
 */
export function owned(list, starts, { dirs = [], since = Infinity, now = Date.now() } = {}) {
  const out = new Map(), fits = (p, s) => p.at >= s.at - 3000 && p.at <= (s.end ?? now) + 3000;
  const never = (p) => p.pid === process.pid || code(p.args).some((f) => NEVER.test(path.basename(f.replace(/\\/g, "/"))) || /[\\/](?:claude-code|codex|opencode)[\\/]/i.test(f));
  // A process with the start's number that began at another time got that number later: it, and what began after it, is that one's. What is older is still the start's.
  const reused = (s) => Math.min(...list.filter((p) => p.pid === s.pid && Math.abs(p.at - s.at) >= 10000).map((p) => p.at));
  for (const s of starts) if (s.pid) { const other = reused(s); for (const p of list) if (p.at < other && fits(p, s) && (p.pid === s.pid || p.parent === s.pid || p.group === s.pid) && !never(p)) out.set(p.pid, { ...p, of: s }); }
  for (const p of list) if (!out.has(p.pid) && p.at >= since && !never(p)) { const dir = dirs.find((d) => code(p.args).some((f) => inside(f, d))); if (dir) out.set(p.pid, { ...p, of: { dir } }); }
  for (let n = -1; n !== out.size;) { n = out.size; for (const p of list) if (!out.has(p.pid) && out.has(p.parent) && p.at >= out.get(p.parent).at - 1000 && !never(p)) out.set(p.pid, { ...p, of: out.get(p.parent).of }); }
  return [...out.values()];
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
const end = (ps) => ps.filter((p) => { try { process.kill(p.pid, "SIGKILL"); return true; } catch { return false; } });

/**
 * Ends what a job (`me`, or true for the whole run) left running in its own copy, or what code left in the run's: only starts of this run (and of `me`) in a git copy that isn't in `keep`, the user's own. While a
 * recorded command of code still runs there, nothing is touched. `count` only looks. Returns the processes.
 */
export async function leftovers(dir, { run: id, me, copy = "", since, keep = [], count = false }, list = processes, kill = end) {
  const own = [...fold(rowsOf(dir)).starts.values()].filter((s) => s.run === id && (me ? me === true || s.me === me : !s.me && s.dir === topOf(copy)));
  const ours = (d) => d && fs.existsSync(d) && origin(d) && !keep.some((k) => plain(path.resolve(k)) === plain(path.resolve(d))), dirs = [...new Set([...own.map((s) => s.dir), copy])].filter(ours);
  if (!dirs.length || (!me && own.some((s) => !s.end && alive(s.pid)))) return [];
  const found = owned(await list(), own.filter((s) => dirs.includes(s.dir)), { dirs, since });
  return count ? found : kill(found);
}

const ago = (at, now) => { const s = Math.max(0, Math.round((now - at) / 1000)); return s < 90 ? `${s}s` : s < 5400 ? `${Math.round(s / 60)}m` : s < 172800 ? `${Math.round(s / 3600)}h` : `${Math.round(s / 86400)}d`; };
const took = (k) => { const c = k.warm.base ?? k.cold.base; return c ? `${Math.round(c.s * 10) / 10}s` : "?"; };
const how = (r, now) => (r ? `${r.ok ? "ok" : "FAILED"} ${r.s}s ${ago(r.at, now)} ago` : "never ended");

/** All of it, or one id with a verb. `events`: the run's log. `again(command, folder)` runs one. Hidden tests are never named: whoever builds reads this too. */
export async function state(dir, [id, verb, ...rest] = [], { run: at = "", me = "", events = [], project = dir, again, list = processes, kill = end, now = Date.now() } = {}) {
  const who = (x) => (x ? reading(project, { run: at, me: x }).who ?? x : ""), rows = rowsOf(dir), { keys, starts } = fold(rows), live = [...starts.values()].filter((s) => !s.end && s.pid);
  if (id && !/^p\d+$/.test(id)) return one(dir, id, verb, rest, { keys, rows, run: at, me, again, who, now });
  const ps = live.length || id ? owned(await list(), live, { dirs: [...new Set([...starts.values()].filter((s) => at && s.run === at && origin(s.dir)).map((s) => s.dir))], since: Math.min(...[...starts.values()].filter((s) => s.run === at).map((s) => s.at)), now }) : [];
  if (id) {
    const p = ps.find((x) => `p${x.pid}` === id), s = p?.of;
    if (!p) throw new Error(`${id} isn't running, or didn't start here.`);
    if (verb !== "stop") return `${id} ${s.key ? nameOf(keys.get(s.id)) : "started in the copy, not through kit"}\nowner ${who(s.me) || "code"}, run ${s.run || "none"}, ${ago(p.at, now)}, ${p.cpu}s CPU, ${p.mb} MB${me && s.me !== me ? "" : `\nkit state ${id} stop`}`;
    if ((s.run ?? at) !== at || (s.me ?? me) !== me || s.dir !== topOf(dir)) throw new Error(`${id} belongs to ${who(s.me) || "somebody else"}. An agent stops only its own.`);
    const tree = [p]; for (let n = 0; n < tree.length; n++) tree.push(...ps.filter((x) => x.parent === tree[n].pid && !tree.includes(x)));
    return `Stopped ${kill(tree).length} process(es).`;
  }
  const seen = [...keys.values()].filter((k) => k.key && !k.hidden && k.runs.length).sort((a, b) => b.runs.at(-1).at - a.runs.at(-1).at), part = (title, xs) => (xs.length ? [title, ...xs.map((x) => `  ${x}`)] : []);
  const jobs = [...new Map(events.filter((e) => e.type === "job").map((e) => [e.job, e])).values()].filter((e) => e.state !== "done");
  const roots = ps.filter((p) => !ps.some((x) => x.pid === p.parent)), odd = seen.filter((k) => k.open), bad = seen.filter((k) => !k.runs.at(-1).ok), often = seen.filter((k) => k.asks > 1 || k.flaps > 1);
  return [
    ...part("RUNNING", roots.map((p) => { const k = keys.get(p.of.id), c = k && (k.warm.base ? k.warm : k.cold), most = limit(c); return `p${p.pid} ${k ? nameOf(k) : "left in a copy, not through kit"} | ${who(p.of.me) || "code"} | ${ago(p.at, now)}${c?.base ? ` of ${took(k)}` : ""}${most && now - p.at > most * 1000 ? " LATE" : ""} | ${p.cpu}s CPU ${p.mb} MB`; })),
    ...part("ODD", odd.map((k) => `${k.id} ${k.key} | ${k.open.s}s, expected ${took(k)}${k.asks > 1 ? ` | in ${k.asks} runs` : ""}${k.cause?.why ? ` | cause: ${k.cause.why}` : ""}`)),
    ...part("FAILING", bad.slice(0, 8).map((k) => `${k.id} ${k.key} | ${how(k.runs.at(-1), now)}`)),
    ...part("KEEPS COMING BACK", often.map((k) => `${k.id} ${k.key} |${k.asks > 1 ? ` slow in ${k.asks} runs` : ""}${k.flaps > 1 ? ` fails now and then, ${k.flaps}x` : ""}${k.fixed ? ` | fixed ${ago(k.fixed.at, now)} ago: ${k.fixed.why}` : ""}`)),
    ...part("JOBS", jobs.map((e) => `${e.job}: ${e.state}${e.check ? `, ${e.check} failed` : ""}, ${ago(Date.parse(e.at), now)} ${e.label}`)),
    ...part("EXPECTED", seen.filter((k) => k.runs.at(-1).ok && !k.open).slice(0, 12).map((k) => `${k.id} ${k.key} | ${took(k)} | ${how(k.runs.at(-1), now)}${k.why ? ` | ${k.why.text}` : ""}`)),
    ...(trafficLine() ? [trafficLine()] : []), `tools: ${ready().map((t) => t.name).join(", ") || "none"}`,
    "kit state <id> [stop|again|cause|expect \"<why>\"]",
  ].join("\n");
}

async function one(dir, id, verb, rest, { keys, rows, run: at, me, again, who, now }) {
  const k = keys.get(id), last = k?.runs.at(-1);
  if (!k || k.hidden || !last) throw new Error(`No ${id} here. kit state lists them.`);
  const top = topOf(dir), good = k.runs.findLast((r) => r.ok && !r.odd);
  if (verb === "expect") return expect(dir, [id, "yes", ...rest], { run: at, me });
  if (verb === "again") { if (!again) throw new Error("Only an agent runs it again: kit state <id> again"); await again(last.again ?? k.key.replace(/^\S+\$ /, ""), path.join(top, last.in ?? "")); return ""; }
  const files = words(last.again ?? k.key).map((w) => w.replace(/^\.[\\/]/, "")).filter((f) => !f.startsWith("-") && !path.isAbsolute(f) && fs.existsSync(path.join(top, last.in ?? "", f))).map((f) => path.join(last.in ?? "", f));
  const since = good ? await git(top, "log", "--first-parent", "-8", `--since=${new Date(good.at).toISOString()}`, "--format=%h %s").catch(() => "") : "";
  if (verb === "cause") {
    if (last.ok) return since ? `Since it was last as expected:\n${since}` : "No commit since it was last as expected: this computer, the network, or what isn't in git.";
    const base = good && await git(top, "rev-list", "-1", "--first-parent", `--before=${new Date(good.at).toISOString()}`, "HEAD").catch(() => ""), log = last.log ? fs.readFileSync(logAt(last.log), "utf8") : "", names = failing(log, top);
    if (!base || !names.length) throw new Error("No state in which it passed is known here, or its output names no failed test.");
    return await culprit(top, top, base, names) || "No commit since it last passed makes the difference: an uncommitted change, this computer, or it takes more than 4 steps to find.";
  }
  if (verb) throw new Error("kit state <id> [stop|again|cause|expect \"<why>\"]");
  return [`${id} ${k.key}`, `expected ${took(k)}${k.cold.base ? `, first run in a copy ${Math.round(k.cold.base.s)}s` : ""}, asks from ${Math.round(limit(k.warm.base ? k.warm : k.cold, last.n) ?? 0) || "?"}s${k.why ? `. ${k.why.text} (${k.why.by})` : ""}`,
    `last ${how(last, now)} by ${who(last.me) || "code"}${last.log ? `, kit log ${last.log}` : ""}`, `runs ${k.runs.map((r) => `${r.s}${r.ok ? "" : "x"}${r.busy ? "~" : ""}`).join(" ")}  (x failed, ~ computer overloaded)`,
    ...rows.filter((r) => r.id === id && r.op === "cause" && r.why).slice(-2).map((r) => `cause found ${ago(r.at, now)} ago: ${r.why}`),
    ...(files.length ? [`last change of its files: ${await git(top, "log", "-1", "--format=%h %cr %s", "--", ...files).catch(() => "")}`] : []), ...(since ? [`commits since it was as expected:\n${since}`] : [])].join("\n");
}
/** Where `kit run` keeps full outputs. */
const logAt = (id) => path.join(home(), "out", `${id}.log`);
