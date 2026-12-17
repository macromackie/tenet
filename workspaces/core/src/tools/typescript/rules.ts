import { namedArguments, namedOptions } from "./arguments.ts";
import { oxlint } from "./oxlint.ts";
import { oxfmt } from "./oxfmt.ts";
import { tsc } from "./tsc.ts";
import { Effect } from "effect";
import { resolveTsConfig, type ImportEdge } from "../../graph/index.ts";
import { type View, assessForm, evaluateName } from "../../contracts/index.ts";
import { type Rules, type Inspection, under, unsafe } from "../inspection.ts";

export const configProblems = Effect.fnUntraced(function* (
  { snapshot }: Pick<View, "snapshot">,
  path: string,
) {
  const { compilerOptions, sources, gaps } = yield* resolveTsConfig(snapshot, path);
  const problems: string[] = [];
  for (const key of ["strict", "noUncheckedIndexedAccess"]) {
    if (compilerOptions[key] === true) continue;
    const origin = sources[key];
    if (gaps.length && origin !== path) continue;
    const provenance = origin && origin !== path ? " (disabled in " + origin + ")" : "";
    problems.push("Enable " + key + " in " + path + provenance);
  }
  return { problems, gaps, sources };
});

export function* configPaths(root: string) {
  const parts = root === "." ? [] : root.split("/");
  while (true) {
    yield under(parts.join("/"), "tsconfig.json");
    if (!parts.pop()) break;
  }
}

const strictConfig = Effect.fn("tenet.tools.strictConfig")(function* (check: Inspection) {
  const { snapshot, graph } = check.ctx;
  if (/(?:^|\/)(?:Cargo|pyproject)\.toml$/u.test(check.item.id)) return;
  const risk = "Unchecked values can bypass the type checker.";
  for (const path of configPaths(check.path)) {
    if (!snapshot.file(path)) continue;
    const result = yield* configProblems(check.ctx, path);
    for (const gap of result.gaps) check.gaps.add(gap);
    for (const problem of result.problems) check.fail(path, problem, risk);
    return;
  }
  const pkg = check.resolved(yield* graph.owner(check.item.id));
  if (pkg?.isPrivateHost) return;
  const missing = under(check.path, "tsconfig.json");
  check.fail(missing, "Missing " + missing, risk);
});

function named(facts: { symbols: readonly { exported: boolean }[] }, exports: ImportEdge[]) {
  return exports.length || facts.symbols.some((s) => s.exported);
}

const risk = "Consumers could depend on implementation details.";

const explicitExports = Effect.fn("tenet.tools.explicitExports")(function* (check: Inspection) {
  const {
    path,
    ctx: { graph },
  } = check;
  if (!/\.(?:[cm]?ts|tsx)$/u.test(path)) return;
  const facts = check.resolved(yield* graph.facts(path));
  if (!facts) return;
  const owner = check.resolved(yield* graph.owner(path));
  const entry = owner?.entries.includes(path) || /(?:^|\/)index\.[cm]?tsx?$/u.test(path);
  const exports = yield* reexports(check, facts.imports);

  if (entry && !named(facts, exports)) check.fail(path, "Entry point has no named exports", risk);
  if (exports.length === 0) return;
  for (const edge of exports) if (edge.issue) check.issue(edge.issue);
  return yield* wildcards(check, exports, entry);
});

const reexports = Effect.fnUntraced(function* (check: Inspection, imports: readonly ImportEdge[]) {
  const reexport = (edge: ImportEdge) => edge.kind === "reexport";
  if (!imports.some(reexport)) return [];
  const { graph } = check.ctx;
  return (yield* graph.imports(check.path)).value.filter(reexport);
});

const wildcards = Effect.fn("tenet.tools.wildcards")(function* (
  check: Inspection,
  exports: ImportEdge[],
  entry: boolean,
) {
  const { path } = check;
  const lines = (yield* check.text(path))?.split(/\r?\n/u);
  if (!lines) return;
  const dir = path.slice(0, path.lastIndexOf("/") + 1);
  for (const edge of exports) {
    if (!entry && edge.to?.startsWith(dir) && edge.specifier.startsWith("./")) continue;
    const statement = lines
      .slice(edge.line - 1)
      .join("\n")
      .slice(edge.column - 1);
    if (/^export\s*(?:type\s*)?\*/u.test(statement.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, " ")))
      check.fail(edge, "Wildcard export from " + edge.specifier, risk);
  }
});

export const typescript1 = {
  "explicit-exports": [
    "file",
    "Name public exports explicitly at package and module boundaries.",
    explicitExports,
  ],
  "strict-tsconfig": [
    "package",
    "Enable strict and noUncheckedIndexedAccess in tsconfig.json.",
    strictConfig,
  ],
} satisfies Rules;
export const adapters = { oxlint, oxfmt, tsc };

const assertionContainment = Effect.fnUntraced(function* (check: Inspection) {
  if (unsafe.test(check.path) && check.declared(check.path)) return;
  const facts = check.resolved(yield* check.ctx.graph.typescriptFacts(check.path));
  for (const assertion of facts?.assertions ?? []) {
    if (!assertion.validated)
      check.fail(
        assertion,
        "Unchecked " + assertion.kind + " assertion.",
        "The runtime value may violate the assumed type.",
        assertion.identity,
      );
  }
});

const typedFailures = Effect.fnUntraced(function* (check: Inspection) {
  const facts = check.resolved(yield* check.ctx.graph.typescriptFacts(check.path));
  for (const test of facts?.failureTests ?? [])
    check.fail(
      test,
      "Control flow tests failure text with " + test.predicate + ".",
      "Changing diagnostic wording can change behavior.",
      test.identity,
    );
});

const functionForm = Effect.fnUntraced(function* (check: Inspection) {
  const facts = check.resolved(yield* check.ctx.graph.typescriptFacts(check.path));
  for (const fn of facts?.functions ?? []) {
    const guidance = assessForm(fn);
    if (guidance)
      check.fail(
        fn,
        fn.name + " uses " + fn.form + " form.",
        "The declaration obscures the distinction between a function and an Effect operation.",
        JSON.stringify([fn.owner, fn.name, fn.returnsEffect]),
        guidance,
      );
  }
});

const filenameGrammar = Effect.fnUntraced(function* (check: Inspection) {
  const {
    path,
    ctx: { graph, snapshot, policy },
  } = check;
  const owner = check.resolved(yield* graph.owner(path));
  const name = evaluateName({
    path,
    owner,
    snapshot,
    role: "production",
    filenameRoles: policy.config?.policy.filenameRoles,
  });
  if (name.conforms === false)
    check.fail(
      path,
      name.reason ?? check.rule.text,
      "The path breaks the source naming convention.",
      path,
      name.suggestion ? "Rename to " + name.suggestion + "." : check.rule.text,
    );
});

export const typescript2 = {
  "named-arguments": [
    "file",
    "Group independent inputs in one named object parameter.",
    { inspect: namedArguments, local: true },
  ],
  "named-options": [
    "file",
    "Pass flags as named options in an object parameter.",
    { inspect: namedOptions, local: true },
  ],
  "function-form": [
    "file",
    "Use named function declarations for ordinary functions and Effect.fn for Effect operations.",
    { inspect: functionForm, local: true },
  ],
  "filename-grammar": ["file", "Use kebab-case for source files and directories.", filenameGrammar],
  "assertion-containment": [
    "file",
    "Validate unknown values before use and contain unchecked assertions.",
    { inspect: assertionContainment, local: true },
  ],
  "typed-failures": [
    "file",
    "Branch on typed failures or stable error codes.",
    { inspect: typedFailures, local: true },
  ],
} satisfies Rules;
