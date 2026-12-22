import { miseArguments } from "./mise-arguments.ts";
import { Branch } from "./shell-branches.ts";
import { posix } from "node:path";
import { Effect, Schema as S } from "effect";
import { commandInputs } from "./command-inputs.ts";
import { lookup } from "../resolution/parse-cache.ts";
import type { ParseFile } from "../resolution/parser.ts";
import { Test, testFacts, type TestFact } from "./test-facts.ts";
import { Visitor, type CallExpression, type IdentifierReference } from "oxc-parser";
import { syntaxScopes, type ScopedProgram } from "../syntax/scope-visitor.ts";
import { shell, unwrap, type Command as Invocation } from "./shell-commands.ts";
import { Selection, runnerConfig, selectors } from "./test-selection.ts";
import { Configuration, configurationFacts } from "./configuration-facts.ts";
import { Ownership, ownershipFacts } from "./ownership-facts.ts";
import { Span } from "../syntax/file-schema.ts";
import type { Lookup } from "../resolution/file-queries.ts";

export type AutomationQueries = {
  testFacts: Lookup<readonly TestFact[]>;
  automationFacts: Lookup<AutomationFacts | null>;
};

const Strings = S.mutable(S.Array(S.String));
const Command = S.Struct({
  branches: S.optionalKey(S.Array(Branch)),
  env: S.optionalKey(S.Record(S.String, S.String)),
  at: Span,
  cwd: S.String,
  argv: Strings,
  suppressed: S.Boolean,
});
const AutomationFacts = S.Struct({
  bundled: Strings,
  commands: S.mutable(S.Array(Command)),
  selection: S.NullOr(Selection),
  config: S.Array(Configuration),
  ownership: S.Array(Ownership),
});
type AutomationFacts = typeof AutomationFacts.Type;
export function automationQueries({
  parse,
  paths,
}: {
  parse: ParseFile;
  paths: readonly string[];
}): AutomationQueries {
  const load = Effect.fnUntraced(function* (path: string) {
    const file = yield* parse(path);
    if (!file.value || !file.program || file.gaps.length) return null;
    return { source: file.source, program: file.program };
  });
  const missing = (path: string) => [path + ": invalid JavaScript or TypeScript"];
  const tests = lookup(
    "testFacts",
    S.Array(Test),
    function* (path) {
      const file = yield* load(path);
      if (!file) return { value: [], gaps: missing(path) };
      const { tests, gaps } = testFacts(file);
      return { value: tests, gaps };
    },
    parse.local,
  );
  const automationFacts = lookup(
    "automationFacts",
    S.NullOr(AutomationFacts),
    function* (path) {
      const file = yield* load(path);
      if (!file) return { value: null, gaps: missing(path) };
      const { program } = file;
      const syntax = { ...file, scopes: syntaxScopes(program) };
      const value = {
        ...inspect({ syntax, paths }),
        selection: runnerConfig.test(path) ? selectors(path, program) : null,
      };
      return { value, gaps: [] };
    },
    parse.linked,
  );
  return { testFacts: tests, automationFacts };
}

function bundles(call: Call) {
  const files: string[] = [];
  for (const expr of bundleInputs(call)) {
    if (expr?.type === "Literal" && typeof expr.value === "string") files.push(expr.value);
    if (expr?.type !== "CallExpression") continue;
    const path = bundlePath({ node: expr, scopes: call.scopes });
    if (path) files.push(path);
  }
  return files;
}
function bundleInputs({ node, scopes }: Call) {
  const [options] = node.arguments;
  const { callee } = node;
  if (
    child({ node, scopes }) !== "build" ||
    callee.type !== "MemberExpression" ||
    callee.computed ||
    callee.object.type !== "Identifier" ||
    callee.object.name !== "Bun" ||
    options?.type !== "ObjectExpression"
  )
    return [];
  const entry = options.properties.findLast(
    (prop) =>
      prop.type === "Property" &&
      !prop.computed &&
      prop.key.type === "Identifier" &&
      prop.key.name === "entrypoints",
  );
  return inputs(entry);
}
function inputs(entry: import("oxc-parser").ObjectExpression["properties"][number] | undefined) {
  return entry?.type === "Property" && entry.value.type === "ArrayExpression"
    ? entry.value.elements
    : [];
}

function importDirectory(dir: CallExpression["arguments"][number] | undefined) {
  return (
    dir?.type === "MemberExpression" &&
    !dir.computed &&
    dir.object.type === "MetaProperty" &&
    dir.object.meta.name === "import" &&
    dir.property.type === "Identifier" &&
    dir.property.name === "dir"
  );
}
function bundlePath({ node, scopes }: Call) {
  if (node.callee.type !== "Identifier" || node.arguments.length !== 2) return;
  const binding = scopes.at(node.callee).lookup(node.callee.name);
  if (binding?.specifier !== "node:path" || binding.name !== "join") return;
  const [dir, value] = node.arguments;
  if (!importDirectory(dir) || value?.type !== "Literal") return;
  return typeof value.value === "string" ? value.value : undefined;
}

type Call = { node: CallExpression; scopes: ScopedProgram["scopes"] };
function child({ node, scopes }: Call) {
  const expr = node.callee;
  if (expr.type === "Identifier") {
    const ref = scopes.at(expr).lookup(expr.name);
    if (ref?.specifier?.endsWith("child_process")) return ref.name;
    if (ref === undefined) return expr.name;
  }
  if (
    expr.type === "MemberExpression" &&
    expr.property.type === "Identifier" &&
    expr.object.type === "Identifier"
  ) {
    return processOwner({ expr: expr.object, scopes }) ? expr.property.name : "";
  }
  return "";
}

type Owner = { expr: IdentifierReference; scopes: ScopedProgram["scopes"] };
function processOwner({ expr, scopes }: Owner) {
  const ref = scopes.at(expr).lookup(expr.name);
  return (expr.name === "Bun" && ref === undefined) || ref?.specifier?.endsWith("child_process");
}
function arg(value: CallExpression["arguments"][number] | null) {
  if (value?.type === "Literal" && typeof value.value === "string") return value.value;
  if (value?.type === "TemplateLiteral") return value.quasis.map((q) => q.value.raw).join("$");
  return "$";
}

function subprocess({ node, scopes }: Call) {
  const name = child({ node, scopes });
  if (!/^(?:spawn|execFile|exec|fork)(?:Sync)?$/u.test(name)) return;
  const [first, second] = node.arguments;
  if (!first) return;
  if (first.type === "ArrayExpression") return first.elements.map(arg);
  if (/^exec(?:Sync)?$/u.test(name)) return arg(first);
  const args = second?.type === "ArrayExpression" ? second.elements.map(arg) : [];
  return [arg(first), ...args];
}

function inspect({ syntax, paths }: { syntax: ScopedProgram; paths: readonly string[] }) {
  const { source, program, scopes } = syntax;
  let expand: ReturnType<typeof commandInputs> | undefined;
  const commands: Invocation[] = [];
  const config: (typeof Configuration.Type)[] = [];
  const ownership: (typeof Ownership.Type)[] = [];
  const bundled: string[] = [];
  const settings = configurationFacts({ ...syntax, facts: config });
  function capture(node: import("oxc-parser").ArrayExpression) {
    expand ??= commandInputs({ syntax, paths });
    const argv = unwrap(node.elements.flatMap((item) => expand?.(item) ?? [arg(item)]));
    commands.push({ argv, cwd: ".", at: source.at(node.start), suppressed: false });
  }
  new Visitor({
    ...ownershipFacts({ ...syntax, facts: ownership }),
    ...settings,
    AssignmentExpression(node) {
      settings.AssignmentExpression?.(node);
      if (
        node.left.type === "Identifier" &&
        node.left.name === "argv" &&
        node.right.type === "ArrayExpression"
      )
        capture(node.right);
    },
    CallExpression(node) {
      for (const file of bundles({ node, scopes }))
        bundled.push(posix.join(posix.dirname(source.path), file));
      const argv = subprocess({ node, scopes });
      if (!argv) return;
      const at = source.at(node.start);
      const tasks =
        Array.isArray(argv) && argv[0] === "mise" && miseArguments(program, node, paths, at);
      if (tasks) commands.push(...tasks);
      else if (typeof argv === "string") commands.push(...shell(argv, at));
      else commands.push({ argv: unwrap(argv), cwd: ".", at, suppressed: false });
    },
    Property(node) {
      if (node.key.type !== "Identifier" || !["command", "cmd"].includes(node.key.name)) return;
      if (node.value.type !== "ArrayExpression") return;
      capture(node.value);
    },
  }).visit(program);
  return { commands, bundled, ownership, config };
}
