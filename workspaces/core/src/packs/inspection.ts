import { Effect } from "effect";
import { PackReadError, type ReadError } from "./errors.ts";
import type { Entry, Snapshot } from "../snapshot/index.ts";
import type * as C from "../contracts/index.ts";
import type { Resolution, Span } from "../graph/index.ts";

export const source = /\.(?:[cm]?[jt]s|[jt]sx|py|rs)$/u;
export const unsafe = /(?:^|\/)unsafe_?\//u;

export function under(root: string, path: string) {
  return root === "." || root === "" ? path : root + "/" + path;
}

export const contents = Effect.fnUntraced(function* (snapshot: Snapshot, entry: Entry | null) {
  if (!entry) return null;
  if (entry.mode === "symlink")
    return yield* new PackReadError({ message: "Expected a regular file" });
  const bytes = yield* snapshot.bytes(entry.hash);
  return yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: (cause) => new PackReadError({ message: "Invalid UTF-8", cause }),
  });
});

export type Check = (check: Inspection) => Effect.Effect<void, ReadError>;

export type Analysis = C.Analysis & Pick<C.Inventory, "policyChanges"> & { basePolicy?: C.Policy };

export class Inspection {
  readonly failures: C.Defect[] = [];
  readonly gaps = new Set<string>();
  readonly support: Record<string, C.Observation["support"]> = {};

  constructor(
    readonly ctx: Analysis,
    readonly item: C.Obligation,
    readonly rule: C.Rule,
  ) {}

  get path() {
    return this.item.target;
  }

  declared(path: string) {
    return this.ctx.policy.config?.hazard.some((h) => h.path === path) ?? false;
  }

  text(path: string) {
    const { read, snapshot } = this.ctx;
    return read.get(snapshot.file, path).pipe(
      Effect.flatMap((entry) =>
        contents(snapshot, entry).pipe(
          Effect.catch((error) => {
            this.gaps.add(path + ": " + error.message);
            return Effect.succeed(null);
          }),
        ),
      ),
    );
  }

  resolved<T>({ value, gaps }: Resolution<T>) {
    for (const gap of gaps) this.gaps.add(gap);
    return value;
  }

  fail(at: string | Span, observed: string, consequence: string, anchor = observed) {
    const span = typeof at === "string" ? { path: at, line: 1, column: 1 } : at;
    this.failures.push({
      path: span.path,
      line: span.line,
      column: span.column,
      anchor,
      code: this.rule.clause,
      severity: "error",
      message: observed,
      observed,
      expected: this.rule.text,
      consequence,
      guidance: this.rule.text,
    });
  }

  result(): C.Observation {
    return {
      id: this.item.id,
      support: { subject: this.item.subject, ...this.support },
      failures: this.failures,
      gap: [...this.gaps].join("\n") || null,
    };
  }
}
