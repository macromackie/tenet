import type { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import type { Limits } from "../sandbox/index.ts";
import type { NativeExecution } from "./summary.ts";

export { NativeExecution } from "./summary.ts";

export type Job = {
  project: C.Project;
  inventory: C.Inventory;
  analyzers: C.Analyzers<Error>;
  limits: Limits;
  concurrency?: number;
  emit: (event: E.Progress & Partial<NativeExecution>) => Effect.Effect<void>;
  onAssessment?: (
    assessment: E.ObligationAssessment,
    native?: NativeExecution,
  ) => Effect.Effect<void>;
};

export type Execution = {
  native: readonly NativeExecution[];
  results: readonly E.ObligationAssessment[];
  end: "finished";
  error: null;
};

export { MechanicalCheckError, MechanicalInvalidError, type MechanicalError } from "./errors.ts";
export { SandboxLive, ToolIssue, validateManifest } from "../sandbox/index.ts";
export { execute } from "./execute.ts";
