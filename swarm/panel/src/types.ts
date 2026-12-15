// Data contract of the MnM swarm server (mnm repo, docs/SWARM-API.md).

export type JobState = "working" | "retrying" | "done" | "failed";
export type Stance = "agree" | "dispute" | "refine";

interface Base {
  readonly at: string;
  readonly plain?: string;
}

/** plan: the council answers a question. build: the whole team makes something. */
export type Mode = "plan" | "build";

export interface StartEvent extends Base {
  readonly type: "start";
  readonly mode?: Mode;
  readonly goal?: string;
  readonly project?: string;
  readonly branch?: string;
  readonly runId?: string;
}
export interface PhaseEvent extends Base {
  readonly type: "phase";
  readonly phase: string;
}
export interface SaidEvent extends Base {
  readonly type: "said";
  readonly who: string;
  readonly role?: "council" | "manager" | string;
  readonly model?: string;
  readonly ok?: boolean;
  readonly text?: unknown;
  readonly thread?: string;
}
/** An AI has started on something it will report with `said`. */
export interface ThinkingEvent extends Base {
  readonly type: "thinking";
  readonly who: string;
  readonly model?: string;
}
export interface DebateEvent extends Base {
  readonly type: "debate";
  readonly from: string;
  readonly to: string;
  readonly stance: string;
  readonly about?: string;
  readonly text?: unknown;
}
export interface QuestionEvent extends Base {
  readonly type: "question";
  readonly id: string;
  readonly wait?: string;
  readonly title?: string;
  readonly choices?: ReadonlyArray<unknown>;
  readonly state?: "open" | "answered" | string;
  readonly choice?: string;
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
}
export interface GateResult {
  readonly name: string;
  readonly ok: boolean;
}
export interface GateEvent extends Base {
  readonly type: "gate";
  readonly name: string;
  readonly ok: boolean;
  readonly results?: ReadonlyArray<GateResult>;
}
export interface EndEvent extends Base {
  readonly type: "end";
  readonly branch?: string;
  readonly ok?: boolean;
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
}
export interface Answer {
  readonly decision: string;
  readonly why: string;
  readonly claims: ReadonlyArray<{ readonly text: string; readonly state: "checked" | "wrong" | "unsure"; readonly how: string }>;
  readonly rejected: ReadonlyArray<{ readonly option: string; readonly why: string }>;
  readonly unsure: ReadonlyArray<string>;
  readonly next: ReadonlyArray<string>;
}
/** The user, or their agent, told the team something. `to` is a name or "all". */
export interface SteerEvent extends Base {
  readonly type: "steer";
  readonly from: string;
  readonly to: string;
  readonly text: string;
}
/** An AI's answer to that. */
export interface ReplyEvent extends Base {
  readonly type: "reply";
  readonly who: string;
  readonly model?: string;
  readonly text: string;
}

export type SwarmEvent =
  | StartEvent
  | PhaseEvent
  | SaidEvent
  | ThinkingEvent
  | DebateEvent
  | QuestionEvent
  | PlanEvent
  | JobEvent
  | GateEvent
  | SteerEvent
  | ReplyEvent
  | EndEvent;

export interface RunSummary {
  readonly id: string;
  readonly runId?: string | null;
  readonly goal?: string | null;
  readonly project?: string | null;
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
}
export interface ModelInfo {
  readonly id: string;
  readonly name?: string;
  readonly provider?: string;
  readonly family?: string;
  readonly free?: boolean;
  readonly efforts?: ReadonlyArray<string>;
}
export interface Pick {
  readonly id: string;
  readonly score: number;
  readonly effort?: string;
  readonly why?: string;
}
export type PickRole = "council" | "manager" | "easy" | "medium" | "hard";
export interface ModelsResponse {
  readonly providers: ReadonlyArray<ProviderInfo>;
  readonly models: ReadonlyArray<ModelInfo>;
  readonly picks: Partial<Record<PickRole, ReadonlyArray<Pick>>>;
}

export interface SwarmConfig {
  readonly mode?: Mode;
  readonly roles: { council: string[]; manager: string[]; worker: string[] };
  readonly effort: {
    council: string;
    manager: string;
    worker: { easy: string; medium: string; hard: string };
  };
  readonly quotaFloor: { council: number; manager: number; worker: number };
  readonly providers: Record<string, boolean>;
  readonly freeModels: boolean;
  /** Models never to use. */
  readonly off?: ReadonlyArray<string>;
  readonly workers: number;
  readonly askTimeout?: string;
  readonly council?: { readonly debate?: boolean };
  readonly harshTests?: boolean;
  readonly laneReview?: boolean;
  readonly improve?: boolean;
  readonly review?: boolean;
  readonly ask?: boolean;
}

/** Settings for the next run only. What is left out follows the settings for every run. */
export interface RunOptions {
  readonly mode?: Mode;
  readonly only?: ReadonlyArray<string>;
  readonly effort?: SwarmConfig["effort"];
  readonly size?: "small" | "normal" | "large";
  readonly council?: { readonly debate: boolean };
  readonly harshTests?: boolean;
  readonly laneReview?: boolean;
  readonly improve?: boolean;
  readonly review?: boolean;
  readonly ask?: boolean;
}
