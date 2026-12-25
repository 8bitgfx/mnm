// mnm swarm keys: the user's keys that MnM keeps. An agent sees which there are, asks the user for one, and runs commands with them. Nothing here ever prints one.
import fs from "node:fs";
import readline from "node:readline";
import { Writable } from "node:stream";
import { MNM } from "../mnm/basics/config.mjs";
import * as K from "../mnm/basics/mykeys.mjs";
import { asTyped } from "../mnm/basics/shell.mjs";

const USAGE = `keys [list]
 | ask <name> --why "<what for>" [--url <page to get it from>] [--for <minutes>]   asks the user in a popup in T3 Code, and waits up to 5 minutes
 | run <name>[,<name>] -- <command>   runs it with the keys in its environment, each under its own name
 | set <name> [--about "<what for>"]   you type it here, or it comes from a file: keys set <name> < <file>
 | remove <name>`;
const how = (name) => `Use it: ${MNM} keys run ${name} -- <command>. The command finds it in its environment as ${name}.`;

/** Typed without being shown. */
function typed(question) {
  let quiet = false;
  const out = new Writable({ write(chunk, _, done) { if (!quiet) process.stdout.write(chunk); done(); } });
  const line = readline.createInterface({ input: process.stdin, output: out, terminal: true });
  return new Promise((ok, no) => {
    line.on("SIGINT", () => { line.close(); process.stdout.write("\n"); no(new Error("Nothing was saved")); });
    line.question(question, (answer) => { line.close(); process.stdout.write("\n"); ok(answer); });
    quiet = true;
  });
}

/** Takes `--name value` or `--name=value` out of `args`. */
function option(args, name) {
  const i = args.findIndex((a) => a === name || a.startsWith(`${name}=`));
  if (i < 0) return undefined;
  const value = args[i] === name ? args.splice(i, 2)[1] : args.splice(i, 1)[0].slice(name.length + 1);
  if (!value?.trim()) throw new Error(`${name} needs a value`);
  return value;
}

export async function keys([what = "list", ...args], { byUser, running, serve }) {
  if (["help", "--help", "-h"].includes(what)) return console.log(USAGE);
  if (what === "run") {
    const cut = args.indexOf("--"), command = asTyped(args.slice(cut + 1)), names = args.slice(0, Math.max(0, cut)).flatMap((a) => a.split(",")).filter(Boolean);
    if (cut < 1 || !names.length || !command.trim()) throw new Error(`${MNM} keys run <name>[,<name>] -- <command>`);
    const missing = names.find((n) => !K.has(n));
    if (missing) throw new Error(`There is no key called ${missing}. Ask the user for it: ${MNM} keys ask ${missing} --why "<what for>"`);
    process.exitCode = await K.runWith(names, command);
    return;
  }
  const why = option(args, "--why"), about = option(args, "--about"), url = option(args, "--url"), minutes = option(args, "--for");
  const odd = args.find((a) => a.startsWith("-"));
  if (odd) throw new Error(`keys ${what} has no option ${odd}. It takes:\n${USAGE}`);
  if (what === "list" && !args.length) {
    const all = K.keys(), open = K.asks();
    for (const k of all) console.log(`${k.name}${k.about ? `: ${k.about}` : ""} (saved ${k.at?.slice(0, 10) ?? "earlier"}${k.used ? `, last used ${k.used.slice(0, 10)}` : ""}${k.safe ? "" : "; NOT encrypted: this system has nowhere to keep keys, so only file rights protect it"})`);
    for (const a of open) console.log(`${a.name}: waits for the user, who sees a popup in T3 Code`);
    if (!all.length && !open.length) console.log(`No keys yet. The user adds one in the MnM panel under ⋯ > Keys, or you ask for one: ${MNM} keys ask <name> --why "<what for>"`);
    else if (all.length) console.log(`Use one: ${MNM} keys run <name> -- <command>`);
    return;
  }
  if (args.length !== 1) throw new Error(`It takes:\n${USAGE}`);
  if (what === "ask") {
    const wait = minutes === undefined ? 5 : Number(minutes);
    if (!(wait >= 0 && wait <= 60)) throw new Error("--for takes minutes, up to 60");
    if (K.has(K.nameOf(args[0])) && !byUser()) console.log(`There is a ${K.nameOf(args[0])} already. A new one replaces it, so only go on when the old one doesn't work.`);
    const since = Date.now(), name = K.askFor({ name: args[0], why, url });
    if (!await running()) await serve();
    if (!await running()) console.log(`MnM's server isn't running, so nobody sees the popup yet. Start it: ${MNM} ui --background`);
    else console.log(`ASKED: a popup in T3 Code asks the user for ${name}. Tell them.`);
    const said = await K.answered(name, since, wait * 60000);
    if (said === "saved") return console.log(`SAVED: ${name}. ${how(name)}`);
    process.exitCode = said === "no" ? 1 : 2;
    return console.log(said === "no" ? `NOT GIVEN: the user said no to ${name}. Go on without it, and don't ask again.` : `STILL WAITING for ${name}. The popup stays up for a day. Look again with: ${MNM} keys list`);
  }
  if (what === "set") {
    const name = K.nameOf(args[0]);
    if (!byUser() && K.has(name)) throw new Error(`There is a ${name} already, and only the user replaces it: ${MNM} keys ask ${name} --why "<what for>"`);
    const value = process.stdin.isTTY ? await typed(`${name} (it isn't shown while you type or paste): `) : fs.readFileSync(0, "utf8");
    return console.log(`SAVED: ${K.keep({ name, value, about })}. ${how(name)}`);
  }
  if (what === "remove") {
    if (!byUser()) throw new Error("Only the user removes a key: in the MnM panel under ⋯ > Keys, or in a terminal of their own");
    K.forget(args[0]);
    return console.log(`${args[0]} IS REMOVED. Whoever made it may still let it in: delete it on their page too.`);
  }
  throw new Error(`keys doesn't know "${what}". It takes:\n${USAGE}`);
}
