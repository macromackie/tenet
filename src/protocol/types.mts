/**
 * Port types of the worker: the calls between worker folders.
 * Wire types of the job protocol are derived from the schemas beside this file.
 */
import type { Case, Edit, Finding, State } from './clause/index.mts';
import type { Contract } from './contract/index.mts';

/**
 * What a case changes, and nothing of its answer: its edits or its tree, never its name, kind, expected state or
 * `why`. A reading or a check sees a case only this way, so it cannot answer from the cases file.
 */
export type BlindCase = { readonly edits?: readonly Edit[]; readonly tree?: string };

/** The project as it is, or one case applied to a view of it. `root` is the project root on the host. */
export type Tree = { readonly case?: BlindCase; readonly root: string };

/** What one decider says about one clause. */
export type Decision = {
  readonly clause: string;
  readonly findings: readonly Finding[];
  readonly state: State;
  readonly why: string;
};

/** Input of a decider. */
export type DecideInput = { readonly clauses: readonly string[]; readonly contract: Contract; readonly tree: Tree };

/** Limits of one sandboxed command. */
export type Limits = {
  readonly cpuSeconds?: number;
  readonly memoryBytes?: number;
  readonly outputBytes?: number;
  readonly wallMs?: number;
};

/** Input of the sandbox. `cwd` is relative to `root`. */
export type IsolatedInput = {
  readonly argv: readonly string[];
  readonly cwd: string;
  readonly edits?: readonly Edit[];
  readonly env?: Readonly<Record<string, string>>;
  /** The governed files of a check's contract, relative to the scope. The check reads them from `TENET_FILES`. */
  readonly files?: readonly string[];
  readonly limits?: Limits;
  readonly root: string;
  readonly scope?: string;
  readonly tree?: string;
};

/** How one sandboxed command ended. */
export type Isolated = {
  readonly ended: 'exit' | 'limit' | 'spawn' | 'timeout';
  // ast-grep-ignore: absent-literal-types-typescript -- The sandbox reports no exit code as null, as `FailedCheck.exit` does on the wire.
  readonly exit: number | null;
  readonly ms: number;
  readonly output: string;
  readonly truncated: boolean;
};

/** Runs one command in isolation. */
export type RunIsolated = (input: IsolatedInput) => Promise<Isolated>;

/** The result of one listed check on one tree. */
export type CheckRun = {
  readonly clause: string;
  // ast-grep-ignore: absent-literal-types-typescript -- A check with no exit code reports null, as `FailedCheck.exit` does on the wire.
  readonly exit: number | null;
  readonly findings: readonly Finding[];
  readonly ms: number;
  readonly output: string;
  readonly result: 'error' | 'holds' | 'violated';
  readonly run: readonly string[];
};

/** Runs the listed checks of some clauses on one tree. */
export type RunChecks = (input: DecideInput) => Promise<readonly CheckRun[]>;

/** A tool an agent may call. `parameters` is a JSON Schema object. */
export type Tool = {
  readonly description: string;
  readonly execute: (input: { readonly arguments: unknown }) => Promise<unknown>;
  readonly name: string;
  readonly parameters: Readonly<Record<string, unknown>>;
};

/** Why an agent job produced no submission. */
export type AgentFailure = {
  readonly kind: 'budget' | 'cancelled' | 'no_model' | 'no_submission' | 'provider' | 'replay_missing';
  readonly message: string;
};

/**
 * A decision of a keeper's `check` job that failed, with the failure, so the caller can tell a reading that was cut
 * short from an answer the keeper gave.
 */
export type FailedDecision = Decision & { readonly failure: AgentFailure };

/** Input of one agent job. */
export type AgentInput = {
  readonly conversation: string;
  readonly fork: boolean;
  readonly instructions: string;
  readonly job: string;
  readonly maxRequests?: number;
  readonly message: string;
  readonly model: string;
  readonly role: 'examiner' | 'keeper' | 'lead';
  readonly submit: Tool;
  readonly tools: readonly Tool[];
};

/** Token usage accumulated across all model requests of one agent job. */
export type AgentUsage = {
  readonly cacheReadTokens: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
};

/** The outcome of one agent job. `submitted` holds the validated arguments of the submit tool. */
export type AgentOutcome =
  | { readonly costUsd: number; readonly failed: AgentFailure; readonly turns?: number; readonly usage?: AgentUsage }
  | { readonly costUsd: number; readonly submitted: unknown; readonly turns: number; readonly usage?: AgentUsage };

/** Runs one agent job to its submission. The only call that reaches a model. */
export type RunAgent = (input: AgentInput) => Promise<AgentOutcome>;

/** A keeper's answer to a question. */
export type Answer = {
  readonly clauses: readonly string[];
  readonly evidence: readonly { readonly line: number; readonly path: string; readonly text: string }[];
  readonly suggestion?: string;
  readonly text: string;
  readonly verdict?: 'depends' | 'no' | 'yes';
};

/** A check a keeper wrote for one clause. `files` are paths under `assets/` that the check needs. */
export type ProposedCheck = { readonly clause: string; readonly files: readonly string[]; readonly run: readonly string[] };

/**
 * What the gate tells a keeper about a check or a reading that failed a case: the case's name and kind and the
 * answers given, never the case's edits, its expected state or its `why`. `why` says why a listed check failed on the
 * code as it is, which a scan repairs (the tail of its output for an error, or the keeper's own sentence for a check at
 * fault). On an exam case it carries only a blind-preserving sanitized error class when a check errors, never raw
 * output or case details.
 */
export type GateFeedback = {
  readonly case: string;
  readonly clause: string;
  readonly got: readonly State[];
  readonly kind: Case['kind'];
  readonly why?: string;
};

/** What a keeper updated when the code or a clause changed. */
export type Maintenance = {
  readonly checks: readonly ProposedCheck[];
  readonly governs?: readonly string[];
  readonly notes: boolean;
};

/** The keeper of one contract. */
export type Keeper = {
  readonly answer: (input: { readonly from: 'agent' | 'keeper' | 'lead' | 'person'; readonly question: string }) => Promise<Answer | AgentFailure>;
  readonly check: (input: {
    readonly clauses: readonly string[];
    // ast-grep-ignore: absent-literal-types-typescript -- A check with no diff to read gets null, as the `check` payload's `base` does.
    readonly diff: string | null;
    readonly failures: readonly CheckRun[];
    readonly tree: Tree;
  }) => Promise<readonly (Decision | FailedDecision)[]>;
  // ast-grep-ignore: absent-literal-types-typescript, function-verbs-typescript -- Each method is named for the keeper job it runs, and a missing diff is null as on the wire.
  readonly maintain: (input: { readonly diff: string | null; readonly reason: 'clause_changed' | 'code_moved' }) => Promise<Maintenance | AgentFailure>;
  // ast-grep-ignore: function-verbs-typescript -- Each method is named for the keeper job it runs.
  readonly sharpen: (input: {
    readonly clauses: readonly string[];
    readonly feedback: readonly GateFeedback[];
  }) => Promise<AgentFailure | readonly ProposedCheck[]>;
};
