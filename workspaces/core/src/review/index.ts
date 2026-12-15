import type { Effect } from "effect";
import type { ReviewLimits } from "./budget.ts";
import type { Tier } from "./protocol.ts";
import type { ReviewError } from "./errors.ts";
import type {
  Api,
  ModelThinkingLevel,
  SimpleStreamOptions,
  StreamFunction,
} from "@earendil-works/pi-ai";
import type { ModelRef } from "@earendil-works/pi-durable";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";

export type StreamFn = StreamFunction<Api, SimpleStreamOptions>;
export type ModelChoice = { model: ModelRef; thinkingLevel: ModelThinkingLevel };
export type ReviewOptions = {
  coordinator: ModelChoice;
  tiers: Readonly<Record<Tier, ModelChoice>>;
  limits: ReviewLimits;
  classify: boolean;
};
export type AdvisoryHint = {
  readonly kind: "recurring_violation" | "resolution_gap" | "timing";
  readonly clause: string;
  readonly paths: readonly string[];
  readonly occurrences: number;
  readonly note: string;
};
export type AskJob = {
  readonly context: E.ResolvedAskContext;
  readonly question: string | null;
  readonly sessionCopyDir: string | null;
  readonly options?: ReviewOptions;
};
export type AskResult = {
  readonly report: E.AskReport | null;
  readonly text: string;
  readonly usedModel: boolean;
  readonly costUsd: number;
};
export type ReviewJob = {
  readonly playbook?: readonly AdvisoryHint[];
  project: C.Project;
  inventory: C.Inventory;
  emit: (event: E.Progress) => Effect.Effect<void, ReviewError>;
  run?: string;
  sessionDir?: string;
  options?: ReviewOptions;
  mechanical?: (
    ids: readonly C.Obligation["id"][],
  ) => Effect.Effect<readonly E.ObligationAssessment[], ReviewError>;
};
export type ReviewResult = {
  inventory?: C.Inventory;
  results: readonly E.ObligationAssessment[];
  end: E.End;
  error: string | null;
  costUsd: number;
};
export { execute, selectSemantic } from "./execute.ts";
export { ask } from "./ask.ts";
export {
  type ReviewError,
  ReviewBudgetError,
  ReviewSessionError,
  ReviewCitationError,
  ReviewModelError,
  ReviewToolError,
  ReviewInvalidError,
} from "./errors.ts";
export { type ReviewProvider, ReviewProviderService, reviewProviderLayer } from "./provider.ts";
