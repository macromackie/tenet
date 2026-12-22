import { Effect, Schema } from "effect";
import {
  Visitor,
  type ArrayExpression,
  type ObjectExpression,
  type Function as Fn,
  type Program,
} from "oxc-parser";
import { memo } from "../resolution/parse-cache.ts";
import { graphError } from "../syntax/errors.ts";
import { freeze } from "../resolution/summaries.ts";
import { syntaxScopes, type ScopedProgram } from "../syntax/scope-visitor.ts";
import { propertyName } from "../syntax/expression-references.ts";
import { completeSource } from "./command-source.ts";
import { constants, literal, method } from "./path-filters.ts";
import { unwrap } from "./shell-commands.ts";
import { suitePlans, workflowSelection } from "./command-inputs.ts";
import type { FileQueries } from "../resolution/file-queries.ts";
import type { Span } from "../syntax/file-schema.ts";
import type { ParseFile } from "../resolution/parser.ts";
import type { Source } from "../syntax/source.ts";
import type { AutomationQueries } from "./automation-facts.ts";

type Context = Pick<AutomationQueries, "automationFacts"> &
  Pick<FileQueries, "imports" | "reverse"> & {
    parse: ParseFile;
    paths: readonly string[];
  };

function fields(node: ObjectExpression) {
  const result = new Set<string>();
  for (const p of node.properties)
    if (p.type === "Property" && !p.computed && p.key.type === "Identifier") result.add(p.key.name);
  return result;
}

function commandOption(node: ObjectExpression) {
  const prop = node.properties.findLast(
    (p) =>
      p.type === "SpreadElement" ||
      p.computed ||
      p.key.type !== "Identifier" ||
      p.key.name === "cmd",
  );
  if (prop?.type !== "Property" || prop.computed || prop.key.type !== "Identifier") return;
  if (prop.key.name === "cmd" && prop.value.type === "ArrayExpression") return prop.value;
  return;
}

function suiteArguments(program: Program) {
  const branches: { start: number; end: number }[] = [];
  new Visitor({
    IfStatement({ test, consequent }) {
      if (
        test.type === "BinaryExpression" &&
        test.operator === "in" &&
        test.left.type === "Literal" &&
        test.left.value === "files"
      )
        branches.push(consequent);
    },
  }).visit(program);
  return (start: number) => branches.some((b) => b.start <= start && start < b.end);
}

function sites(program: Program, source: Source) {
  const suites = new WeakSet<ObjectExpression>();
  const data = new Set<string>();
  const scopes = syntaxScopes(program);
  const suite = suiteArguments(program);
  const spawn = new WeakSet<ArrayExpression>();
  const commands = new Map<string, ArrayExpression>();
  new Visitor({
    AssignmentExpression({ left, right }) {
      if (left.type !== "Identifier" || left.name !== "argv" || right.type !== "ArrayExpression")
        return;
      if (!suite(right.start)) data.add(position(source.at(right.start)));
    },
    CallExpression({ callee, arguments: args, start }) {
      if (callee.type !== "MemberExpression" || callee.object.type !== "Identifier") return;
      const owner = callee.object;
      if (owner.name !== "Bun" || scopes.at(owner).lookup(owner.name) !== undefined) return;
      if (!["spawn", "spawnSync"].includes(propertyName(callee) ?? "")) return;
      const [options] = args;
      if (options?.type !== "ObjectExpression") return;
      const cmd = commandOption(options);
      if (!cmd) return;
      spawn.add(cmd);
      data.add(position(source.at(start)));
    },
    ArrayExpression({ elements }) {
      const objects = elements.filter((e) => e?.type === "ObjectExpression");
      if (objects.some((e) => fields(e).has("files"))) for (const e of objects) suites.add(e);
    },
    ObjectExpression(node) {
      const keys = fields(node);
      for (const p of node.properties) {
        if (
          p.type !== "Property" ||
          p.key.type !== "Identifier" ||
          p.value.type !== "ArrayExpression"
        )
          continue;
        if (!["command", "cmd"].includes(p.key.name)) continue;
        const at = position(source.at(p.value.start));
        if (spawn.has(p.value)) continue;
        if (suites.has(node) || (keys.has("id") && keys.has("job"))) commands.set(at, p.value);
        else data.add(at);
      }
    },
  }).visit(program);
  return { data, commands, scopes };
}

function position({ line, column }: Span) {
  return line + "/" + column;
}

function returnedSuite(fn: Fn, command: ArrayExpression) {
  const end = fn.body?.body.at(-1);
  if (end?.type !== "ReturnStatement") return false;
  const list = method({ value: end.argument, name: "map" });
  if (list?.type !== "Identifier") return false;
  const array = constants(fn).get(list.name);
  if (array?.type !== "ArrayExpression") return false;
  return array.elements.some(
    (e) =>
      e?.type === "ObjectExpression" &&
      e.properties.some((p) => p.type === "Property" && p.value === command),
  );
}

function selection(fn: Fn, command: ArrayExpression) {
  const [bin, spread] = command.elements;
  if (literal(bin) !== "actionlint" || command.elements.length !== 2) return;
  if (spread?.type !== "SpreadElement" || spread.argument.type !== "Identifier") return;
  const name = spread.argument.name;
  const init = constants(fn).get(name);
  if (init && init.end < command.start && returnedSuite(fn, command)) return name;
  return;
}

function* selections(program: Program, commands: Map<string, ArrayExpression>) {
  for (const item of program.body) {
    const exported = item.type === "ExportNamedDeclaration";
    const fn = exported ? item.declaration : item;
    if (fn?.type !== "FunctionDeclaration" || !fn.id) continue;
    for (const [key, command] of commands) {
      const list = selection(fn, command);
      if (list) yield { key, fn, name: fn.id.name, list, exported };
    }
  }
}

const suiteCommands = Effect.fnUntraced(function* (
  ctx: Context,
  syntax: ScopedProgram,
  result: Map<string, readonly string[]>,
) {
  const { source, program } = syntax;
  const plans = suitePlans(syntax, ctx.paths);
  for (const plan of plans) {
    if (!(yield* completeSource(ctx, source.path, program, plan.name, plan.exported))) return;
  }
  for (const { command, args } of plans) {
    const key = position(source.at(command.start));
    const prior = result.get(key);
    const argv = unwrap(args);
    if (!prior) result.set(key, argv);
    else result.set(key, [...prior, ...argv.filter((value) => value.startsWith("./"))]);
  }
});

const Overrides = Schema.Array(Schema.Tuple([Schema.String, Schema.Array(Schema.String)]));
const classify = Effect.fnUntraced(function* (ctx: Context, path: string) {
  const file = yield* ctx.parse(path);
  if (!file.value || !file.program || file.gaps.length) return [];
  const { data, commands, scopes } = sites(file.program, file.source);
  const result = new Map<string, readonly string[]>();
  for (const key of data) result.set(key, []);
  for (const { key, fn, name, list, exported } of selections(file.program, commands)) {
    const matches = workflowSelection(fn, list, ctx.paths);
    if (!matches) continue;
    if (yield* completeSource(ctx, path, file.program, name, exported))
      result.set(key, ["actionlint", ...matches]);
  }
  if (file.value.imports.some((i) => i.specifier === "node:assert"))
    yield* suiteCommands(ctx, { program: file.program, source: file.source, scopes }, result);
  return [...result];
});

export function executionCommands(ctx: Context): AutomationQueries["automationFacts"] {
  return memo(
    Effect.fnUntraced(function* (path: string) {
      const facts = yield* ctx.automationFacts(path);
      if (!facts.value?.commands.length) return facts;
      const compute = classify(ctx, path).pipe(Effect.mapError(graphError));
      const linked = ctx.parse.linked;
      const entries = yield* linked ? linked("commandSites", path, Overrides, compute) : compute;
      if (!entries.length) return facts;
      const overrides = new Map(entries);
      const commands = facts.value.commands.flatMap((cmd) => {
        const args = overrides.get(position(cmd.at));
        if (!args) return [cmd];
        return args.length ? [{ ...cmd, argv: [...args] }] : [];
      });
      const result = { ...facts, value: { ...facts.value, commands } };
      freeze(result);
      return result;
    }),
  );
}
