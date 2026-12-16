import { Effect, Schema } from "effect";
import { rustCode } from "./rust-declarations.ts";
import { pythonCode } from "./python-expressions.ts";
import { parseSync } from "oxc-parser";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { GraphParseError, GraphInvalidError, graphError, type ReadError } from "./errors.ts";
import type { Language, Resolution, Lookup } from "./model.ts";
import { Path, Text, SymbolId } from "./decode.ts";

export const extractorVersion = 18;
export type Syntax = { text: string; lexical: string; parsed: ReturnType<typeof parseSync> | null };
export type ParseCache = {
  readonly size: number;
  readonly parse: (
    path: string,
    hash: Digest,
    language: Language,
    text: string,
  ) => Effect.Effect<Syntax, GraphParseError>;
};

function syntaxKey(path: string, hash: Digest, language: Language) {
  const suffix = /(?:\.d)?\.[^.]+$/u.exec(path)?.[0] ?? "";
  const sourceType = /\.[cm][jt]s$/u.test(path) ? suffix.slice(-3, -2) : "auto";
  const key = fingerprint([extractorVersion, "0.162.0", language, suffix, sourceType, {}, hash]);
  return { suffix, key };
}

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
    parse: (path, hash, language, text) =>
      Effect.try({
        try: () => {
          const { key, suffix } = syntaxKey(path, hash, language);
          const hit = entries.get(key);
          if (hit) {
            entries.delete(key);
            entries.set(key, hit);
            return hit;
          }
          return retain(key, {
            text,
            lexical:
              language === "python"
                ? pythonCode(text)
                : language === "rust"
                  ? rustCode(text)
                  : text,
            parsed: language === "typescript" ? parseSync("file" + suffix, text) : null,
          });
        },
        catch: (cause) => new GraphParseError({ message: path, cause }),
      }),
  };
}

export const makeParseCache = Effect.fn("tenet.graph.makeParseCache")(function* () {
  const entries = yield* Effect.acquireRelease(
    Effect.sync(() => new Map<string, Syntax>()),
    (map) => Effect.sync(() => map.clear()),
  );
  return createCache(entries);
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
      "adjacency",
      "components",
      "orderedComponents",
      "runtimeComponents",
    ].includes(name)
  )
    return root;
  return Path;
}

function freeze(value: unknown) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
}

export function lookup<T>(
  name: string,
  output: Schema.Codec<T>,
  evaluate: (key: string) => Effect.fn.Return<PartialResult<T>, ReadError>,
): Lookup<T> {
  const decode = Schema.decodeUnknownEffect(input(name));
  const calculate = Effect.fnUntraced(evaluate);
  return memo(
    Effect.fn("tenet.graph." + name)(function* (key: string) {
      yield* decode(key).pipe(
        Effect.mapError(
          (cause) => new GraphInvalidError({ message: "Invalid " + name + " argument", cause }),
        ),
      );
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
    }),
  );
}
