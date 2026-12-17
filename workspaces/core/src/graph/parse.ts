import { decodeContents } from "./inputs.ts";
import { Effect } from "effect";
import { Visitor, type Program } from "oxc-parser";
import { type Syntax, type ParseCache, type QuerySummary } from "./cache.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { parseIssues } from "./issues.ts";
import { isLockfile, roleAssignment } from "./roles.ts";
import { Source } from "./source.ts";
import { measure } from "./complexity.ts";
import type { Language } from "./model.ts";
import { GraphParseError } from "./errors.ts";
import { declarations } from "./ts-declarations.ts";
import { typescript } from "./typescript.ts";
import { python } from "./python.ts";
import { rust } from "./rust.ts";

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

function localDeclarations(source: Source, parsed: NonNullable<Syntax["parsed"]>) {
  return Effect.try({
    try: () => {
      const { program, errors } = parsed;
      for (const error of errors) source.gap(error.labels[0]?.start ?? 0, "Oxc: " + error.message);
      new Visitor(declarations(source, program)).visit(program);
      return { program, globalScript: false };
    },
    catch: (cause) => new GraphParseError({ message: source.path, cause }),
  });
}

const extract = Effect.fnUntraced(function* (
  source: Source,
  language: Language,
  { lexical, parsed }: Syntax,
  metricsOnly: boolean,
) {
  const { path, text } = source;
  let program: Program | undefined;
  let globalScript = false;
  if (parsed) {
    const analyze = metricsOnly ? localDeclarations : typescript;
    ({ program, globalScript } = yield* analyze(source, parsed));
  } else if (language === "python") python(source, lexical);
  const includes = language === "rust" ? rust(source, lexical) : [];
  const { complexity, failureTests } = program
    ? measure(source, program)
    : { complexity: [], failureTests: [] };
  const { symbols, imports, effects, starts } = source;
  const lines = Math.max(1, starts.length - Number(starts.at(-1) === text.length));
  return {
    source,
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
    issues: [...parseIssues(path, source.gaps), ...source.linkedIssues],
    gaps: source.gaps,
  };
});

const loadSyntax = Effect.fnUntraced(function* (view: Snapshot, cache: ParseCache, path: string) {
  const gaps: string[] = [];
  const entry = view.projectedFile(path);
  if (!entry) return { value: null, gaps: [path + ": file missing"] };
  if (isLockfile(path) && entry.mode !== "symlink") return { value: null, gaps };
  const text = yield* decodeContents(view, entry, path, gaps);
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
