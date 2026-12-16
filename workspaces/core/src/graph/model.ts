import { Schema, type Effect } from "effect";
import { Digest } from "../snapshot/index.ts";
import type { TypeScriptFacts } from "./typescript-facts.ts";
import * as D from "./decode.ts";
import type { GraphError } from "./errors.ts";
export const Boundary = Schema.Struct({
  roots: Schema.Array(D.Path),
  imports: Schema.Array(D.Path),
  callers: Schema.Array(D.Path),
  implementations: Schema.Array(D.Path),
  candidates: Schema.Array(D.Path),
  configs: Schema.Array(D.Path),
  edges: Digest,
  symbolSets: Digest,
  widened: Schema.Literals(["none", "package", "repo"]),
});
export type Boundary = typeof Boundary.Type;
export const LocalMetrics = D.LocalMetrics;
export type LocalMetrics = typeof LocalMetrics.Type;
export const GraphIssue = D.GraphIssue;
export type GraphIssue = typeof D.GraphIssue.Type;
export const GraphWarning = D.GraphWarning;
export type GraphWarning = typeof D.GraphWarning.Type;
export const RoleAssignment = D.RoleAssignment;
export type RoleAssignment = typeof RoleAssignment.Type;
export const EdgeUsage = D.EdgeUsage;
export type EdgeUsage = typeof EdgeUsage.Type;
export const PackageKey = D.PackageKey;
export type PackageKey = typeof PackageKey.Type;

export const FileFacts = D.FileFacts;
export type FileFacts = typeof FileFacts.Type;
export type Language = FileFacts["language"];
export const FileOperations = D.FileOperations;
export type FileOperations = typeof FileOperations.Type;
export const OperationRef = D.OperationRef;
export type OperationRef = typeof OperationRef.Type;
export const ExportOrigin = D.ExportOrigin;
export type ExportOrigin = typeof ExportOrigin.Type;
export const Span = D.Span;
export type Span = typeof Span.Type;
export const SymbolRef = D.SymbolRef;
export type SymbolRef = typeof SymbolRef.Type;
export const ImportEdge = D.ImportEdge;
export type ImportEdge = typeof ImportEdge.Type;
export const PackageNode = D.PackageNode;
export type PackageNode = typeof PackageNode.Type;

/** A nonempty gap list means the value supplies only partial evidence. */
export type Resolution<T> = {
  readonly value: T;
  readonly gaps: readonly string[];
  readonly issues: readonly GraphIssue[];
  readonly warnings: readonly GraphWarning[];
};
export type Lookup<T> = (input: string) => Effect.Effect<Resolution<T>, GraphError>;
/** File queries take snapshot paths. Package and component roots accept ".". */
export type Graph = {
  lifecycle: Lookup<readonly import("./lifecycle.ts").OperationProfile[]>;
  cohesion: Lookup<readonly import("./cohesion.ts").CapabilityCluster[]>;
  testFacts: Lookup<readonly import("./test-facts.ts").TestFact[]>;
  automationFacts: Lookup<import("./automation-facts.ts").AutomationFacts | null>;
  closure: (
    roots: readonly string[],
    mode?: "impact" | "evidence",
  ) => Effect.Effect<Resolution<Boundary>, GraphError>;
  source: Lookup<string | null>;
  metrics: Lookup<LocalMetrics | null>;
  role: Lookup<RoleAssignment>;
  /** Resolved import targets, declarations and their combined coverage. */
  linked: Lookup<FileFacts | null>;
  /** Local declarations and import sites. Read imports or linked for resolved edges. */
  facts: Lookup<FileFacts | null>;
  typescriptFacts: Lookup<TypeScriptFacts | null>;
  operations: Lookup<FileOperations | null>;
  owner: Lookup<PackageNode | null>;
  packages: Lookup<readonly PackageNode[]>;
  imports: Lookup<readonly ImportEdge[]>;
  reverse: Lookup<readonly string[]>;
  /** References and implementations take a SymbolRef.id, including its path. */
  references: Lookup<readonly Span[]>;
  implementations: Lookup<readonly SymbolRef[]>;
  search: Lookup<readonly Span[]>;
  components: Lookup<readonly (readonly string[])[]>;
  orderedComponents: Lookup<readonly (readonly string[])[]>;
  runtimeComponents: Lookup<readonly (readonly string[])[]>;
};
