import { Effect, Option, Schema } from "effect";
import { rustCode } from "./rust-declarations.ts";
import { pythonCode } from "./python-expressions.ts";
import { parseSync } from "oxc-parser";
import { DerivedSummaryStore, fingerprint, type Digest } from "../snapshot/index.ts";
import { freeze, grammar, parserOptions, summaries } from "./summaries.ts";
import { GraphParseError, GraphInvalidError, graphError, type ReadError } from "./errors.ts";
import type { Language, Resolution, Lookup } from "./model.ts";
import { GraphIssue, GraphWarning, Path, Text, SymbolId } from "./decode.ts";

export { extractorVersion } from "./summaries.ts";
export type Syntax = { text: string; lexical: string; parsed: ReturnType<typeof parseSync> | null };
export type ParseCache = {
  readonly size: number;
  readonly summaries?: ReturnType<typeof summaries>;
  readonly parse: (
    path: string,
    hash: Digest,
    language: Language,
    text: string,
  ) => Effect.Effect<Syntax, GraphParseError>;
};

function createCache(entries: Map<string, Syntax>): ParseCache {
  let units = 0;
  function retain(key: string, syntax: Syntax) {
    entries.set(key, syntax);
    units += syntax.text.length;
    while (entries.size > 32 || units > 2 ** 21) {
      const oldest = entries.entries().next();
      if (oldest.done) break;
      units -= oldest.value[1].text.length;
      entries.delete(oldest.value[0]);
    }
    return syntax;
  }
  return {
    get size() {
      return entries.size;
    },
    parse: Effect.fnUntraced(function* (path, hash, language, text) {
      const { inputs, suffix } = grammar(path, language);
      const key = fingerprint([...inputs, hash]);
      const hit = entries.get(key);
      if (hit) {
        entries.delete(key);
        entries.set(key, hit);
        return hit;
      }
      return yield* Effect.try({
        try: () => {
          let lexical = text;
          if (language === "python") lexical = pythonCode(text);
          if (language === "rust") lexical = rustCode(text);
          const parsed =
            language === "typescript" ? parseSync("file" + suffix, text, parserOptions) : null;
          return retain(key, { text, lexical, parsed });
        },
        catch: (cause) => new GraphParseError({ message: path, cause }),
      }).pipe(Effect.withSpan("tenet.graph.parse"));
    }),
  };
}

export const makeParseCache = Effect.fn("tenet.graph.makeParseCache")(function* ({
  fresh = false,
}: { fresh?: boolean } = {}) {
  const entries = yield* Effect.acquireRelease(
    Effect.sync(() => new Map<string, Syntax>()),
    (map) => Effect.sync(() => map.clear()),
  );
  const cache = createCache(entries);
  if (fresh) return cache;
  const store = yield* Effect.serviceOption(DerivedSummaryStore);
  if (Option.isSome(store)) Object.assign(cache, { summaries: summaries(store.value) });
  return cache;
});

export function memo<A, E>(load: (key: string) => Effect.Effect<A, E>) {
  const entries = new Map<string, Effect.Effect<A, E>>();
  return Effect.fnUntraced(function* (key: string) {
    const known = entries.get(key);
    if (known) return yield* known;
    const value = yield* Effect.cached(
      load(key).pipe(
        Effect.onError(() =>
          Effect.sync(() => {
            entries.delete(key);
          }),
        ),
      ),
    );
    const shared = entries.getOrInsert(key, value);
    return yield* shared;
  });
}

type PartialResult<T> = Pick<Resolution<T>, "value" | "gaps"> & Partial<Resolution<T>>;
const root = Schema.Union([Path, Schema.Literal(".")]);
function input(name: string) {
  if (name === "search") return Text;
  if (name === "references" || name === "implementations") return SymbolId;
  if (
    [
      "packages",
      "owner",
      "rustModules",
      "rolePatterns",
      "cohesion",
      "adjacency",
      "components",
      "orderedComponents",
      "runtimeComponents",
    ].includes(name)
  )
    return root;
  return Path;
}

export type QuerySummary = <A, E>(
  name: string,
  key: string,
  schema: Schema.Codec<A>,
  compute: Effect.Effect<A, E>,
) => Effect.Effect<A, E>;

export type LinkedQuery<T> = T & { readonly analysis?: QuerySummary | undefined };

export function lookup<T>(
  name: string,
  output: Schema.Codec<T>,
  evaluate: (key: string) => Effect.fn.Return<PartialResult<T>, ReadError>,
  summary?: QuerySummary,
): Lookup<T> {
  const decode = Schema.decodeUnknownEffect(input(name));
  const calculate = Effect.fnUntraced(evaluate);
  const resolution =
    summary &&
    Schema.Struct({
      value: output,
      issues: Schema.Array(GraphIssue),
      gaps: Schema.Array(Schema.String),
      warnings: Schema.Array(GraphWarning),
    });
  const compute = Effect.fnUntraced(function* (key: string) {
    const {
      value,
      issues = [],
      gaps,
      warnings = [],
    } = yield* calculate(key).pipe(Effect.mapError(graphError));
    if (!Schema.is(output)(value))
      return yield* new GraphInvalidError({ message: "Invalid " + name + " result for " + key });
    const result = { value, issues, gaps, warnings };
    freeze(result);
    return result;
  });
  return memo(
    Effect.fn("tenet.graph." + name)(function* (key: string) {
      yield* decode(key).pipe(
        Effect.mapError(
          (cause) => new GraphInvalidError({ message: "Invalid " + name + " argument", cause }),
        ),
      );
      const result = compute(key);
      if (summary && resolution) return yield* summary(name, key, resolution, result);
      return yield* result;
    }),
  );
}
