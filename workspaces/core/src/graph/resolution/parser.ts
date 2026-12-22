import { Effect, Schema } from "effect";
import type { Program } from "oxc-parser";
import type { ParsedSource, ParseCache } from "./parse-cache.ts";
import type { QuerySummary } from "./file-queries.ts";
import type { Snapshot } from "../../snapshot/index.ts";
import { parseIssues, grouped, GraphParseError } from "../syntax/errors.ts";
import { isLockfile, roleAssignment } from "../syntax/roles.ts";
import { Source, contents } from "../syntax/source.ts";
import { measure } from "../syntax/complexity.ts";
import { type Language, type GraphIssue, FileFacts } from "../syntax/file-schema.ts";
import { reportErrors, typescript } from "../syntax/typescript-syntax.ts";
import { python } from "../syntax/python-declarations.ts";
import { rust } from "../syntax/rust-references.ts";

export function languageOf(path: string): Language | null {
  if (path.endsWith(".py")) return "python";
  if (path.endsWith(".rs")) return "rust";
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path)) return "typescript";
  return null;
}

type Extracted = Effect.Success<ReturnType<typeof extract>>;
type LocalSyntax = {
  full?: Extracted;
  metrics?: Extracted;
  imports?: ReturnType<typeof importResult>;
};
// Paths can share syntax but have distinct symbol IDs and roles. Eviction releases all views.
const extracted = new WeakMap<ParsedSource, Map<string, LocalSyntax>>();
function localSyntax(syntax: ParsedSource, path: string) {
  const paths = extracted.getOrInsertComputed(syntax, () => new Map());
  return paths.getOrInsert(path, {});
}

export type ParseFile = ReturnType<typeof parser>;

export function parser(view: Snapshot, cache: ParseCache) {
  const parse = Effect.fnUntraced(function* (path: string, metricsOnly = false) {
    const loaded = yield* loadSyntax(view, cache, path);
    if (!("syntax" in loaded)) return loaded;
    const { syntax, language } = loaded;
    const cached = localSyntax(syntax, path);
    if (cached.full) return cached.full;
    if (metricsOnly && cached.metrics) return cached.metrics;
    const result = yield* extract(
      new Source(path, syntax.text),
      language,
      syntax,
      metricsOnly ? "metrics" : "full",
    );
    const partial = metricsOnly && syntax.parsed !== null;
    if (partial) {
      cached.metrics = result;
    } else {
      cached.full = result;
      delete cached.metrics;
      delete cached.imports;
    }
    return result;
  });
  function residentText(path: string) {
    const entry = view.projectedFile(path);
    return entry ? cache.resident(path, entry, languageOf(path))?.syntax.text : undefined;
  }
  const summaries = cache.summaries;
  const local = summaries?.local(view, languageOf);
  const analyze = summaries?.bind(["snapshot", view.id]);
  const linked: QuerySummary | undefined = analyze
    ? (name, key, schema, compute) => analyze(null, schema, compute, name, key)
    : undefined;
  const moduleSyntax = (path: string) => readModule(view, cache, path);
  return Object.assign(parse, {
    local,
    linked,
    importSyntax: importsFor(view, cache),
    moduleSyntax,
    summaries,
    residentText,
    sizeFacts: sizesFor(view, cache),
  });
}

function sizesFor(view: Snapshot, cache: ParseCache) {
  return Effect.fnUntraced(function* (path: string) {
    const loaded = yield* loadSyntax(view, cache, path);
    if (!("syntax" in loaded)) return loaded;
    const { language, syntax } = loaded;
    const cached = localSyntax(syntax, path);
    if (cached.full) return cached.full;
    if (cached.metrics) return cached.metrics;
    if (!syntax.parsed)
      return yield* extract(new Source(path, syntax.text), language, syntax, "full");
    return yield* extract(new Source(path, syntax.text), language, syntax, "size");
  });
}

function importsFor(view: Snapshot, cache: ParseCache) {
  return Effect.fnUntraced(function* (path: string) {
    const loaded = yield* loadSyntax(view, cache, path);
    if (!("syntax" in loaded))
      return { syntax: null, value: null, ...grouped(parseIssues({ path, gaps: loaded.gaps })) };
    const { syntax, language } = loaded;
    const cached = localSyntax(syntax, path);
    if (cached.full) return { syntax, ...importResult(cached.full.value, cached.full.issues) };
    if (cached.imports) return { syntax, ...cached.imports };
    const source = new Source(path, syntax.text);
    const { parsed } = syntax;
    if (!parsed) return yield* new GraphParseError({ message: path });
    const { globalScript, methodIssues } = yield* typescript({ source, parsed, mode: "imports" });
    cached.imports = importResult(
      { path, language, globalScript, imports: source.imports },
      diagnostics(source, methodIssues),
    );
    return { syntax, ...cached.imports };
  });
}

const readModule = Effect.fnUntraced(function* (view: Snapshot, cache: ParseCache, path: string) {
  const loaded = yield* loadSyntax(view, cache, path);
  if (!("syntax" in loaded)) return { value: null, gaps: loaded.gaps };
  const { parsed, text } = loaded.syntax;
  if (!parsed) return { value: null, gaps: [] };
  const cached = localSyntax(loaded.syntax, path);
  const source = cached.full?.source ?? cached.metrics?.source ?? new Source(path, text);
  if (!cached.full && !cached.metrics) reportErrors(source, parsed);
  return { value: { program: parsed.program, source }, gaps: source.gaps };
});

export const ImportFacts = Schema.Struct({
  path: FileFacts.fields.path,
  language: FileFacts.fields.language,
  globalScript: FileFacts.fields.globalScript,
  imports: FileFacts.fields.imports,
}).check(Schema.makeFilter(({ path, imports }) => imports.every((edge) => edge.path === path)));

export function importResult(file: typeof ImportFacts.Type, issues: readonly GraphIssue[]) {
  const { path, language, globalScript = false, imports } = file;
  return { value: { path, language, globalScript, imports }, ...grouped(issues) };
}

function diagnostics(source: Source, methods: readonly GraphIssue[] = []) {
  return [
    ...parseIssues({ path: source.path, gaps: source.gaps }),
    ...methods,
    ...source.linkedIssues,
  ];
}

const extract = Effect.fnUntraced(function* (
  source: Source,
  language: Language,
  { lexical, parsed, rust: analysis }: ParsedSource,
  mode: "full" | "metrics" | "size",
) {
  const { path, text } = source;
  let program: Program | undefined;
  let globalScript = false;
  if (parsed) {
    ({ program, globalScript } = yield* typescript({
      source,
      parsed,
      mode: mode === "size" ? "metrics" : mode,
    }));
  } else if (language === "python") python(source, lexical);
  const includes = analysis ? rust({ source, syntax: analysis }) : [];
  const { complexity, failureTests } =
    program && mode !== "size"
      ? yield* measure(source, program)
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
    issues: diagnostics(source),
    gaps: source.gaps,
  };
});

export const loadSyntax = Effect.fnUntraced(function* (
  view: Snapshot,
  cache: ParseCache,
  path: string,
) {
  const gaps: string[] = [];
  const entry = view.projectedFile(path);
  if (!entry) return { value: null, gaps: [path + ": file missing"] };
  if (isLockfile(path) && entry.mode !== "symlink") return { value: null, gaps };
  const language = languageOf(path);
  const cached = cache.resident(path, entry, language);
  if (cached) return cached;
  const text = yield* contents({ view, entry, path, gaps });
  if (text === null) return { value: null, gaps };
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
