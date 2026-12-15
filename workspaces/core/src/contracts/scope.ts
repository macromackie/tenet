import { Schema, SchemaGetter } from "effect";
import { Relative, Text } from "./validate.ts";

type Declaration = { root: string; governs: readonly string[] };

function body(pattern: string) {
  return pattern.startsWith("!") ? pattern.slice(1) : pattern;
}

export const GlobPattern = Text.check(
  Schema.makeFilter((pattern) => {
    const value = body(pattern);
    if (!value || value !== value.trim() || /^[!(]/u.test(value) || /^(?:\.\/)+!/u.test(value))
      return "Malformed scope negation";
    return Schema.is(Relative)(value) || "Invalid repository-relative glob";
  }),
).pipe(
  Schema.decode({
    decode: SchemaGetter.transform((pattern) => {
      const path = body(pattern)
        .split("/")
        .filter((part) => part && part !== ".")
        .join("/");
      return pattern.startsWith("!") ? "!" + path : path;
    }),
    encode: SchemaGetter.transform((pattern) => pattern),
  }),
);

export const Governs = Schema.Array(GlobPattern).check(
  Schema.makeFilter((patterns) => patterns.some(included) || "Scope needs an include pattern"),
);

export function included(pattern: string) {
  return !pattern.startsWith("!");
}

export function compileScope({ root, governs }: Declaration) {
  const prefix = root && root !== "." ? root + "/" : "";
  const patterns = governs.map((glob) => {
    const matcher = new Bun.Glob(body(glob));
    const matches = (path: string) =>
      path.startsWith(prefix) && matcher.match(path.slice(prefix.length));
    const kind: "include" | "exclude" = included(glob) ? "include" : "exclude";
    return { glob, kind, matches };
  });
  const positive = patterns.filter((p) => p.kind === "include");
  const negative = patterns.filter((p) => p.kind === "exclude");
  const matches = (path: string) =>
    positive.some((p) => p.matches(path)) && !negative.some((p) => p.matches(path));
  return { patterns, matches };
}

export function governed(contract: Declaration) {
  return compileScope(contract).matches;
}

export function topologyScope<T extends Declaration>(contract: T) {
  const excludes = new Set(contract.governs.filter((p) => !included(p)).map(body));
  const positives = contract.governs.filter((p) => included(p) && !excludes.has(p));
  return { ...contract, governs: positives };
}
