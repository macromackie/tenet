import { Context, type Effect } from "effect";
import type { ContractsError } from "./errors.ts";
import type { Tool, Policy } from "./policy.ts";
import type { Argv } from "./validate.ts";
import type { Obligation } from "./obligation.ts";
import type * as K from "../kernel/index.ts";
import type * as S from "../snapshot/index.ts";
import type { Graph, GraphError, Span } from "../graph/index.ts";

export type View = {
  snapshot: S.Snapshot;
  graph: Graph;
  runtime: K.QueryRuntime;
  policy: Policy;
};

export type Project = {
  readonly root: string;
  base: View;
  head: View;
  changes: readonly S.Change[];
  close(): Effect.Effect<void>;
};

export type Open = {
  /** Preview the working tree as both revisions, without loading committed policy. */
  headOnly?: boolean;
  /** Migration previews can inventory legacy documents separately from effective policy. */
  allowLegacy?: boolean;
  root: string;
  base: string | null;
  overlay: S.SnapshotOverlay;
  cache: K.PersistenceAdapter | null;
};

export type Analysis = {
  read: K.Reader;
  snapshot: S.Snapshot;
  graph: Graph;
  policy: Policy;
};

export type Defect = Span & {
  anchor: string;
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  observed: string;
  expected: string;
  consequence: string;
  guidance: string;
};

export type Observation = {
  id: K.Digest;
  support: K.Json;
  failures: readonly Defect[];
  gap: string | null;
};

export type Invocation = {
  argv: Argv;
  cwd: string;
  files: readonly string[];
};

export type Output = {
  code: number;
  stdout: string;
  stderr: string;
};

export interface Analyzers<E = ContractsError | K.KernelError | GraphError | S.SnapshotError> {
  inspect(ctx: Analysis, o: Obligation): Effect.Effect<Observation, E>;
  plan(ctx: Analysis, o: Obligation): Effect.Effect<Invocation, E>;
  decode(
    tool: Tool,
    out: Output,
    items: readonly Obligation[],
  ): Effect.Effect<readonly Observation[], E>;
}

export class ContractsService extends Context.Service<ContractsService, Project>()(
  "tenet/contracts/Project",
) {}

export {
  type ContractsError,
  ContractConfigError,
  ContractParseError,
  ContractValidationError,
  ContractProjectionError,
  ContractDecisionError,
  ContractSnapshotError,
  ContractGraphError,
} from "./errors.ts";
export { Argv } from "./validate.ts";
export { Config, PackId, parseConfig } from "./config.ts";
export {
  Hazard,
  HazardRule,
  primitiveRules,
  SUPPORTED_HAZARD_OPERATION_RULES,
  isHazardRuleMechanicallySupported,
} from "./hazards.ts";
export { Frontmatter, ExampleSpec } from "./frontmatter.ts";
export {
  Clause,
  Contract,
  Tool,
  Rule,
  Standard,
  Policy,
  Topology,
  TopologyNode,
} from "./policy.ts";
export { parseTopology, topologyRoot } from "./topology.ts";
export { inspectLegacy, type LegacyInventory, type LegacyContract } from "./legacy.ts";
export { findStaleScopes, type StaleScope } from "./stale.ts";
export { Projection } from "./projection.ts";
export { Binding, Cell, Mode, Obligation, Scope } from "./obligation.ts";
export { discover } from "./discover.ts";
export { Decision, DecisionRecord, parseDecisions, decisionDisposition } from "./decisions.ts";
export { parseContract } from "./markdown.ts";
export { openProject, openPreview } from "./project.ts";
export { placement } from "./placement.ts";
export { Inventory, compile } from "./inventory.ts";
export { executionTargets } from "./targets.ts";
export { examplePrerequisites } from "./subjects.ts";
export { evaluateExampleShape } from "./examples.ts";
export { ReshapeAction, reshapeClause, reshapePolicy } from "./reshape.ts";
export {
  Authority,
  authorityPlan,
  type AuthorityPlan,
  PolicyChange,
  AUTHORITY_ESCALATION_REASON,
  authorityEscalationReason,
  needsSemanticWordingEscalation,
} from "./authority.ts";
export { effectiveRequirement, type Comparison } from "./changes.ts";
