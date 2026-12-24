// Agents type `node --test a` and forget the kit. So their test commands go through `kit typed` by themselves (checks/quick.mjs): for Antigravity this file is a hook
// that rewrites the command before it runs, for Claude shell.sh does it inside its shell. Both lie in the agent's own copy. MNM_PLAIN=1 turns everything off.
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url)).replace(/\\/g, "/");
const TEST = /^(?:node(?:\.exe)?\s+--test(?=\s)|python3?(?:\.exe)?\s+-m\s+(?:pytest|unittest)(?=\s|$)|pytest(?=\s|$))/;

/** `line` with `prefix` before every test command in it. Only where a command begins, so a name in quotes stays; a script inside the line leaves all of it alone. */
export function rewrite(line, prefix) {
  if (/@['"]|<<|\\['"]|`['"]/.test(line)) return line;
  let out = "", quote = "", begins = true;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === quote) quote = ""; } else {
      if (begins && !/\s/.test(c)) { if (TEST.test(line.slice(i))) out += prefix; begins = false; }
      if (c === '"' || c === "'") quote = c;
      if (/[;|&({\n]/.test(c)) begins = true;
    }
    out += c;
  }
  return quote ? line : out;
}

/** Who asks, as the helpers in this brief say it: "--run <id> --me <key>". Nothing for somebody who has no helpers. */
const who = (brief) => /^# Helpers: node "[^"]+" (--run [\w-]+(?: --me [0-9a-f]{6})?) <command>$/m.exec(brief ?? "")?.[1];

/** What Claude's shell reads before each command, as environment variables for its settings. What the user has there themselves is still read. */
export function shellEnv(brief, env = process.env) {
  const me = who(brief);
  return !me || env.MNM_PLAIN === "1" ? {} : { BASH_ENV: `${HERE}/shell.sh`, MNM_WHO: me, ...(env.BASH_ENV && { MNM_BASH_ENV: env.BASH_ENV }) };
}

/** Antigravity's hook file, or nothing. A hook that breaks is ignored there, and the command runs as it is. */
export function hookFile(brief, env = process.env) {
  const me = who(brief);
  return !me || env.MNM_PLAIN === "1" ? {} : { "_agents/hooks.json": `${JSON.stringify({ mnm: { PreToolUse: [{ matcher: "run_command", hooks: [{ type: "command", command: `node "${HERE}/hook.mjs" ${me}`, timeout: 10 }] }] } }, null, 2)}\n` };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let text = "", line, now;
  try {
    for await (const c of process.stdin.setEncoding("utf8")) text += c;
    line = JSON.parse(text).toolCall?.args?.CommandLine;
    now = typeof line === "string" ? rewrite(line, `node "${HERE}/kit.mjs" ${process.argv.slice(2).join(" ")} typed -- `) : line;
  } catch {}
  console.log(JSON.stringify({ decision: "allow", ...(now !== line && { overwrite: { CommandLine: now } }) }));
}
