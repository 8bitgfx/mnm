// Data contract of the MnM swarm server (mnm repo, docs/SWARM-API.md).

export type JobState = "working" | "retrying" | "done" | "failed";
export type Stance = "agree" | "dispute" | "refine";

interface Base {
  readonly at: string;
  readonly plain?: string;
}

export type Contribute = "off" | "ask" | "auto";
/** Something noted about MnM itself. With `print` it is ready, and title, body and diff are exactly what would be sent. */
export interface Report {
  readonly id: string;
  readonly state: string;
  readonly text: string;
  readonly url: string | null;
  readonly sentAt?: string | null;
  readonly why: ReadonlyArray<string>;
  readonly stopped: boolean;
  /** It takes the user. A server from before this doesn't say. */
  readonly waits?: boolean;
  readonly title?: string;
  readonly body?: string;
  readonly diff?: string | null;
  readonly print?: string;
  readonly seen?: number;
  /** What it cost so far, where MnM's own code measured it. */
  readonly minutes?: number;
  /** The fix that didn't hold: it was meant to be gone, and a run that had the fix showed it again. */
  readonly back?: { readonly run: string; readonly at: string; readonly commit: string } | null;
  /** The same problem in other words, shown as this one line. */
  readonly also?: ReadonlyArray<string>;
  readonly tried?: string | null;
  readonly fixable?: boolean;
}

/** All that was noted, and what MnM says about its own getting better. A server from before this only has `items`. */
export interface Reports {
  readonly items: ReadonlyArray<Report>;
  /** Why nothing is sent by itself now, though it should be. */
  readonly blocked?: string | null;
  /** Earlier problems that were fixed, and whether they stayed away. */
  readonly held?: ReadonlyArray<{ readonly key: string; readonly state: string; readonly text: string }>;
  /** What MnM did about its own instructions, the newest first. */
  readonly learned?: { readonly did: ReadonlyArray<{ readonly at: string; readonly text: string; readonly more: string }> };
}

/** plan: the council answers a question. build: the whole team makes something. */
export type Mode = "plan" | "build";

export interface StartEvent extends Base {
  readonly type: "start";
  readonly mode?: Mode;
  /** The stages this run goes through. */
  readonly steps?: ReadonlyArray<string>;
  /** The roles that will take part, so they can be seated before they work. Missing in logs of older versions. */
  readonly team?: ReadonlyArray<string>;
  readonly goal?: string;
  readonly project?: string;
  readonly branch?: string;
  readonly runId?: string;
  /** The finished run this one goes on from. */
  readonly parent?: string;
}
export interface PhaseEvent extends Base {
  readonly type: "phase";
  readonly phase: string;
  /** Roles of the start's `team` that won't come after all. */
  readonly skip?: ReadonlyArray<string>;
}
export interface SaidEvent extends Base {
  readonly type: "said";
  readonly who: string;
  readonly role?: "council" | "manager" | string;
  readonly model?: string;
  readonly ok?: boolean;
  readonly text?: unknown;
  readonly thread?: string;
  /** The question has its own card and line, so this isn't shown again. */
  readonly quiet?: boolean;
}
/** The Librarian summed up files or sorted notes, next to the work. */
export interface CardsEvent extends Base {
  readonly type: "cards";
  readonly who?: string;
  readonly model?: string;
  readonly thread?: string;
}
/** An AI has started on something it will report with `said`. */
export interface ThinkingEvent extends Base {
  readonly type: "thinking";
  readonly who: string;
  readonly model?: string;
  /** The T3 step, which a `thread` event ties to a thread. */
  readonly step?: string;
  readonly thread?: string;
  /** What a helper is finding out. */
  readonly about?: string;
}
export interface DebateEvent extends Base {
  readonly type: "debate";
  readonly from: string;
  readonly to: string;
  readonly stance: string;
  /** Part of the questions that push: it asks for more, and is no objection. */
  readonly push?: boolean;
  readonly about?: string;
  readonly text?: unknown;
}
export interface QuestionEvent extends Base {
  readonly type: "question";
  readonly id: string;
  readonly wait?: string;
  /** Who asks. Logs from before this field: the Questioner. */
  readonly who?: string;
  /** Where things stand and why it matters, for somebody who saw none of the work. */
  readonly context?: string;
  readonly title?: string;
  readonly choices?: ReadonlyArray<unknown>;
  readonly state?: "open" | "answered" | string;
  readonly choice?: string;
  /** How long it waits for an answer, such as "10 minutes". */
  readonly timeout?: string;
  /** The time was up, so the choice isn't the user's. */
  readonly unanswered?: boolean;
}
export interface PlanTask {
  readonly id?: string;
  readonly title?: string;
  readonly difficulty?: string;
  readonly needs?: ReadonlyArray<string>;
}
export interface PlanLane {
  readonly id: string;
  readonly title?: string;
  readonly goal?: string;
  readonly tasks?: ReadonlyArray<PlanTask>;
}
export interface PlanEvent extends Base {
  readonly type: "plan";
  readonly summary?: string;
  readonly lanes?: ReadonlyArray<PlanLane>;
}
export interface JobEvent extends Base {
  readonly type: "job";
  readonly job: string;
  readonly lane?: string;
  readonly label?: string;
  readonly model?: string;
  readonly difficulty?: string;
  readonly state: JobState | string;
  readonly text?: unknown;
  readonly seconds?: number;
  readonly thread?: string;
  readonly why?: string;
  readonly step?: string;
  /** The checks that ran on this part. */
  readonly checks?: ReadonlyArray<GateResult>;
}
export interface GateResult {
  readonly name: string;
  readonly ok: boolean;
  /** Failed before this work too, so it isn't blamed on it. */
  readonly known?: boolean;
  /** A check of a mod that could not run: no pass, and nobody's fault. */
  readonly broken?: boolean;
  /** Passed earlier on exactly the same files, so it didn't run again. */
  readonly cached?: boolean;
  readonly cmd?: string;
  /** The end of what it printed. */
  readonly said?: string;
  readonly failing?: ReadonlyArray<string>;
  /** How many tests passed and failed, where the test runner says so. */
  readonly counts?: { readonly passed: number; readonly failed: number };
  /** Hidden tests the Checker ruled wrong, so they don't count against the work. */
  readonly excused?: ReadonlyArray<string>;
  /** Passed in the round before on the same files, so it didn't run again. */
  readonly reused?: boolean;
  readonly skipped?: number;
}
export interface GateEvent extends Base {
  readonly type: "gate";
  readonly name: string;
  readonly ok: boolean;
  readonly results?: ReadonlyArray<GateResult>;
  readonly problem?: string;
}
/** One check of the finished work, while code runs them all. */
export interface CheckStep {
  readonly name: string;
  readonly state: "wait" | "now" | "ok" | "bad";
  /** How far it is, where the test tool says so. */
  readonly percent?: number;
}
export interface ChecksEvent extends Base {
  readonly type: "checks";
  readonly name: string;
  readonly checks: ReadonlyArray<CheckStep>;
}
/** The T3 thread of a step, known as soon as its agent started. */
export interface ThreadEvent extends Base {
  readonly type: "thread";
  readonly step: string;
  readonly thread: string;
}
/** A long output was shortened for an agent, in characters. */
export interface SavedEvent extends Base {
  readonly type: "saved";
  readonly what: string;
  readonly from: number;
  readonly to: number;
}
/** What somebody got from the project's notebook, and code that already exists. */
export interface RecallEvent extends Base {
  readonly type: "recall";
  readonly who: string;
  readonly notes?: ReadonlyArray<string>;
  readonly found?: ReadonlyArray<string>;
}
export interface EndEvent extends Base {
  readonly type: "end";
  readonly branch?: string;
  readonly ok?: boolean;
  /** Nothing had to be built. */
  readonly idle?: boolean;
  /** Only when it ended early: T3 Code's word for how, such as "cancelled". */
  readonly outcome?: string;
  readonly summary?: unknown;
  readonly size?: unknown;
  readonly checks?: unknown;
  readonly unfinished?: unknown;
  readonly droppedTests?: unknown;
  readonly openFindings?: unknown;
  /** Checks that should have happened and didn't. */
  readonly unproven?: unknown;
  readonly notes?: unknown;
  /** Only in plan mode. */
  readonly answer?: Answer;
  readonly askedStatus?: AskedStatus;
  readonly bestLead?: BestLead;
}
/** The outcome in plain words. `failed`: no AI could write it. */
export interface SimpleEvent extends Base {
  readonly type: "simple";
  readonly failed?: boolean;
  readonly answer?: string;
  readonly why?: ReadonlyArray<string>;
  readonly sure?: string;
  readonly next?: string;
  readonly askedStatus?: AskedStatus;
  readonly bestLead?: BestLead;
  /** The user switched plain words off: these are only for the report. */
  readonly only?: "report";
}
/** A Show & Tell report was written: the final one, or one on the work so far. */
export interface ReportEvent extends Base {
  readonly type: "report";
  readonly file: string;
  readonly path?: string;
  readonly title?: string;
  readonly final?: boolean;
  readonly step?: string;
}
/** What all the AIs on one model used together. */
export interface ModelSpend {
  readonly model: string | null;
  /** How many AIs ran on it. */
  readonly used: number;
  /** Read again from the cache, which is cheap. */
  readonly cached: number;
  readonly tokens: number;
  /** Null when nobody lists a price for this model. */
  readonly usd: number | null;
  /** Its turns nobody counted. */
  readonly missing: number;
}
/** One AI of the run, for its own sheet. */
export interface AgentSpend {
  readonly who: string;
  readonly model: string | null;
  readonly tokens: number;
  readonly cached: number;
  readonly usd: number | null;
  readonly missing: number;
  readonly context: { readonly used: number; readonly max: number | null } | null;
}
export interface Spend {
  readonly agents: ReadonlyArray<AgentSpend>;
  readonly models: ReadonlyArray<ModelSpend>;
  readonly total: { readonly tokens: number; readonly usd: number; readonly priced: boolean };
  /** Turns nobody counted. */
  readonly missing: number;
}
export type AskedStatus = "supported" | "mixed" | "failed";
export type LeadStrength = "established" | "suggestive" | "thin";
export interface BestLead {
  readonly finding: string;
  readonly scope: string;
  readonly effect: string;
  readonly strength: LeadStrength;
  readonly verifyNext: string;
  /** What failed, in the run's own words: the headline opens with it. */
  readonly failure?: string;
}
export interface Answer {
  readonly decision: string;
  readonly why: string;
  readonly claims: ReadonlyArray<{ readonly text: string; readonly state: "checked" | "wrong" | "unsure"; readonly mark?: string; readonly how: string }>;
  readonly rejected: ReadonlyArray<{ readonly option: string; readonly why: string }>;
  readonly unsure: ReadonlyArray<string>;
  readonly next: ReadonlyArray<string>;
  readonly askedStatus?: AskedStatus;
  readonly bestLead?: BestLead;
}
/** The user, or their agent, told the team something. `to` is a name or "all". */
export interface SteerEvent extends Base {
  readonly type: "steer";
  readonly from: string;
  readonly to: string;
  readonly text: string;
  /** They are free, so an answer follows. */
  readonly reply?: boolean;
}
/** An AI's answer to that. */
export interface ReplyEvent extends Base {
  readonly type: "reply";
  readonly who: string;
  readonly model?: string;
  readonly text: string;
}

/** It waits for a limit to end or to be set going again (`until`), goes on ("over"), or MnM gave up on it. */
export interface WaitEvent extends Base {
  readonly type: "wait";
  readonly state: "waiting" | "over" | "gave up";
  readonly until?: string;
  /** limit: inside the run, and it goes on by itself. paused: T3 Code paused it. */
  readonly why?: "limit" | "paused";
}
/** A paused run was set going again. */
export interface ResumedEvent extends Base {
  readonly type: "resumed";
}
/** Something the user said is kept for every run of this project. */
export interface RuleEvent extends Base {
  readonly type: "rule";
  readonly id: string;
  readonly text: string;
}
export interface Rule {
  readonly id: string;
  readonly text: string;
}

export type SwarmEvent =
  | WaitEvent
  | ResumedEvent
  | RuleEvent
  | StartEvent
  | PhaseEvent
  | SaidEvent
  | CardsEvent
  | ThinkingEvent
  | DebateEvent
  | QuestionEvent
  | PlanEvent
  | JobEvent
  | GateEvent
  | ChecksEvent
  | ThreadEvent
  | SavedEvent
  | RecallEvent
  | SteerEvent
  | ReplyEvent
  | SimpleEvent
  | ReportEvent
  | EndEvent;

export interface RunSummary {
  readonly id: string;
  readonly runId?: string | null;
  readonly goal?: string | null;
  readonly project?: string | null;
  /** The T3 Code thread whose agent started it. None from the panel. */
  readonly thread?: string | null;
  /** The finished run this one goes on from ("Go on with this"). */
  readonly parent?: string | null;
  readonly startedAt?: string | null;
  readonly endedAt?: string | null;
  readonly phase?: string | null;
  readonly ok?: boolean | null;
  /** Questions that wait for the user. */
  readonly waiting?: number;
}

export interface ProviderInfo {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly quota: { left: number; resetsAt?: string | null; label?: string | null } | null;
  /** Why there is no number. */
  readonly note?: string | null;
  /** The faster modes its models have in T3 Code, slowest first. */
  readonly speeds?: ReadonlyArray<Speed>;
}
/** How fast a provider answers. "off" is its normal speed and price. */
export type Speed = "off" | "fast" | "superfast" | "ultrafast";
export interface ModelInfo {
  readonly id: string;
  readonly name?: string;
  readonly provider?: string;
  readonly family?: string;
  readonly free?: boolean;
  /** It runs on the user's own computer or network: is it on right now? */
  readonly local?: "on" | "off";
  readonly efforts?: ReadonlyArray<string>;
}
export interface Pick {
  readonly id: string;
  readonly score: number;
  readonly effort?: string;
  readonly why?: string;
}
export type PickRole = "council" | "manager" | "easy" | "medium" | "hard" | "wildcard";
export interface ModelsResponse {
  readonly providers: ReadonlyArray<ProviderInfo>;
  readonly models: ReadonlyArray<ModelInfo>;
  readonly picks: Partial<Record<PickRole, ReadonlyArray<Pick>>>;
  /** When each source of scores last answered, in ms. */
  readonly scoresAt?: Readonly<Record<string, number>>;
  readonly scoresKey?: boolean;
}

export interface SwarmConfig {
  readonly mode?: Mode;
  readonly roles: { council: string[]; reviewer?: string[]; manager: string[]; worker: string[]; explainer?: string[]; wildcard?: string[] };
  readonly effort: {
    council: string;
    manager: string;
    worker: { easy: string; medium: string; hard: string };
  };
  readonly quotaFloor: { council: number; manager: number; worker: number };
  readonly providers: Record<string, boolean>;
  /** The fastest mode allowed for a provider (off when missing) and for a role (no limit of its own when missing). The lower one counts. */
  readonly speed?: {
    readonly providers?: Readonly<Record<string, Speed>>;
    readonly roles?: { readonly council?: Speed; readonly reviewer?: Speed; readonly manager?: Speed; readonly worker?: Speed; readonly explainer?: Speed; readonly wildcard?: Speed };
  };
  /** Overrides for automatic MCP, plugin, skill, and optional built-in tool loading in swarm worktrees. */
  readonly context?: Record<string, boolean | ContextMode>;
  readonly freeModels: boolean;
  /** Models never to use. */
  readonly off?: ReadonlyArray<string>;
  readonly workers: number;
  readonly askTimeout?: string;
  readonly council?: { readonly debate?: boolean };
  /** The questions that push. Older servers don't send them. */
  readonly pushes?: ReadonlyArray<string>;
  readonly harshTests?: boolean;
  readonly improve?: boolean;
  readonly review?: boolean;
  readonly ask?: boolean;
  readonly wildcard?: boolean;
  readonly autoUpdate?: boolean;
  readonly tidyAgents?: boolean;
  /** In shared projects MnM takes, answers and lets work in by itself. Older servers don't send it. */
  readonly together?: boolean;
  /** Results and chat answers in plain words. */
  readonly simple?: boolean;
  /** A report with pictures after each run and long step. Missing means on: older servers don't send it. */
  readonly showAndTell?: boolean;
  /** Whether agents may fix MnM itself and offer the fix to everyone. Older versions don't have it. */
  readonly contribute?: Contribute;
}

/** What is still to set up, for the first-run screen. */
export interface FirstRun {
  /** Nobody has used or set up MnM on this computer yet. */
  readonly fresh: boolean;
  /** The settings the user picked, such as "mode" or "roles.reviewer". */
  readonly set: ReadonlyArray<string>;
  /** Whether Workflows is on in T3 Code. null when nobody knows. */
  readonly workflows: boolean | null;
  /** AIs that T3 Code may not read the limits of yet. */
  readonly usage: ReadonlyArray<string>;
  readonly scoresKey: boolean;
}

/** Which version is installed, and what is known about a newer one. */
export interface UpdateState {
  /** The number people know it by, like 3.4.0. Older servers don't send it. */
  readonly version?: string;
  readonly commit: string | null;
  readonly installedAt: string | null;
  /** False when it was installed from a folder with changes of its own. */
  readonly clean: boolean;
  readonly installing: boolean;
  /** Seen on GitHub in the last day. Both false and null: nobody has looked, or `why` says what is in the way. */
  readonly current: boolean;
  readonly newer: string | null;
  readonly why: string | null;
  readonly failed: boolean;
  /** What to run when nobody knows the version. */
  readonly fix?: string;
}

/** Whether this project's notes go into its repository, and how many are there, whoever shared them. */
export interface Sharing {
  readonly on: boolean;
  readonly there: number;
}

/** One bot of the user, in one Discord server or Slack workspace. `state`: how its line is. */
export interface ChatBot {
  readonly id: string;
  readonly chat: string;
  readonly name: string;
  readonly serverName: string;
  readonly me: { readonly id: string; readonly name: string };
  /** `me` is whoever clicked Allow in Slack, and nobody knows whether that is the user. */
  readonly guessed?: boolean;
  readonly people: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly state: "up" | "down" | "refused" | "off";
  readonly why: string;
  readonly projects: ReadonlyArray<{ readonly project: string; readonly url: string; readonly note: string; readonly trouble?: string; readonly moved?: { readonly chat: string; readonly name: string; readonly serverName: string } | null }>;
}
/** A connection that isn't ready. `step`: server (nobody let the bot in yet), choose, install (Slack), room. */
export interface ChatSetup {
  readonly chat: string;
  readonly name: string;
  readonly project: string;
  readonly step: string;
  readonly url: string;
  /** Slack: the page with the bot's token, for when it doesn't lead back to MnM. */
  readonly byHand?: string;
  readonly servers: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly error: string;
  /** It can't go on without a new key. */
  readonly refused?: boolean;
}
export interface ChatKind {
  readonly chat: string;
  readonly name: string;
  readonly page: string;
  readonly key: string;
  readonly steps: ReadonlyArray<string>;
}
export interface Chats {
  /** The bot that the project asked about is connected to. */
  readonly here?: string | null;
  readonly bots: ReadonlyArray<ChatBot>;
  readonly setups: ReadonlyArray<ChatSetup>;
  readonly chats: ReadonlyArray<ChatKind>;
}

/** Work that waits for the user's yes before others see it (`asked`), or a goal that is shared (`on`). */
export interface ShareRow {
  readonly id: string;
  readonly project: string;
  readonly kind: "goal" | "task";
  readonly title: string;
  readonly goal: string;
  readonly files: ReadonlyArray<string>;
  readonly check: string;
  readonly state: "asked" | "on";
  readonly why: string;
  readonly at: string;
  readonly parts: number;
}

export interface ModStatus {
  readonly level: "ok" | "warn" | "bad";
  readonly text: string;
  /** "" when nobody said. */
  readonly at: string;
  readonly data: unknown;
}
/** What a mod needs: a key of the user, a command, or an MCP server of their agents. */
export interface ModNeed {
  readonly kind: "key" | "cli" | "mcp";
  readonly name: string;
  readonly why: string;
  readonly url: string;
  /** The command that brings it. The user runs it, or tells an agent to. */
  readonly install: string;
  readonly optional: boolean;
  readonly have: boolean;
}

/** Something others made for MnM: a watchdog, a screen, a skill, buttons, or all of them (modlist.ts mends what the server says). */
export interface Mod {
  readonly id: string;
  readonly name: string;
  readonly about: string;
  readonly version: string;
  readonly state: "on" | "off" | "waiting";
  /** Its files changed after it was installed, so it waits again. */
  readonly changed: boolean;
  /** Of the files that wait for a yes. "" when there are none that can be used. */
  readonly hash: string;
  readonly from: string;
  /** Every command it would run. */
  readonly runs: ReadonlyArray<string>;
  readonly panel: boolean;
  /** Its screen fills the sheet and brings its own buttons. */
  readonly app?: boolean;
  /** An SVG, only ever shown as a picture. */
  readonly icon?: string;
  readonly skill: boolean;
  /** It joins runs about its field. */
  readonly team?: boolean;
  readonly actions: ReadonlyArray<{ readonly id: string; readonly label: string; readonly confirm: string }>;
  readonly needs: ReadonlyArray<ModNeed>;
  readonly status: ModStatus | null;
  /** An agent asks the user for it. */
  readonly ask: { readonly why: string; readonly by: string; readonly at: string } | null;
  /** From MnM's own library, read and approved there. */
  readonly official: boolean;
  /** When each run used it last; "chat" is an agent outside of a run. */
  readonly used: Readonly<Record<string, string>>;
  /** A newer one waits, and the old one goes on meanwhile. */
  readonly update: { readonly version: string; readonly hash: string; readonly from: string; readonly runs: ReadonlyArray<string>; readonly needs: ReadonlyArray<ModNeed> } | null;
}

/** A mod in the library, and whether the user has it: `older` is an older version, `other` one from somewhere else with the same id. */
/** A key the user saved. Its value never comes here. */
export interface SavedKey {
  readonly name: string;
  readonly about: string;
  readonly at: string | null;
  readonly used: string | null;
  /** The system encrypts it. */
  readonly safe: boolean;
}

/** An agent asks for a key. */
export interface KeyAsk {
  readonly name: string;
  readonly why: string;
  readonly by: string;
  /** The page to get it from, or "". */
  readonly url: string;
  readonly at: string;
  /** There is one of that name, which a new one replaces. */
  readonly had: boolean;
}

export interface Keyring {
  readonly keys: ReadonlyArray<SavedKey>;
  readonly asks: ReadonlyArray<KeyAsk>;
}

export interface LibraryMod {
  readonly id: string;
  readonly name: string;
  readonly about: string;
  readonly version: string;
  readonly needs: ReadonlyArray<ModNeed>;
  readonly runs: ReadonlyArray<string>;
  readonly hash: string;
  readonly panel: boolean;
  readonly icon?: string;
  readonly skill: boolean;
  /** It joins runs about its field. */
  readonly team?: boolean;
  readonly have: "no" | "yes" | "older" | "other";
}
export interface ModShelf {
  readonly mods: ReadonlyArray<LibraryMod>;
  /** Why it couldn't be reached. What is shown then is the last copy. */
  readonly why: string;
}

export type ContextMode = "on" | "demand" | "off";

/** One MCP server, plugin, skill, or optional built-in tool discovered for the Skills & MCPs tab. */
export interface ContextItem {
  readonly name: string;
  readonly kind: "mcp" | "plugin" | "skill" | "tool";
  readonly uses: number;
  readonly locked: boolean;
  readonly core: boolean;
  readonly autoMode: ContextMode;
  readonly mode: ContextMode;
  readonly on: boolean;
}
export interface ContextResponse {
  readonly items: ReadonlyArray<ContextItem>;
  readonly summary: { readonly total: number; readonly on: number; readonly demand: number; readonly off: number };
}

/** Settings for the next run only. What is left out follows the settings for every run. */
export interface RunOptions {
  readonly mode?: Mode;
  readonly only?: ReadonlyArray<string> | undefined;
  readonly effort?: SwarmConfig["effort"] | undefined;
  readonly size?: "small" | "normal" | "large" | undefined;
  readonly council?: { readonly debate: boolean };
  readonly harshTests?: boolean;
  readonly improve?: boolean;
  readonly review?: boolean;
  readonly ask?: boolean;
  readonly wildcard?: boolean;
  readonly showAndTell?: boolean;
}
