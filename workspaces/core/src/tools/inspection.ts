import { Path, fingerprint, type Digest } from "../snapshot/index.ts";
import type { Diagnostic, ComputationDisposition } from "./receipt.ts";
import { Effect, Schema } from "effect";
import { ToolReadError, type ReadError } from "./errors.ts";
import type { Change, Entry, Snapshot } from "../snapshot/index.ts";
import type * as C from "../contracts/index.ts";
import { diagnostic, type GraphIssue, type Resolution, type Span } from "../graph/index.ts";

export const source = /\.(?:[cm]?[jt]s|[jt]sx|py|rs)$/u;
export const unsafe = /(?:^|\/)unsafe_?\//u;

export function under(root: string, path: string) {
  return root === "." || root === "" ? path : root + "/" + path;
}

const decoded = new WeakMap<Snapshot, Map<Digest, string>>();

export const contents = Effect.fnUntraced(function* (snapshot: Snapshot, entry: Entry | null) {
  if (!entry) return null;
  if (entry.mode === "symlink")
    return yield* new ToolReadError({ message: "Expected a regular file" });
  const cache = decoded.getOrInsertComputed(snapshot, (): Map<Digest, string> => new Map());
  const known = cache.get(entry.hash);
  if (known !== undefined) return known;
  const bytes = yield* snapshot.bytes(entry.hash);
  const text = yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: (cause) => new ToolReadError({ message: "Invalid UTF-8", cause }),
  });
  cache.set(entry.hash, text);
  return text;
});

export type Check = (check: Inspection) => Effect.Effect<void, ReadError>;
type Pair = {
  base: C.View;
  members: readonly C.Subject[];
  changes: readonly Change[];
};
export type RegressionCheck = {
  inspect: Check;
  paired?: (head: Inspection, prior: Pair) => Effect.Effect<void, ReadError>;
};

export type Builtin = RegressionCheck & {
  mode?: "authority" | "ceiling";
  example?: boolean;
  local?: boolean;
};
export type Rules = Record<string, [C.Rule["domain"], string, Check | Builtin | "semantic"]>;

class CoverageGaps extends Set<string> {
  missing = false;

  override add(reason: string) {
    this.missing = true;
    return super.add(reason);
  }

  limitation(reason: string) {
    super.add(reason);
  }
}

export class Inspection {
  size?: number;
  readonly identities = new Map<Diagnostic, readonly string[]>();
  readonly failures: Diagnostic[] = [];
  readonly gaps = new CoverageGaps();
  private invalid = false;
  limitation(reason: string) {
    this.gaps.limitation(reason);
  }
  reject(reason: string) {
    this.invalid = true;
    this.gaps.add(reason);
  }
  disposition(): ComputationDisposition {
    if (this.invalid) return "invalid";
    if (!this.gaps.size) return "complete";
    if (this.gaps.missing) return "missing-prerequisite";
    return "deterministic-limitation";
  }
  readonly macroSites = new Map<string, Digest>();
  private readonly issues = new Map<string, GraphIssue>();
  constructor(
    readonly ctx: C.View,
    readonly item: C.Subject,
    readonly rule: C.Rule,
    readonly changes: readonly C.PolicyChange[],
  ) {
    if (item.gap) this.gaps.add(item.gap);
  }

  get path() {
    return this.item.target;
  }

  declared(path: string) {
    return this.ctx.policy.config?.hazard.some((h) => h.path === path) ?? false;
  }

  text(path: string) {
    const { snapshot } = this.ctx;
    return contents(snapshot, snapshot.file(path)).pipe(
      Effect.catch((error) => {
        this.reject(path + ": " + error.message);
        return Effect.succeed(null);
      }),
    );
  }
  issue(item: GraphIssue, frozen = false) {
    if (this.issues.has(item.id)) return;
    this.issues.set(item.id, item);
    if (item.macro) this.macroSites.set(diagnostic(item), siteId(this.ctx, item, item.macro));
    if (frozen && item.kind === "dynamic_import") this.limitation(diagnostic(item));
    else this.gaps.add(diagnostic(item));
  }

  resolved<T>({ value, gaps, issues }: Resolution<T>, frozen = false) {
    if (
      value &&
      this.rule.clause === "universal@1#file-ceiling" &&
      issues.every((i) => i.kind === "parse")
    )
      return value;
    for (const issue of issues) this.issue(issue, frozen);
    const staticResult = frozen && staticCoverage(value, issues);
    for (const gap of gaps) {
      if (staticResult) this.limitation(gap);
      else this.gaps.add(gap);
    }
    return value;
  }

  fail(
    at: string | Span,
    observed: string,
    consequence: string,
    anchor: string | { id: string; keys: readonly string[] } = observed,
    guidance = this.rule.text,
  ) {
    const ratchet = this.item.ratchet?.evidence;
    const expected = ratchet
      ? "Keep this subject at or below its adopted " + ratchet.allowed + "-line limit."
      : this.rule.text;
    const span = typeof at === "string" ? { path: at, line: 1, column: 1 } : at;
    const { path, line, column } = span;
    const location = Schema.is(Path)(path)
      ? { path, line, column, endLine: line, endColumn: column }
      : null;
    const failure = {
      location,
      subject: this.item.id,
      anchor: typeof anchor === "string" ? anchor : anchor.id,
      code: this.rule.clause,
      observed,
      expected,
      consequence,
      guidance: ratchet ? expected : guidance,
    };
    this.failures.push(failure);
    if (typeof anchor !== "string") this.identities.set(failure, anchor.keys);
  }

  result() {
    return {
      id: this.item.id,
      diagnostics: this.failures,
      gaps: [...this.gaps],
      disposition: this.disposition(),
    };
  }
}

export function staticCoverage(value: unknown, issues: readonly GraphIssue[]) {
  return value !== null && issues.every((i) => i.kind === "dynamic_import");
}

function siteId(view: C.View, issue: GraphIssue, macro: NonNullable<GraphIssue["macro"]>) {
  return fingerprint([
    view.snapshot.id,
    issue.path,
    macro.start,
    macro.end,
    macro.path,
    issue.kind,
  ]);
}

function siteSource(gap: string, view: C.View, base: C.View | undefined, visited: Set<string>) {
  const match = /^(Base: )?(.+\.rs):\d+:\d+ (?:Unexpanded Rust macro|Rust include!)/u.exec(gap);
  const path = match?.[2];
  if (!path) return;
  const prefix = match?.[1] ?? "";
  const ctx = prefix ? base : view;
  if (!ctx || visited.has(prefix + path) || !ctx.snapshot.file(path)) return;
  return { prefix, path, ctx };
}
// Some workspace projections carry only diagnostic strings. Recover the typed
// site from the same frozen graph before sealing the receipt.
export const identifySites = Effect.fnUntraced(function* (
  view: C.View,
  base: C.View | undefined,
  gaps: readonly string[],
  known?: readonly { reason: string; id: Digest }[],
) {
  const ids = new Map(known?.map((s) => [s.reason, s.id]));
  const visited = new Set<string>();
  for (const gap of gaps) {
    if (ids.has(gap)) continue;
    const location = siteSource(gap, view, base, visited);
    if (!location) continue;
    const { prefix, path, ctx } = location;
    visited.add(prefix + path);
    const { issues } = yield* ctx.graph.imports(path);
    for (const issue of issues)
      if (issue.macro) ids.set(prefix + diagnostic(issue), siteId(ctx, issue, issue.macro));
  }
  const sites = [];
  for (const reason of gaps) {
    const id = ids.get(reason);
    if (id) sites.push({ reason, id });
  }
  return sites;
});
