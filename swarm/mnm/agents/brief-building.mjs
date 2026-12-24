// The workers: a job, an attempt at a score, a second try, taking over, and finding why repairs fail.
import { POST, copy, ends, list, said, wanted } from "./brief-shared.mjs";
import { LEAN } from "./lean.mjs";
import { EVIL } from "../run/repo.mjs";

/** How the Lead wants this job done. */
const WAY = (way) => (way ? `# How this team works on it (the Lead's idea; a better one may replace it)
${way}

` : "");

export const news = (posts) => (posts.length ? `\n\n# Messages from people building other parts\n${said(posts, POST)}\nAct only on what concerns your files.` : "");

/** The contract as one job gets it. `rest`: the parts about other people's files, by number and title. */
const ITS_PART = ({ text, rest }) => (rest.length ? `${text}

Left out, because it is about other people's files. Does your change touch one of these after all? Read it first: kit contract <number>
${rest.map((r) => `${r.n}. ${r.title}`).join("\n")}` : text);

export const worker = ({ goal, task, contract, way }) => `${task.instructions}

${wanted(goal)}# Contract (other people build against this; follow it exactly)
${ITS_PART(contract)}

${WAY(way)}${LEAN}

# Rules
- Fixed: the job, the contract, the checks. The way there is yours: take a quicker or better one than the job names.
- Your files: ${task.files.join(", ")}, and test files for them. It can't work without a line elsewhere? Change that line and name it in tell.
- First everything the job names, simple and working. Then better, one change at a time.
- Checks and installs go through kit run -- <command>: others share this computer. Over a minute: kit long -- <command>. Many cases or seeds: kit each. Versions against each other: kit race. Never one by one. Never look in between: each look reads your whole memory again.
- At the end kit check, once: lint and the tests that reach your change. Fix what you broke. Never the whole suite: code runs it after you, with tests you won't see. A failing test your change doesn't touch: leave it, say so.
- A bug: first a normal test that fails because of it, then the fix.
- A check made to pass by weakening it is detected and rejected: deleted or always skipped test, linter or types off, hard-coded expected answer. Fine: a skip for what this computer lacks, one named rule on one line with its reason.
- Your interface differs from the contract: the exact difference in tell.

${copy()}`;

/** Where an attempt starts while there is no idea for it yet, so that they don't all have the same one. */
export const ANGLES = [
  "Find out what limits the best answer so far, by measuring, and remove exactly that.",
  "Start from an idea that differs from everything tried so far. A small change to the best answer doesn't count.",
  "Find the strongest known method for this kind of problem and use it properly.",
];
const rulerOf = (m, best) => `\`${m.command}\` prints the score; ${m.better} is better. Best so far: ${best}.${Number.isFinite(m.target) ? ` Target: ${m.target}.` : ""}`;
export const attempt = ({ goal, contract, ruler, best, table, earlier = [], angle, on, start, now, minutes }) => `Beat a score. Others try at the same time, and code picks the winner.

# Goal
${goal}

# The ruler
${rulerOf(ruler, best)}${ruler.cases?.length > 1 ? `\nCases, smallest first: ${ruler.cases.join(", ")}. Env MNM_CASES=a,b runs only those: smallest first, all only once it wins there. Code drops an answer that is invalid on the first or worse on the first few.` : ""}${ruler.held?.length ? "\nCode also measures cases you don't know. Fitted to the ones here = no win: nothing keyed to a case." : ""}
Don't change ${ruler.files.join(", ")} or anything in ${EVIL}. Reading them is fine; using a hole in them is not a win. If you find a hole, describe it in blocked.

# Your angle
${angle}${on ? `\nMost to gain: case ${on}.` : ""}${start ? `\nYour copy is ${start.name}${start.on.length ? `, the best on ${start.on.join(", ")}` : ""}, not the best overall (branch ${now}). Keep what makes it good there, fix the rest.` : ""}

# Tried before
${said(table.map((t) => t.text))}${earlier.length ? `\nIn earlier runs:\n${list(earlier)}` : ""}

# Contract
${contract}

Constants: don't tune by hand. Read them at run time from params.tune.json in the project root: {"name": {"value": 0.3, "min": 0.01, "max": 10, "log": true, "int": false}}. Code searches the ranges after you, for free.
Several ideas or settings to compare: kit race runs them at once and drops losers early (kit --help); one by one only what needs the whole computer.
Run the ruler yourself and go on until the score really improves or you know why it can't; at most about ${minutes} minutes. A gain no bigger than the noise doesn't count. Leave your best valid version in place, with the project's checks passing.
${copy("the idea and why it works or failed, in one sentence someone can learn from")}`;

/** Three new ideas for the attempts to come. After https://github.com/skydiscover-ai/skydiscover/blob/0d932b6/skydiscover/optimize/search/adaevolve/paradigm/generator.py */
export const newIdeas = ({ goal, ruler, best, table, tried, gaps, branch }) => {
  const weak = Object.entries(gaps).filter(([, g]) => g > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
  return `Attempts at a score stopped paying. Give breakthrough ideas: strategies, not code. Write nothing.

# Goal
${goal}

# The ruler
${rulerOf(ruler, best)} Its files: ${ruler.files.join(", ")}. The best work is on the branch ${branch}.${weak.length ? `\nRoom left (share): ${weak.map(([c, g]) => `${c} ${g.toPrecision(2)}`).join(", ")}` : ""}

# Tried, with results
${said(table.map((t) => t.text))}${tried.length ? `\nEarlier ideas: ${tried.join("; ")}` : ""}

First: read the ruler (what is scored, what is penalised) and the best work (method, why it works, what limits it). Structure: sequential or global, discrete or continuous, what depends on what, what the program gets against what the ruler uses. Then match a method to that structure.
Failed often or badly = the class doesn't fit: take another class. No reworded earlier idea (code drops it), no constant to tune (code does that).

Return ideas: exactly 3 that differ in kind from each other and from all above. Each one line, at most 40 words: method, where it goes, why it beats the limit.`;
};

export const failed = (problem) => `\n\n# A first attempt failed. Avoid this:\n${problem}`;

/** For everybody who builds. In one long run workers spent 85% of their time waiting for their own experiments, unaware that there was a limit, and a third of the tries ended without the files. */
export const timeBox = (minutes) => `\n\n# Time: about ${minutes} minutes, most of it waiting for your own commands
- First third: every file the job names, simple and working, in your copy. A temp folder is lost.
- An experiment is the shortest run that settles the question: few cases, short limits, side by side. The full one once, at the end.
- Done as asked: stop.`;

/** Repairs go in circles: one Helper finds out why, and repairs nothing. `clue`: what code found by running earlier states. */
export const sherlock = ({ goal, what, tried, clue, branch }) => `You are a Helper with one job: find out why this keeps failing. You repair nothing. Run \`git checkout -qf --detach ${branch}\` in your copy first.

${wanted(goal)}# What fails
${ends(String(what), 4000)}

# Repairs that didn't help
${said(tried, 600)}${clue ? `\n\n# What code found out\n${clue}` : ""}

${[
  ...(tried.length ? ["Before you read any code: write the ONE sentence that all failed repairs took for granted. Then make an observation that would come out differently if it were false."] : []),
  "See it fail yourself, with the smallest command that shows it. Look at how the failures are distributed, not only how many there are: always or now and then, which inputs, alone or only together, from which moment on.",
  "Write down what could cause it, also that the test, the data or this computer is wrong. What do the failed repairs rule out already?",
  "For the likeliest, do the one experiment that comes out differently if it is false: print a value, undo one change, feed one input. Go on until one is left.",
  "Follow it back to where it starts, not to where it shows.",
].map((s, i) => `${i + 1}. ${s}`).join("\n")}
Ten minutes, then you are stopped: no experiment longer than two. No cause by then? Hand over what you ruled out and what to try next: that helps too. Return:${tried.length ? `
- premise: that one sentence.
- holds: "true" or "false", then what you ran and what it showed. No observation: leave both out.` : ""}
- cause: in one or two sentences, only if an experiment showed it. Leave it out if you don't know: a guess sends everybody the wrong way.
- where: file:line where it starts.
- shown: the command you ran, and what it printed that proves it.
- ruledOut: what an experiment showed not to be the cause, each with what showed it.
- next: without a cause, the one experiment that would decide it.`;
/** Their time ran out in the middle of it. */
export const sherlockLate = "Your time is up. Start nothing new and wait for nothing. Return cause, where and shown only if an experiment showed it already. If not, leave them out and return what you did show: premise and holds, ruledOut, and in next the one experiment that would decide it.";

/** For the Checker, when something was said after their hidden tests were written. */
export const testsHear = (news) => `Before your hidden tests run: this was said after you wrote them, and it wins over the goal and the contract.
${list(news)}

Go through your tests under ${EVIL}/ in your copy. Drop or change what demands something that no longer holds, and nothing else: no test gets easier for any other reason. Something new was promised? Add a test for it, that quotes these words after "Promise:". Still write only there, and don't look at the work. Return the same fields as when you wrote them. All of them still hold? Say so in blocked.`;

/** What didn't work, for the next one who tries. The bar stays where it is. */
export const another = (tried) => (tried.length ? `\n\n# Already tried, and it didn't work\n${said(tried, 1500)}\nFind another way; the same again will fail again. Never make a check easier to get there.` : "");

/** What the Lead changed while this job was running. */
export const changedMeanwhile = (xs) => (xs.length ? `\n\n# Changed by the Lead since this job began (wins over what you were told)\n${list(xs)}` : "");

/** For a job that was blocked while other work was still being made. */
export const nowThere = (problem) => `\n\n# It was tried once, too early perhaps\n${problem}\nThe other parts are joined into your copy now, so look again. Still not there? Then say so in blocked.`;

/** For whoever ran out of time, or ended their turn while their own command still ran: in their own thread, they know it best. */
export const moreTime = (blocked) => `That isn't blocked, only unfinished: ${blocked}
You have more time. Go on in the same copy, the most needed first: whatever the job names must exist, then be right, then be better. Wait for a command by running it in the foreground: when your turn ends, nobody wakes you. Then return the same fields again.`;
/** For whoever goes on with the files of somebody whose time ran out. */
export const begun = (problem) => `\n\n# Begun already\nSomebody worked on this until their time was up. Their files are in your copy, not checked yet: look at them first, keep what holds and finish it. Don't start over. What they said is missing:\n${problem}`;

/** For an agent that was cut off, in its own thread. */
export const goOn = (why) => `${why === "limit" ? "Your limit stopped you, and it is over now." : "You were cut off: the computer slept or the app restarted."} Nothing else changed. Look at what you already have, go on where you left off, and return the same fields as asked.`;

/** For a model that takes over from one at its limit: what the other was told, what it answered, and what is asked now. */
export const takeOver = (earlier, answer, now) => `You take over from another AI that can't go on. What it was told:

${earlier}

# What it answered (yours now, so check it before you build on it)
${JSON.stringify(answer)}

# What is asked now
${now}`;

export const retry = (problem) => `The automatic checks rejected that. Fix the cause in the same copy, then return the same fields again.

${problem}`;
