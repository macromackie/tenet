import { Schema, SchemaGetter } from "effect";
import { Relative, Text, validGlob } from "./policy-values.ts";

type Declaration = { root: string; governs: readonly string[] };

function body(pattern: string) {
  return pattern.startsWith("!") ? pattern.slice(1) : pattern;
}

export const GlobPattern = Text.check(
  Schema.makeFilter((pattern) => {
    const value = body(pattern);
    if (!value || value !== value.trim() || /^[!(]/u.test(value) || /^(?:\.\/)+!/u.test(value))
      return "Malformed scope negation";
    if (!validGlob(value)) return "Malformed scope glob";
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

const compiled = new WeakMap<readonly string[], { key: string; value: ReturnType<typeof build> }>();

export function compileScope(declaration: Declaration) {
  const { root, governs } = declaration;
  const key = JSON.stringify([root, governs]);
  const cached = compiled.get(governs);
  if (cached?.key === key) return cached.value;
  const value = build(declaration);
  compiled.set(governs, { key, value });
  return value;
}

function build({ root, governs }: Declaration) {
  const prefix = root && root !== "." ? root + "/" : "";
  const patterns = governs.map((glob) => {
    const matcher = new Bun.Glob(body(glob));
    const matches = (path: string) =>
      path.startsWith(prefix) && matcher.match(path.slice(prefix.length));
    const kind: "include" | "exclude" = included(glob) ? "include" : "exclude";
    const literal = body(glob).split(/[*?{[\\]/u, 1)[0] ?? "";
    return Object.freeze({ glob, kind, matches, prefix: prefix + literal });
  });
  const positive = patterns.filter((p) => p.kind === "include");
  const negative = patterns.filter((p) => p.kind === "exclude");
  const matches = (path: string) =>
    positive.some((p) => p.matches(path)) && !negative.some((p) => p.matches(path));
  return Object.freeze({ patterns: Object.freeze(patterns), matches });
}

export function governed({
  root,
  governs,
  scope,
}: Declaration & { scope?: readonly string[] | undefined }) {
  const { matches } = compileScope({ root, governs });
  if (!scope) return matches;
  const clause = compileScope({ root, governs: scope });
  return (path: string) => matches(path) && clause.matches(path);
}

export function topologyScope<T extends Declaration>(contract: T) {
  const excludes = new Set(contract.governs.filter((p) => !included(p)).map(body));
  const positives = contract.governs.filter((p) => included(p) && !excludes.has(p));
  return { ...contract, governs: positives };
}
