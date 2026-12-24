// The gate before anything about MnM goes on GitHub, where everybody can read it. Plain code, no AI. When it isn't sure, it says so.
//   clean()     takes out keys, names, addresses and folders.
//   check()     what is still in a text: `stop` never leaves, `unsure` only after the user has read it.
//   checkDiff() the same for a change to MnM's code.
// The main idea is a list of what is allowed, not of what isn't: a report may only use words that MnM's own code uses, and everyday ones.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { home, userRules } from "../basics/config.mjs";
import { filesIn, jsonLines, readJson, readText } from "../basics/files.mjs";
import { flat } from "../memory/notes.mjs";
import { projects, runsDir } from "../run/runs.mjs";
import { scrub } from "../basics/scrub.mjs";
import { git } from "../basics/shell.mjs";

const OWN = fileURLToPath(new URL("../../", import.meta.url)), MNM_FILES = filesIn(path.join(OWN, "mnm"));
const MNM = /[/:]8bitgfx\/mnm(?:-singularity)?(?:\.git)?\/?$/i;

// ---- words

const EVERYDAY = `able about above accept across add again ago ahead alert almost alone along already also although always among amount animation announce annoying another
anyone anything anyway anywhere appear arrow aside audio available away awake back background badly banner bar became because become before began begin behind believe below beside best
better between beyond big bigger blank blink block blue blur bold border both bottom box break bright bring broke broken brought bug busy button came cannot cant card care catch caught cause
center certain change choose chose circle clear clearly click clip clock close closer color colour comfortable common compact compare complain complete confuse confusing contrast copy corner
correct could couldnt count couple crash cut dark darker day dead decide deep default delay delete depend describe desktop detail did didnt different difficult dim disappear display do does
doesnt done dont double down drag drop dropdown dull during each earlier early easier easily easy edge either else empty end enough enter entire error especially even evening ever every
everything exact exactly example except expect explain explanation extra eye fade fail faint far fast faster favorite feature feel feeling felt few field filter final find fine finger finish
first fit fix flash flicker focus follow font footer forever forgot forward found freeze friendly frozen full fully fun gap gave general get give glitch go goes gone good got gray great green
grey group grow guess had half hand hang happen hard hardly hasnt have header hear heard heavy height held hello help here hidden hide high highlight hint hold honestly hope horizontal hour
hover how however huge icon idea ignore image immediately important improve inside instead interesting jump just keep kept key keyboard kind knew know label lag laptop large last late later
layout least leave left less let light like line list listen little load lock long look lose lost lot loud love low made main make many margin matter may maybe mean meant memory menu mess
message middle might minute miss mistake mobile moment month more morning most mouse move much mute must name narrow near nearly need never new next nice night nobody none normal notice
notification notify now number odd off offer often old once one only open option orange order other otherwise out outside over overflow overlap own pad page paint part pass past paste pause
percent perfect perhaps phone pick picture pink place plain play please point popup position possible prefer press pretty previous print probably problem progress properly pull push put question
quick quickly quiet quit quite random rather reach read readable ready real really reason red refresh reload remain remember remind remove repeat reply report request reset resize resolution respond
restart restore result resume return right round run sad said same save saw say screen scroll search second section see seem seen select send sentence separate several shadow shake shape share
shift shortcut should shouldnt show shown shrink shut side sidebar signal silent similar simple since single size skip sleep slide slider slight slow slower slowly small smaller smooth
snap some someone something sometimes somewhere soon sort sound space speak speed spin spinner spot square stack stale start state stay step stick still stop strange strong stuck stutter style such
suddenly suggest suggestion support suppose sure surprise swipe switch sync tab table take talk tall tap text than thank that their them theme then there these they thick thin thing think third
this those though thought thousand through tight time tiny title today together toggle told tomorrow too took tooltip top total touch toward transparent tried trigger trouble true try turn twice type typing
ugly unclear under understand unexpected unfortunately unless until unusable update upper use used useful useless user usual usually vertical very view visible volume wait wake walk want warn
warning was wasnt watch way weak week weird went were what whatever wheel when whenever where whether which while white who whole why wide wider width will window wish with within without
woke wonder wont word work worse worst would wouldnt wrap write wrong yellow yes yesterday yet you your zoom crashed crashes stopped stopping cutting hanging hung nested nesting newest oldest
linux mac macos windows github
ability able accept achieve act adapt adjust admit advantage advice advise affect afford afterwards agree agreement aim allow already among amount annual answered anybody
anyway apparently apply approach argue arrange asked assume attempt attention attitude autumn average avoid aware balance base basically beat beginning behave behavior
behaviour belong benefit billion bit blame block borrow both bother breathe bring brings broad brought build bunch calculate called calling came cancel careful carried carry
case century certain certainly chance chaos charge chase cheap choice claim clean clearly clever combine coming comparison complaint completely concern conclusion condition
confidence confirm connect consider constantly contain context continue contribute control conversation convince copy correct cost count cover create cure curious currently
daily damage danger deal decade decision declare deep deeper define delay deliver demand deny deserve despite destroy detail determine develop difference different difficult
direction directly dirty disagree discover discuss divide double doubt dozen earn easy effect effort eight eighteen eighth eighty either eleven empty encourage end ended enough
ensure entirely equal estimate eventually everybody evidence exactly example except excuse exist expand expectation expensive experience explanation extremely face fact failure
fair fairly false familiar fault favour fifteen fifth fifty fight fill final finally finished first five flaw force forgive form forty four fourteen fourth free fresh friday
fully funny gain gather gave generally getting given giving goal gone got gradually guarantee guide habit half handle happened harm harmless hate help helped honest huge
hundred hundreds hurry hurt ignored imagine immediately important impossible impression improvement include incomplete incorrect increase independent inform information insist
instantly instead intend interest interesting introduce invent involve issue item itself judge justify keeping kept kind knew known lack large larger largest lead lean learned
led left length lesson level lie likely limit listed logic long longer longest looked loose losing loss lost lots made mainly maintain making manage manner meant measure
mention messy met method midnight million missed missing mix modern moment monday monthly mood mostly myself natural nearly necessary need needed negative neither neutral
nightly nine nineteen ninety ninth nobody none noon normally notice noticed number obtain obvious obviously occasion occasionally offer often old one operate opinion
opportunity order ordinary original otherwise ourselves outcome overall overcome owe paid part partial partly path pattern pause per perform permit persuade piece plan plenty
point polite poor positive possible possibly practice pray predict preference prepare presence present pretend prevent previous price priority produce promise promised proof
proper properly protect prove provide punish purpose put quality quantity quarter question raise ran rare rarely rate ratio reaction reader reading real realise reality realize
reason receive recent recently recognise recognize recommend recover reduce refer reflect refused regret regularly reject relate relation relax relevant reliable rely remark
repeated repeatedly replace replied represent request require rescue resist respect response rest reveal reward risk role ruin rule safe safety said sat satisfy saturday saw
saying scale season second seek seemingly seen sense sensible sent sentence separate sequence series serious seriously serve set settle seven seventeen seventh seventy severe
shallow shape shared sharp short shorten shorter sign similar simply single situation six sixteen sixth sixty size slightly smallest smart solid solution solve somebody somehow
source special specific spend spent split spread spring stable stage standard started stayed steady step stood stopped story strategy strengthen strict strong strongly
structure struggle style subject succeed success sudden suffer suitable sum summarise summarize summary summer sunday surely survive taken taking talked task telling temporary
ten tend tendency tenth tested themselves third thirteen thirty thought thousands threaten three thursday tiny told took topic totally train treat tried triple trust truth
tuesday turned twelve twenty two type typical unable understanding unfair unique unlike unlikely unnecessary unreliable unsafe useful usually vague valid value variety vary
version versus via visible waited walked wander wanted warned warning waste wasted wasteful watched way wednesday weekend weekly weigh went whichever whoever whole whom whose
winter won wonder worked worn worry worth written wrote yearly yourself zero`;
/** Pieces of a text with their place: camelCase and letters next to digits are taken apart. */
const pieces = (text) => [...text.matchAll(/\p{Lu}+(?!\p{Ll})\p{M}*|\p{Lu}?[\p{Ll}\p{Lo}\p{M}]+|\p{N}+/gu)].map((m) => ({ w: m[0].toLowerCase(), at: m.index, end: m.index + m[0].length }));
const joined = (text) => pieces(text).map((p) => p.w).join("");
const stem = (w) => (w.length > 4 ? w.replace(/ies$/, "y").replace(/(ing|ed|es|s)$/, "") : w);
const words = (text) => pieces(text.replace(/(?<=\p{L})['’](?=\p{L})/gu, "")).filter((p) => /\p{L}/u.test(p.w)).map((p) => p.w);

/** What MnM itself says: its text, and the words in it. `more` adds the rest of a checkout, for judging a change to it. */
export function vocabulary(more = "") {
  const own = ["cli.mjs", "app/server.mjs", "app/setup.mjs", "app/update.mjs", "app/improve.mjs", "mnm-swarm.ts", "SKILL.md", ...MNM_FILES.map((f) => `mnm/${f}`)].map((f) => readText(path.join(OWN, f))).join("\n");
  return { text: `${own}\n${more}`, words: new Set([...words(own), ...words(more), ...words(EVERYDAY)].map(stem)) };
}
/** Everything MnM said in this commit, whatever the folder holds by now. Built and generated files left out. */
const saidIn = (dir, commit) => git(dir, "grep", "-hI", "--no-color", "-e", "", commit, "--", ".", ":(exclude)*package-lock.json", ":(exclude)*panel.html");
/** Both as written and without an s that the stem leaves on short words, such as "cuts". */
const has = (v, w) => v.words.has(stem(w)) || (w.length > 3 && w.endsWith("s") && v.words.has(w.slice(0, -1)));

let basic;
const common = (w) => has((basic ??= vocabulary()), w);

// ---- what is private on this computer

const PUBLIC_MAIL = /^(gmail|googlemail|outlook|hotmail|live|yahoo|icloud|me|proton|protonmail|users|noreply|github|localhost|com|net|org|io|dev|co|edu|gov)$/;
const SAME_EVERYWHERE = /^(packagejson|packagelockjson|tsconfigjson|readmemd|readme|license|dockerfile|makefile|agentsmd|claudemd|indexjs|indexts|indexhtml|mainpy|mainjs|maints|initpy|gitignore)$/;

/** The people and the computer. The same for every project. */
async function person(names, values) {
  const get = (key) => git(os.tmpdir(), "config", "--global", "--get", key).catch(() => "");
  const [name, mail] = [await get("user.name"), await get("user.email")];
  for (const n of [name, ...name.split(/\s+/), os.userInfo().username, path.basename(os.homedir()), os.hostname(), ...mail.split(/[@.+]/)]) if (n && !PUBLIC_MAIL.test(n.toLowerCase())) names.add(n);
  for (const [k, v] of Object.entries(process.env)) if (/key|token|secret|passw|credential/i.test(k) && v?.length >= 8 && !fs.existsSync(v)) values.add(v);
}

/** Adds what would give this project away. True when it was there to look at. */
async function look(project, { names, files, values, places }) {
  const root = await git(project, "rev-parse", "--show-toplevel").catch(() => "");
  const main = root && path.dirname(path.resolve(root, await git(root, "rev-parse", "--git-common-dir").catch(() => ".git"))); // an agent works in a copy with another name
  for (const at of [project, root, main]) {
    if (!at) continue;
    const below = [os.homedir(), home()].map((h) => path.relative(h, at)).filter((r) => r && !r.startsWith("..") && !path.isAbsolute(r)).sort((a, b) => a.length - b.length)[0];
    for (const part of (below ?? at).split(/[\\/:]+/)) if (part) names.add(part);
  }
  if (!root) return false;
  const remotes = (await git(root, "config", "--get-regexp", "^remote\\..*\\.url$").catch(() => "")).split("\n").filter(Boolean).map((l) => l.split(" ").slice(1).join(" "));
  if (remotes.some((r) => MNM.test(r))) return true; // MnM itself: reports about it go to its own repo
  for (const r of remotes) for (const part of r.replace(/\.git\/?$/, "").replace(/^\w+:\/\//, "").split(/[/:@\\]+/)) if (part && !/^(git|github\.com|gitlab\.com|bitbucket\.org|[a-z])$/i.test(part)) names.add(part);
  for (const key of ["user.name", "user.email"]) for (const n of (await git(root, "config", "--get", key).catch(() => "")).split(/[@.+\s]/)) if (n && !PUBLIC_MAIL.test(n.toLowerCase())) names.add(n);
  const called = readJson(path.join(root, "package.json"))?.name ?? /^name\s*=\s*"([^"]+)"/m.exec(readText(path.join(root, "pyproject.toml")) + readText(path.join(root, "Cargo.toml")))?.[1];
  for (const part of String(called ?? "").split(/[@/]/)) if (part) names.add(part);
  const listed = await git(root, "-c", "core.quotepath=false", "ls-files", "-co", "--exclude-standard").catch(() => "");
  for (const f of [...listed.split("\n"), ...fs.readdirSync(root)]) {
    for (const part of f.split("/")) if (part) { files.add(joined(part)); files.add(joined(part.replace(/(?<=.)\.\w+$/, ""))); }
  }
  for (const f of fs.readdirSync(root)) if (/^\.env/.test(f)) for (const m of readText(path.join(root, f)).matchAll(/^\s*(?:export\s+)?[\w.]+\s*=\s*["']?([^"'\r\n#]{6,})/gm)) values.add(m[1].trim());
  places.push(root);
  return true;
}

/** A copy of MnM in which it works on itself. However the path is written: T3 Code and git don't agree on that. */
export const ownWork = (project) => `${project ?? ""}/`.replace(/[\\/]+/g, "/").includes(`/${path.basename(home())}/improve/`);

/**
 * What this computer should keep to itself. `project`: where the report came from, null when from nowhere in particular.
 * `all` also looks at the other projects MnM has worked on: needed before something is sent.
 */
export async function known(project, { all = true } = {}) {
  const k = { names: new Set(), files: new Set(), values: new Set(), places: [], said: [], blind: false };
  await person(k.names, k.values);
  if (project) k.blind = !(await look(project, k));
  if (all) {
    const others = projects().filter((p) => !ownWork(p.project));
    k.said = [...others.map((p) => p.goal), ...userRules(project ?? home())];
    for (const p of [...new Set(others.map((p) => p.project))].filter((p) => p !== project)) await look(p, k).catch(() => {});
    try { for (const d of fs.readdirSync(path.join(home(), "projects"))) {
      k.names.add(d.replace(/-[0-9a-f]{8}$/, ""));
      if (!d.startsWith("mnm-")) k.said.push(...jsonLines(readText(path.join(home(), "projects", d, "notes.jsonl"))).map((n) => String(n.text ?? "")));
    } } catch {}
  }
  // A project called "notes" can't make the word "notes" a secret. "notes backend" still is one.
  const telling = (xs, least) => new Set([...xs].map((x) => [joined(x), pieces(x)]).filter(([j, p]) => j.length >= least && !/^\d+$/.test(j) && !(p.length === 1 && common(j)) && !SAME_EVERYWHERE.test(j)).map(([j]) => j));
  const own = new Set(["cli", "server", "setup", "update", "improve", "mnm-swarm", "panel", "SKILL", ...MNM_FILES.map((f) => path.basename(f).replace(/\.\w+$/, ""))].flatMap((f) => [joined(f), joined(`${f}.mjs`), joined(`${f}.ts`), joined(`${f}.md`)]));
  k.names = telling([...k.names].filter((n) => !/^(t3|mnm|\.mnm|\.t3|worktrees|projects|users|home)$/i.test(n)), 3);
  k.files = new Set([...k.files].filter((f) => f.length >= 4 && !own.has(f) && !SAME_EVERYWHERE.test(f) && !common(f)));
  return k;
}

// ---- looking for it

/** Runs of pieces that together spell one of these, so "Blue Fin", "blue_fin", "BlueFin" and "b l u e f i n" are all bluefin. */
function* spelled(text, set) {
  if (!set.size) return;
  const ps = pieces(text), longest = Math.max(...[...set].map((s) => s.length));
  for (let i = 0; i < ps.length; i++) {
    let s = "", hit = -1;
    for (let j = i; j < ps.length && s.length < longest; j++) if (set.has((s += ps[j].w))) hit = j;
    if (hit >= 0) { yield { from: ps[i].at, to: ps[hit].end }; i = hit; }
  }
}
const swap = (text, set, by) => [...spelled(text, set)].reverse().reduce((t, { from, to }) => t.slice(0, from) + by + t.slice(to), text);

const MAIL = /[\w.+-]+\s?@\s?[\w-]+(?:\.[\w-]+)+/g;
const LINK = /(?:\b[a-z][a-z\d+.-]*:\/\/|\bwww\.|\bgit@)[^\s"'`)\]›]+/gi;
const ALLOWED_LINK = /^https:\/\/github\.com\/8bitgfx\/mnm(?:[/#?][\w/#?=.-]*)?$/i;
const IP = /\b\d{1,3}(?:\.\d{1,3}){3}\b|\b(?:[0-9a-f]{1,4}:){4,}[0-9a-f:]*/gi;
const MARK = /\[(?:name|link|email|folder|removed)\]/g;

const runIds = () => { try { return new Set(fs.readdirSync(runsDir()).map((f) => f.replace(/\.jsonl$/, ""))); } catch { return new Set(); } };

/** One line without keys, folders, addresses and names. `cut`: what kinds of things were in it. */
export function clean(text, k, n = 600) {
  const cut = new Set();
  const put = (t, re, by) => t.replace(re, (m) => (by === "[link]" && ALLOWED_LINK.test(m) ? m : (cut.add(by), by)));
  const runs = runIds();
  let out = String(text ?? "").normalize("NFKC").replace(/[\p{Cf}\p{Co}]/gu, "").replace(/\u001b\[[\d;]*m/g, "");
  for (const v of [...k.values].sort((a, b) => b.length - a.length)) if (out.includes(v)) { out = out.split(v).join("[removed]"); cut.add("[removed]"); }
  out = out.replace(/\b(?:run )?([0-9a-f]{12})\b/g, (m, id) => (runs.has(id) ? "a run" : m)); // means nothing to anybody else
  const safe = scrub(out);
  for (const m of ["[folder]", "[removed]"]) if (safe.split(m).length > out.split(m).length) cut.add(m);
  out = put(put(put(safe, LINK, "[link]"), MAIL, "[email]"), IP, "[removed]");
  // Not inside the marks: a project may well be called "folder".
  out = out.split(/(\[(?:name|link|email|folder|removed)\])/).map((t) => {
    if (t.match(MARK)) return t;
    const u = swap(t, k.names, "[name]");
    if (u !== t) cut.add("[name]");
    return u;
  }).join("");
  // On GitHub "@name" calls somebody and "#12" links to something.
  return { text: flat(out.replace(/[@#](?=\w)/g, ""), n), cut: [...cut] };
}

/** The parts of these texts that are in somebody's project too, and not in MnM. */
async function copied(parts, places, own) {
  const want = [...new Set(parts)].filter((p) => !own.includes(p)), found = new Set();
  if (!want.length || !places.length) return [];
  const list = path.join(home(), `improve-${process.pid}.txt`);
  fs.writeFileSync(list, want.join("\n") + "\n");
  try {
    for (const at of places) {
      const args = ["grep", "-hoFiI", "--untracked", "-f", list];
      const out = await new Promise((ok, no) => execFile("git", args, { cwd: at, windowsHide: true, timeout: 120000, maxBuffer: 1 << 28 }, (e, o) => (e && e.code !== 1 ? no(new Error("Your project could not be compared with it")) : ok(o))));
      for (const l of out.split("\n")) if (l.trim()) found.add(l.trim());
    }
  } finally { fs.rmSync(list, { force: true }); }
  return [...found];
}

const unknownWords = (text, v) => [...new Set(words(text.replace(MARK, " ")))].filter((w) => !has(v, w) && !(w.length === 1 && /[a-z]/.test(w)));
const runsOf = (text, n) => { const ws = text.split(/\s+/).filter(Boolean); return ws.slice(0, Math.max(0, ws.length - n + 1)).map((_, i) => ws.slice(i, i + n).join(" ")); };
const few = (xs) => xs.slice(0, 8).join(", ") + (xs.length > 8 ? ` and ${xs.length - 8} more` : "");

/** Letters and digits in turns, as in a key, password or commit id. Its letter runs are mostly single, which the word list lets through. */
const mixed = (text) => (text.match(/[A-Za-z\d]{8,}/g) ?? []).some((t) => (t.match(/(?<=\d)(?=[A-Za-z])|(?<=[A-Za-z])(?=\d)/g)?.length ?? 0) >= 3);
const MIXED = "something that looks like a code or a key";

/** For a text that went through clean(). `cut` is what clean() took out of it. */
export async function check(text, k, { cut = [], v = vocabulary() } = {}) {
  const stop = [], unsure = [];
  if (clean(text, k, Infinity).text !== flat(text, Infinity)) stop.push("a key, name, address or folder is still in it");
  const files = [...new Set([...spelled(text.replace(MARK, " "), k.files)].map(({ from, to }) => text.replace(MARK, " ").slice(from, to)))];
  if (files.length) stop.push(`it names files of a project: ${few(files)}`);
  if ((await copied(runsOf(text, 5), k.places, v.text)).length) stop.push("part of it is also in a project's files");
  const odd = unknownWords(text, v);
  if (odd.length) unsure.push(`words MnM doesn't use itself: ${few(odd)}`);
  if (/\d{5,}|(?:\d[\s().-]?){7,}/.test(text)) unsure.push("a long number");
  if (mixed(text)) unsure.push(MIXED);
  // A semicolon between two parts of a sentence is fine. One at the end of a statement isn't.
  if (/[{}]|;(?! +[\p{L}"'])|=>|[^\s-]=|\s=\s|\w\(\w*\)/u.test(text)) unsure.push("it looks like code");
  const taken = cut.filter((c) => c !== "[folder]");
  if (taken.length) unsure.push(`something private was taken out of it (${taken.join(" ")}), so what is around it may say too much`);
  const said = k.said.map((s) => ` ${words(s).join(" ")} `);
  if (runsOf(words(text).join(" "), 5).some((r) => said.some((s) => s.includes(` ${r} `)))) unsure.push("it repeats what you asked for in a project");
  if (k.blind) unsure.push("the project it came from is gone or has no git, so it couldn't be compared");
  return { stop, unsure };
}

// ---- a change to MnM's code

/** What an automatic change never touches: checks, permissions, keys, who may talk to the server, the updater, what is installed, this gate, and the Questioner. */
const HANDS_OFF = [
  /^\./, /\/\./, /^hooks\//, /^mnm-notes\//, /(^|\/)guard/, /(^|\/)(update|setup|versions|frontend|((chat|mcp)_)?server|vault|scrub|privacy|outgoing|override|share|improve|evolve)(\.|$)/,
  /(^|\/)test_?(guard|update|setup|((chat|mcp)_)?server|vault|scrub|privacy|outgoing|override|share|improve|evolve|installer)/,
  /(^|\/)package(-lock)?\.json$/, /^bin\//, /^(AGENTS|CLAUDE|LICENSE)/, /question|socrat/i, /^swarm\/mnm\/([\w-]+\/)?(briefs?(-\w+)?|config)\.mjs$/,
  /^swarm\/panel/, // its built file can't be read by anybody, so a change there is for the maintainer to build
];
const BRIEFS = "swarm/mnm/agents/brief-questioner.mjs";
const aboutHim = (text) => /^\/\/ ---- The Questioner[^]*?(?=^\/\/ ---- )/m.exec(text)?.[0] ?? null;
export const isTest = (f) => /(^|\/)tests?\//.test(f);
const MAX_LINES = 400;

/** Lines that are about him, also without his name: how many questions he may ask, what he is told next, and what he may answer with. */
const HIS = /questioner|socrat|\bTURNS\b|\bB\.(why|examine|answerHim|sayShorter|askIdea|lookOnce|untouched|kept)\b|\bShape\.Ask\b|\bconst (Ask|asking|SOCRATES|ASKED|TAPS|WORDS|CODE_TALK)\b/i;
/** Did anything change in what the Questioner is told, or on a line that is about him? When his part can't be found, nobody can tell, so yes. */
async function touchesHim(dir, base, to) {
  const [old, now] = await Promise.all([base, to].map((c) => git(dir, "show", `${c}:${BRIEFS}`).catch(() => "")));
  if ((old && aboutHim(old) === null) || aboutHim(old) !== aboutHim(now)) return true;
  return (await git(dir, "diff", "-U0", "--no-renames", "--no-color", base, to)).split("\n").some((l) => /^[+-](?![+-]{2} )/.test(l) && HIS.test(l));
}

/** `dir` is a clone of MnM. Nothing but the difference between these two commits can ever be sent from it. */
export async function checkDiff(dir, base, to, k) {
  const stop = [], unsure = [], lines = [];
  const raw = (await git(dir, "diff", "--raw", "-z", "--no-renames", base, to)).split("\0").filter(Boolean), files = [];
  for (let i = 0; i < raw.length; i += 2) {
    const [, mode, , , state] = raw[i].split(" "), f = raw[i + 1];
    files.push(f);
    if (HANDS_OFF.some((r) => r.test(f))) stop.push(`it changes ${f}, which agents leave alone`);
    if (state === "D") stop.push(`it removes ${f}`); else if (!/^100(644|755)$/.test(mode)) stop.push(`${f} is not a plain file`);
  }
  const counted = (await git(dir, "diff", "--numstat", "--no-renames", base, to)).split("\n").filter(Boolean).map((l) => l.split("\t"));
  if (counted.some(([a]) => a === "-")) stop.push("it has a file that isn't text");
  const size = counted.reduce((n, [a, b]) => n + (Number(a) || 0) + (Number(b) || 0), 0);
  if (size > MAX_LINES) stop.push(`it changes ${size} lines, more than ${MAX_LINES}`);
  if (await touchesHim(dir, base, to)) stop.push("it changes the Questioner");
  if (stop.length) return { stop, unsure, files };

  let inside = false;
  for (const l of (await git(dir, "-c", "core.quotepath=false", "diff", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", base, to)).split("\n")) {
    if (l.startsWith("diff --git ")) inside = false;
    else if (l.startsWith("@@")) inside = true;
    else if (inside && l.startsWith("+")) lines.push(l.slice(1).replace(/\r$/, ""));
  }
  const v = vocabulary(await saidIn(dir, base)), all = [...files, ...lines].join("\n");
  const bare = all.replace(/\bhttps?:\/\/(?:localhost|127\.0\.0\.1|(?:[\w-]+\.)?example(?:\.(?:com|org|net))?)(?![\w.-])/g, "").replace(/\b127\.0\.0\.1\b/g, "");
  if (scrub(bare) !== bare || [...k.values].some((x) => all.includes(x))) stop.push("a key or a folder of this computer is in it");
  if (/[\p{Cf}\p{Co}]/u.test(all)) stop.push("it has invisible characters");
  if ([...bare.matchAll(MAIL), ...bare.matchAll(IP), ...bare.matchAll(LINK)].some(([m]) => !v.text.includes(m))) stop.push("it has an address that isn't MnM's");
  const ofMnm = new Set(v.text.split(/[^\w.-]+/).map(joined));
  const theirs = (set) => [...spelled(all, set)].map(({ from, to: end }) => all.slice(from, end));
  if (theirs(k.names).length) stop.push("it has a name from this computer in it");
  const alien = [...new Set(theirs(k.files))].filter((w) => !ofMnm.has(joined(w)));
  if (alien.length) stop.push(`it names files of a project: ${few(alien)}`);
  if ((await copied(lines.map((l) => l.trim()).filter((l) => l.length >= 20 && words(l).length >= 3), k.places, v.text)).length) stop.push("a line of it is also in a project's files");
  const odd = unknownWords(all, v);
  if (odd.length) unsure.push(`words that are new to MnM: ${few(odd)}`);
  if (/\d{7,}/.test(all)) unsure.push("a long number");
  if (mixed(all)) unsure.push(MIXED);
  return { stop, unsure, files };
}
