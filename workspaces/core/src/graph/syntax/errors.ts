import { Data } from "effect";
import { type SnapshotError, fingerprint } from "../../snapshot/index.ts";
import type { GraphIssue, Span } from "./file-schema.ts";

type Failure = { readonly message: string; readonly cause?: unknown };

export class GraphDecodeError extends Data.TaggedError("GraphDecodeError")<Failure> {}
export class GraphParseError extends Data.TaggedError("GraphParseError")<Failure> {}
class GraphSnapshotError extends Data.TaggedError("GraphSnapshotError")<Failure> {}
export class GraphInvalidError extends Data.TaggedError("GraphInvalidError")<Failure> {}

export type GraphError =
  | GraphDecodeError
  | GraphParseError
  | GraphSnapshotError
  | GraphInvalidError;
export type ReadError = GraphError | SnapshotError;

export function graphError(cause: ReadError): GraphError {
  if (
    cause instanceof GraphDecodeError ||
    cause instanceof GraphParseError ||
    cause instanceof GraphSnapshotError ||
    cause instanceof GraphInvalidError
  )
    return cause;
  return new GraphSnapshotError({ message: cause.message, cause });
}

export function issue({
  at,
  kind,
  detail,
  provenance = {},
}: {
  at: Span;
  kind: GraphIssue["kind"];
  detail: string;
  provenance?: Pick<GraphIssue, "origin" | "input" | "macro">;
}): GraphIssue {
  const { path, line, column } = at;
  if (
    kind === "resolution" &&
    "kind" in at &&
    at.kind === "dynamic" &&
    "specifier" in at &&
    typeof at.specifier === "string" &&
    /\/(?:dist|build|out)\//u.test(at.specifier)
  )
    detail =
      "Dynamic import target " +
      at.specifier +
      " is unavailable. Capture the build output to verify its effects.";
  const macro = provenance.macro ? [provenance.macro] : [];
  const id = fingerprint([kind, path, line, column, detail, ...macro]);
  return { id, kind, path, line, column, detail, ...provenance };
}

export function diagnostic(item: GraphIssue) {
  if (item.detail.startsWith("Global script scope in ")) return item.detail;
  return item.path + ":" + item.line + ":" + item.column + " " + item.detail;
}

export function parseIssues({ path, gaps }: { path: string; gaps: readonly string[] }) {
  return gaps.map((gap) => {
    const match = /^:(\d+):(\d+) (.*)$/su.exec(gap.slice(path.length));
    const at = { path, line: Number(match?.[1] ?? 1), column: Number(match?.[2] ?? 1) };
    return issue({ at, kind: "parse", detail: match?.[3] ?? gap });
  });
}

export function grouped(issues: readonly GraphIssue[]) {
  const unique = [...new Map(issues.map((item) => [item.id, item])).values()];
  if (!unique.length) return { gaps: [] };
  return { gaps: unique.map(diagnostic), issues: unique };
}
