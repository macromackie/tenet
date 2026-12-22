import { Schema, type Effect } from "effect";
import type { GraphError } from "../syntax/errors.ts";
import {
  type LocalMetrics,
  GraphIssue,
  GraphWarning,
  type RoleAssignment,
  type FileFacts,
  type ImportEdge,
  type PackageNode,
} from "../syntax/file-schema.ts";

/** A nonempty gap list means the value supplies only partial evidence. */
export type Resolution<T> = {
  readonly value: T;
  readonly gaps: readonly string[];
  readonly issues: readonly GraphIssue[];
  readonly warnings: readonly GraphWarning[];
};
export type Lookup<T> = (input: string) => Effect.Effect<Resolution<T>, GraphError>;

export type FileQueries = {
  source: Lookup<string | null>;
  residentText: (path: string) => string | undefined;
  sizeFacts: Lookup<Pick<LocalMetrics, "lines" | "symbols"> | null>;
  metrics: Lookup<LocalMetrics | null>;
  role: Lookup<RoleAssignment>;
  /** Resolved import targets, declarations and their combined coverage. */
  linked: Lookup<FileFacts | null>;
  /** Local declarations and import sites. Read imports or linked for resolved edges. */
  facts: Lookup<FileFacts | null>;
  owner: Lookup<PackageNode | null>;
  packages: Lookup<readonly PackageNode[]>;
  imports: Lookup<readonly ImportEdge[]>;
  reverse: Lookup<readonly string[]>;
};

export type QuerySummary = <A, E>(
  name: string,
  key: string,
  schema: Schema.Codec<A>,
  compute: Effect.Effect<A, E>,
) => Effect.Effect<A, E>;

export type LinkedQuery<T> = T & { readonly analysis?: QuerySummary | undefined };

export function resolutionSchema<T>(output: Schema.Codec<T>) {
  return Schema.Struct({
    value: output,
    issues: Schema.Array(GraphIssue),
    gaps: Schema.Array(Schema.String),
    warnings: Schema.Array(GraphWarning),
  });
}
