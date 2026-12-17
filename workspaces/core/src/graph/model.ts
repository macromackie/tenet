import { Schema, type Effect } from "effect";
import { Digest } from "../snapshot/index.ts";
import type { TypeScriptFacts } from "./typescript-schema.ts";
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
export type LocalMetrics = typeof D.LocalMetrics.Type;
export const GraphIssue = D.GraphIssue;
export type GraphIssue = typeof D.GraphIssue.Type;
export const GraphWarning = D.GraphWarning;
export type GraphWarning = typeof D.GraphWarning.Type;
export type RoleAssignment = typeof D.RoleAssignment.Type;
export type EdgeUsage = typeof D.EdgeUsage.Type;
export type PackageKey = typeof D.PackageKey.Type;

export type FileFacts = typeof D.FileFacts.Type;
export type Language = FileFacts["language"];
export type FileOperations = typeof D.FileOperations.Type;
export type OperationRef = typeof D.OperationRef.Type;
export type ExportOrigin = typeof D.ExportOrigin.Type;
export type Span = typeof D.Span.Type;
export type SymbolRef = typeof D.SymbolRef.Type;
export type ImportEdge = typeof D.ImportEdge.Type;
export type PackageNode = typeof D.PackageNode.Type;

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
  deferred: ReturnType<typeof import("./deferred-query.ts").deferredQuery>;
  primitiveOperations: Lookup<FileOperations | null>;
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
