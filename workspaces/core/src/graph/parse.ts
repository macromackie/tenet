import { Effect, Schema } from "effect";
import type { Program } from "oxc-parser";
import { type Syntax, type ParseCache, type QuerySummary, lookup } from "./cache.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { parseIssues, grouped } from "./errors.ts";
import { isLockfile, roleAssignment } from "./roles.ts";
import { Source, contents } from "./source.ts";
import { measure } from "./complexity.ts";
import type { Language, Graph, GraphIssue } from "./model.ts";
import { typescript } from "./typescript.ts";
import { python } from "./python.ts";
import { rust } from "./rust-declarations.ts";
import { FileFacts, LocalMetrics, ImportEdge } from "./decode.ts";
import { resolveImports } from "./resolve.ts";
import { assigned, roleQuery } from "./role-assignment.ts";
import { rustModules } from "./rust.ts";

function languageOf(path: string): Language | null {
  if (path.endsWith(".py")) return "python";
  if (path.endsWith(".rs")) return "rust";
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path)) return "typescript";
  return null;
}

export type ParseFile = ReturnType<typeof parser>;
export function parser(view: Snapshot, cache: ParseCache) {
  // Only the bounded syntax cache owns the program. A path lookup must not
  // keep the corresponding Source and AST alive after eviction.
  const extracted = new WeakMap<Syntax, Effect.Success<ReturnType<typeof extract>>>();
  const parse = Effect.fnUntraced(function* (path: string, metricsOnly = false) {
    const loaded = yield* loadSyntax(view, cache, path);
    if (!loaded.syntax) return loaded;
    const { syntax, language } = loaded;
    const prior = extracted.get(syntax);
    if (prior?.source.path === path) return prior;
    const result = yield* extract(new Source(path, syntax.text), language, syntax, metricsOnly);
    if (!metricsOnly || !syntax.parsed) extracted.set(syntax, result);
    return result;
  });
  const summaries = cache.summaries;
  const local = summaries?.local(view, languageOf);
  const linked: QuerySummary | undefined = summaries
    ? (name, key, schema, compute) =>
        summaries.analysis([view.id, name, key], schema, compute, name)
    : undefined;
  return Object.assign(parse, { local, linked });
}

const extract = Effect.fnUntraced(function* (
  source: Source,
  language: Language,
  { lexical, parsed, rust: analysis }: Syntax,
  metricsOnly: boolean,
) {
  const { path, text } = source;
  let program: Program | undefined;
  let globalScript = false;
  if (parsed) {
    ({ program, globalScript } = yield* typescript({ source, parsed, metricsOnly }));
  } else if (language === "python") python(source, lexical);
  const includes = analysis ? rust({ source, syntax: analysis }) : [];
  const { complexity, failureTests } = program
    ? measure(source, program)
    : { complexity: [], failureTests: [] };
  const { symbols, imports, effects, starts } = source;
  const lines = Math.max(1, starts.length - Number(starts.at(-1) === text.length));
  return {
    source,
    lexical,
    rust: analysis,
    program,
    failureTests,
    value: {
      path,
      language,
      lines,
      complexity,
      symbols,
      imports,
      effects: [...effects].sort(),
      globalScript,
      ...(includes.length ? { includes } : {}),
      role: roleAssignment(path, text),
    },
    issues: [...parseIssues({ path, gaps: source.gaps }), ...source.linkedIssues],
    gaps: source.gaps,
  };
});

const loadSyntax = Effect.fnUntraced(function* (view: Snapshot, cache: ParseCache, path: string) {
  const gaps: string[] = [];
  const entry = view.projectedFile(path);
  if (!entry) return { value: null, gaps: [path + ": file missing"] };
  if (isLockfile(path) && entry.mode !== "symlink") return { value: null, gaps };
  const text = yield* contents({ view, entry, path, gaps });
  if (text === null) return { value: null, gaps };
  const language = languageOf(path);
  if (!language) return { value: null, gaps: [path + ": unsupported language"] };
  if (language !== "typescript" && text.length > 2 ** 21) {
    return {
      value: null,
      gaps: [path + ": structural extraction limit exceeded (2,097,152 code units)"],
    };
  }
  const syntax = yield* cache.parse(path, entry.hash, language, text);
  return { syntax, language };
});

function local(issues: readonly GraphIssue[]) {
  return grouped(issues.filter((i) => i.kind === "parse"));
}
type Local = { view: Snapshot; parse: ParseFile };
function localQueries({ view, parse }: Local) {
  const complete = new Set<string>();
  const full = lookup(
    "syntax",
    Schema.NullOr(FileFacts),
    function* (path) {
      const parsed = yield* parse(path);
      if (!parsed.value)
        return { value: null, ...grouped(parseIssues({ path, gaps: parsed.gaps })) };
      return { value: parsed.value, ...grouped(parsed.issues) };
    },
    parse.local,
  );
  const syntax = Effect.fnUntraced(function* (path: string) {
    const result = yield* full(path);
    if (result.value) complete.add(path);
    return result;
  });
  const metrics = lookup(
    "metrics",
    Schema.NullOr(LocalMetrics),
    function* (path) {
      if (!view.file(path) && view.projectedFile(path)) return { value: null, gaps: [] };
      const parsed = complete.has(path) ? yield* syntax(path) : yield* parse(path, true);
      const { value } = parsed;
      const issues = "issues" in parsed ? parsed.issues : parseIssues({ path, gaps: parsed.gaps });
      if (!value) return { value: null, ...local(issues) };
      const { lines, symbols, complexity } = value;
      return { value: { path, lines, symbols, complexity }, ...local(issues) };
    },
    parse.local,
  );
  return { syntax, metrics };
}

type SyntaxContext = Local & Pick<Graph, "owner" | "packages">;
export function syntaxQueries({ view, parse, owner, packages }: SyntaxContext) {
  const { syntax, metrics } = localQueries({ view, parse });
  const rust = rustModules({ view, syntax, packages });
  const role = roleQuery({ view, rust });
  const imports = lookup(
    "imports",
    Schema.Array(ImportEdge),
    function* (path) {
      const { value, issues } = yield* syntax(path);
      if (!value) return { value: [], ...grouped(issues) };
      const index = value.language === "rust" ? yield* rust(".") : [];
      const assignment = yield* role(path);
      return yield* resolveImports(
        { view, owner, packages },
        value,
        issues,
        assignment.value,
        index,
        role,
      );
    },
    parse.linked,
  );
  const { facts, linked } = factQueries({ syntax, role, imports });
  // Aggregate queries use the same snapshot and policy binding as their input query.
  return {
    metrics,
    role,
    rust,
    facts,
    imports: Object.assign(imports, { analysis: parse.linked }),
    linked: Object.assign(linked, { analysis: parse.linked }),
  };
}

type Queries = Pick<Graph, "role" | "imports"> & { syntax: Graph["facts"] };
function factQueries({ syntax, role, imports }: Queries) {
  const facts = lookup("facts", Schema.NullOr(FileFacts), function* (path) {
    const { value, issues } = yield* syntax(path);
    if (!value) return { value: null, ...local(issues) };
    const assignment = (yield* role(path)).value;
    const symbols = value.symbols.map((symbol) => assigned(symbol, assignment));
    return { value: { ...value, role: assignment, symbols }, ...local(issues) };
  });
  const linked = lookup("linked", Schema.NullOr(FileFacts), function* (path) {
    const parsed = yield* facts(path);
    if (!parsed.value) return parsed;
    const { value: edges, ...coverage } = yield* imports(path);
    return { value: { ...parsed.value, imports: edges }, ...coverage };
  });
  return { facts, linked };
}
