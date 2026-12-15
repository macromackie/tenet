import { Context, type Effect } from "effect";
import { parseTopology as parseTables } from "./topology.ts";
import { topologyScope } from "./scope.ts";
import type { ContractsError } from "./errors.ts";
import type { Tool, Policy } from "./policy.ts";
import type { Argv } from "./validate.ts";
import type { Obligation } from "./obligation.ts";
import type * as K from "../kernel/index.ts";
import type * as S from "../snapshot/index.ts";
import type { Graph, GraphError, Span } from "../graph/index.ts";

export { GraphIssue, GraphWarning, diagnostic } from "../graph/index.ts";
export type MeasurementView = Pick<View, "snapshot" | "runtime" | "graph">;

export type View = {
  root?: string;
  snapshot: S.Snapshot;
  graph: Graph;
  runtime: K.QueryRuntime;
  policy: Policy;
};

export type Project = {
  readonly root: string;
  readonly seed?: MeasurementView | null;
  readonly baseSha?: string | null;
  readonly comparison?: "head-only" | "base";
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
  workspace?: boolean;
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
export {
  Config,
  PackId,
  parseConfig,
  RoleOverrides,
  explicitRoles,
  inspectConfig,
  ConfigInspection,
} from "./config.ts";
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
export { topologyRoot } from "./topology.ts";
export const parseTopology: typeof parseTables = (contracts, packages) =>
  parseTables(contracts.map(topologyScope), packages);
export {
  Migration,
  migrationSummary,
  inspectLegacy,
  type LegacyInventory,
  type LegacyContract,
} from "./legacy.ts";
export { compileScope, governed, Governs } from "./scope.ts";
export { findStaleScopes, type StaleScope, ScopeHealth, scopeHealth } from "./stale.ts";
export { Projection } from "./projection.ts";
export { ClauseFilter } from "./selection.ts";
export { Binding, Cell, Mode, Obligation, Scope, Side, comparisonSide } from "./obligation.ts";
export { discover } from "./discover.ts";
export {
  Decision,
  DecisionRecord,
  CeilingRatchet,
  CeilingRule,
  parseDecisionDocument,
  parseDecisions,
  decisionDisposition,
  roleAuthority,
} from "./decisions.ts";
export { parseContract } from "./markdown.ts";
export { openProject, openPreview } from "./project.ts";
export { placement } from "./placement.ts";
export { CeilingEvidence, RatchetContext, calculateRatchet } from "./ratchet.ts";
export { AdoptionPreview, adoptionPreview } from "./adoption.ts";
export { LanguageCoverage, languageCoverage } from "./languages.ts";
export { Health, health } from "./health.ts";
export { preparePlan } from "./plan.ts";
export { inventoryKey, inventoryVersion } from "./key.ts";
export { Inventory, compile } from "./inventory.ts";
export { executionTargets, compilerProjection, compilerFiles } from "./targets.ts";
export { examplePrerequisites } from "./subjects.ts";
export { evaluateExampleShape } from "./examples.ts";
export { ReshapeAction, reshapeClause, reshapePolicy, nominationScopes } from "./reshape.ts";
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
export { inventory } from "../snapshot/index.ts";
