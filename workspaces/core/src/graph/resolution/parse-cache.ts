import type { ModuleFacts } from "../impact/module-summary.ts";
import { freeze, grammar, parserOptions, summaries } from "./summaries.ts";
import { Effect, Option, Schema } from "effect";
import { analyze, type RustSyntax } from "../syntax/rust-macros.ts";
import { pythonCode } from "../syntax/python-declarations.ts";
import { parseSync } from "oxc-parser";
import { DerivedSummaryStore, type Digest, type Entry } from "../../snapshot/index.ts";
import {
  GraphParseError,
  GraphInvalidError,
  graphError,
  type ReadError,
  type GraphError,
} from "../syntax/errors.ts";
import { type Language, Path, Text, SymbolId } from "../syntax/file-schema.ts";
import {
  resolutionSchema,
  type Resolution,
  type Lookup,
  type QuerySummary,
} from "./file-queries.ts";

export type ParsedSource = {
  text: string;
  lexical: string;
  rust: RustSyntax | null;
  parsed: ReturnType<typeof parseSync> | null;
};
type Models = Map<string, Effect.Effect<ModuleFacts | null, GraphError>>;
export type ParseCache = {
  readonly models: Models;
  readonly size: number;
  readonly summaries?: ReturnType<typeof summaries>;
  readonly resident: (
    path: string,
    entry: Entry,
    language: Language | null,
  ) => { syntax: ParsedSource; language: Language } | undefined;
  readonly parse: (
    path: string,
    hash: Digest,
    language: Language,
    text: string,
  ) => Effect.Effect<ParsedSource, GraphParseError>;
};

function syntaxIdentity(path: string, language: Language, hash: Digest) {
  const { inputs, suffix } = grammar(path, language);
  return { key: JSON.stringify([...inputs, hash]), suffix };
}

function parseSource(text: string, language: Language, suffix: string): ParsedSource {
  const rust = language === "rust" ? analyze(text) : null;
  const lexical = language === "python" ? pythonCode(text) : (rust?.code ?? text);
  const parsed = language === "typescript" ? parseSync("file" + suffix, text, parserOptions) : null;
  return { text, lexical, parsed, rust };
}

type Limits = { maxEntries?: number; maxUnits?: number };
function createCache(
  entries: Map<string, ParsedSource>,
  models: Models,
  { maxEntries = 2048, maxUnits = 2 ** 23 }: Limits,
): ParseCache {
  let units = 0;
  function retain(key: string, syntax: ParsedSource) {
    entries.set(key, syntax);
    units += syntax.text.length;
    while (entries.size > maxEntries || units > maxUnits) {
      const oldest = entries.entries().next();
      if (oldest.done) break;
      units -= oldest.value[1].text.length;
      entries.delete(oldest.value[0]);
    }
    return syntax;
  }
  function read(key: string) {
    const hit = entries.get(key);
    if (hit) {
      entries.delete(key);
      entries.set(key, hit);
    }
    return hit;
  }
  return {
    models,
    resident(path, entry, language) {
      if (!language || entry.mode === "symlink") return;
      const syntax = read(syntaxIdentity(path, language, entry.hash).key);
      return syntax && { syntax, language };
    },
    get size() {
      return entries.size;
    },
    parse: Effect.fnUntraced(function* (path, hash, language, text) {
      const { key, suffix } = syntaxIdentity(path, language, hash);
      const hit = read(key);
      if (hit) return hit;
      return yield* Effect.try({
        try: () => retain(key, parseSource(text, language, suffix)),
        catch: (cause) => new GraphParseError({ message: path, cause }),
      }).pipe(Effect.withSpan("tenet.graph.parse"));
    }),
  };
}

export const makeParseCache = Effect.fn("tenet.graph.makeParseCache")(function* ({
  fresh = false,
  ...limits
}: Limits & { fresh?: boolean } = {}) {
  const entries = yield* Effect.acquireRelease(
    Effect.sync(() => new Map<string, ParsedSource>()),
    (map) => Effect.sync(() => map.clear()),
  );
  const models = yield* Effect.acquireRelease(
    Effect.sync((): Models => new Map()),
    (map) => Effect.sync(() => map.clear()),
  );
  const cache = createCache(entries, models, limits);
  if (fresh) return cache;
  const store = yield* Effect.serviceOption(DerivedSummaryStore);
  if (Option.isSome(store)) Object.assign(cache, { summaries: summaries(store.value) });
  return cache;
});

export function memo<A, E>(
  load: (path: string) => Effect.Effect<A, E>,
  entries = new Map<string, Effect.Effect<A, E>>(),
  keyOf = (path: string) => path,
) {
  return Effect.fnUntraced(function* (path: string) {
    const key = keyOf(path);
    const known = entries.get(key);
    if (known) return yield* known;
    const value = yield* Effect.cached(
      load(path).pipe(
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
  if (name === "components" || name.endsWith("Components")) return root;
  if (["packages", "owner", "rolePatterns", "cohesion"].includes(name)) return root;
  return Path;
}

export function lookup<T>(
  name: string,
  output: Schema.Codec<T>,
  evaluate: (key: string) => Effect.fn.Return<PartialResult<T>, ReadError>,
  summary?: QuerySummary,
): Lookup<T> {
  const decode = Schema.decodeUnknownEffect(input(name));
  const validOutput = Schema.is(output);
  const calculate = Effect.fnUntraced(evaluate);
  const resolution = summary && resolutionSchema(output);
  const compute = Effect.fnUntraced(function* (key: string) {
    const evaluated = yield* calculate(key).pipe(Effect.mapError(graphError));
    const { value, issues = [], gaps, warnings = [] } = evaluated;
    if (!validOutput(value))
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
