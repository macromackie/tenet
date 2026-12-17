import { fingerprint } from "../snapshot/index.ts";
import type { GraphIssue, Span } from "./model.ts";

export function issue(
  { path, line, column }: Span,
  kind: GraphIssue["kind"],
  detail: string,
  provenance: Pick<GraphIssue, "origin" | "input" | "macro"> = {},
): GraphIssue {
  const id = fingerprint([
    kind,
    path,
    line,
    column,
    detail,
    ...(provenance.macro ? [provenance.macro] : []),
  ]);
  return { id, kind, path, line, column, detail, ...provenance };
}

export function diagnostic(item: GraphIssue) {
  if (item.detail.startsWith("Global script scope in ")) return item.detail;
  return item.path + ":" + item.line + ":" + item.column + " " + item.detail;
}

export function parseIssues(path: string, gaps: readonly string[]) {
  return gaps.map((gap) => {
    const match = /^:(\d+):(\d+) (.*)$/su.exec(gap.slice(path.length));
    const at = { path, line: Number(match?.[1] ?? 1), column: Number(match?.[2] ?? 1) };
    return issue(at, "parse", match?.[3] ?? gap);
  });
}

export function grouped(issues: readonly GraphIssue[]) {
  const unique = [...new Map(issues.map((item) => [item.id, item])).values()];
  if (!unique.length) return { gaps: [] };
  return { gaps: unique.map(diagnostic), issues: unique };
}
