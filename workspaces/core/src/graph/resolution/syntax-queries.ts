import { importCache } from "./import-summaries.ts";
import { Effect, Schema } from "effect";
import { lookup } from "./parse-cache.ts";
import type { Snapshot } from "../../snapshot/index.ts";
import { parseIssues, grouped } from "../syntax/errors.ts";
import type { FileQueries } from "./file-queries.ts";
import { type GraphIssue, FileFacts, LocalMetrics, ImportEdge } from "../syntax/file-schema.ts";
import { resolveImports } from "./resolve-imports.ts";
import { assigned, roleQuery } from "./role-assignment.ts";
import { rustModules } from "./rust-module-index.ts";
import type { ImpactParser } from "../impact/caller-model.ts";
import { languageOf, ImportFacts } from "./parser.ts";

function localIssues(issues: readonly GraphIssue[]) {
  return grouped(issues.filter((issue) => issue.kind === "parse"));
}
function importQuery(parse: ImpactParser, syntax: FileQueries["facts"], fullyParsed: Set<string>) {
  const importsOnly = lookup("importSyntax", Schema.NullOr(ImportFacts), function* (path) {
    if (!parse.local) return yield* parse.importSyntax(path);
    const { value, issues, gaps } = yield* parse.moduleInput(path);
    return { value, issues, gaps };
  });
  return (path: string) => {
    if (fullyParsed.has(path)) return syntax(path);
    if (languageOf(path) === "typescript") return importsOnly(path);
    return syntax(path);
  };
}

type Local = { view: Snapshot; parse: ImpactParser };
function localQueries({ view, parse }: Local) {
  const fullyParsed = new Set<string>();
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
    fullyParsed.add(path);
    return result;
  });
  const metrics = lookup(
    "metrics",
    Schema.NullOr(LocalMetrics),
    function* (path) {
      if (!view.file(path) && view.projectedFile(path)) return { value: null, gaps: [] };
      const parsed = fullyParsed.has(path) ? yield* syntax(path) : yield* parse(path, true);
      const { value } = parsed;
      const issues = "issues" in parsed ? parsed.issues : parseIssues({ path, gaps: parsed.gaps });
      if (!value) return { value: null, ...localIssues(issues) };
      const { lines, symbols, complexity } = value;
      return { value: { path, lines, symbols, complexity }, ...localIssues(issues) };
    },
    parse.local,
  );
  return { syntax, metrics, importFacts: importQuery(parse, syntax, fullyParsed) };
}

type SyntaxContext = Local & Pick<FileQueries, "owner" | "packages">;
export function syntaxQueries({ view, parse, owner, packages }: SyntaxContext) {
  const { syntax, metrics, importFacts } = localQueries({ view, parse });
  const rust = rustModules({ view, syntax, packages });
  const role = roleQuery({ view, rust, residentText: parse.residentText });
  const index = importCache(view, parse, packages);
  const imports = index.cached(
    lookup("imports", Schema.Array(ImportEdge), function* (path) {
      const { value, issues } = yield* importFacts(path);
      if (!value) return { value: [], ...grouped(issues) };
      const modules = value.language === "rust" ? yield* rust(".") : [];
      const assignment = yield* role(path);
      return yield* resolveImports(
        { view, owner, packages, probes: index.record(path) },
        value,
        issues,
        assignment.value,
        modules,
        role,
      );
    }),
  );
  const { facts, linked } = factQueries({ syntax, role, imports });
  return {
    metrics,
    residentText: parse.residentText,
    sizeFacts: lookup(
      "sizeFacts",
      Schema.NullOr(
        Schema.Struct({
          lines: LocalMetrics.fields.lines,
          symbols: LocalMetrics.fields.symbols,
        }),
      ),
      function* (path) {
        const parsed = yield* parse.sizeFacts(path);
        const issues =
          "issues" in parsed ? parsed.issues : parseIssues({ path, gaps: parsed.gaps });
        const { value } = parsed;
        if (!value) return { value: null, ...localIssues(issues) };
        return { value: { lines: value.lines, symbols: value.symbols }, ...localIssues(issues) };
      },
    ),
    role,
    rust,
    facts,
    imports: Object.assign(imports, { index }),
    linked: Object.assign(linked, { analysis: parse.linked }),
  };
}

type Queries = Pick<FileQueries, "role" | "imports"> & { syntax: FileQueries["facts"] };
function factQueries({ syntax, role, imports }: Queries) {
  const facts = lookup("facts", Schema.NullOr(FileFacts), function* (path) {
    const { value, issues } = yield* syntax(path);
    if (!value) return { value: null, ...localIssues(issues) };
    const assignment = (yield* role(path)).value;
    const symbols = value.symbols.map((symbol) => assigned(symbol, assignment));
    return { value: { ...value, role: assignment, symbols }, ...localIssues(issues) };
  });
  const linked = lookup("linked", Schema.NullOr(FileFacts), function* (path) {
    const parsed = yield* facts(path);
    if (!parsed.value) return parsed;
    const { value: edges, ...coverage } = yield* imports(path);
    return { value: { ...parsed.value, imports: edges }, ...coverage };
  });
  return { facts, linked };
}
