import type { Binding } from "../syntax/scopes.ts";
import { Clock, Effect, Schema } from "effect";
import {
  Visitor,
  type Expression,
  type Program,
  type MemberExpression,
  type VisitorObject,
} from "oxc-parser";
import { ignoreBindingsAndKeys } from "../syntax/ast-scan.ts";
import { lookup } from "../resolution/parse-cache.ts";
import { propertyName } from "../syntax/expression-references.ts";
import { syntaxScopes } from "../syntax/scope-visitor.ts";
import type { ParseFile } from "../resolution/parser.ts";
import type { Snapshot } from "../../snapshot/index.ts";
import { sources } from "../syntax/source.ts";
import { classify } from "./primitive-kinds.ts";

const modules =
  /^(?:node:)?(?:child_process|bun|bun:sqlite|sqlite3?|better-sqlite3|pg|mysql2?|postgres|knex)$/u;
const globals = /^(?:Bun|global|window|globalThis|child_process|Function|eval|sql|postgres)$/u;

type Flow = {
  scopes: ReturnType<typeof syntaxScopes>;
  called: WeakSet<object>;
  safe: WeakSet<object>;
  escapes: boolean;
};

function rootUse({ node, flow, name }: { node: MemberExpression; flow: Flow; name: string }) {
  const root = node.object;
  if (root.type !== "Identifier") return;
  const ref = flow.scopes.at(root).lookup(root.name);
  if (flow.called.has(node) && directMember({ ref, name })) flow.safe.add(root);
  if (ref !== undefined) return;
  globalRoot({ root, flow, name, node });
}
function directMember({ ref, name }: { ref: Binding | null | undefined; name: string }) {
  if (ref?.specifier === "bun:sqlite") return ref.name === "Database" && name === "deserialize";
  if (!ref?.specifier || !/^(?:node:)?child_process$/u.test(ref.specifier)) return false;
  return /^(?:spawn(?:Sync)?|exec(?:File)?(?:Sync)?|fork)$/u.test(name);
}

type Root = {
  root: import("oxc-parser").IdentifierReference;
  flow: Flow;
  name: string;
  node: MemberExpression;
};
function globalRoot({ root, flow, name, node }: Root) {
  if (root.name === "Function" && name === "prototype") flow.safe.add(root);
  if (root.name === "Bun" && safeBun({ name, called: flow.called.has(node) })) flow.safe.add(root);
}

function safeBun({ name, called }: { name: string; called: boolean }) {
  return !/^(?:spawn(?:Sync)?|SQL|sql)$/u.test(name) || called;
}

function references(flow: Flow): VisitorObject {
  const { safe, called, scopes } = flow;
  return {
    MemberExpression(node) {
      if (!node.computed) safe.add(node.property);
      const name = propertyName(node);
      if (!name) return;
      if (
        !called.has(node) &&
        (name === "exec" ||
          name === "unsafe" ||
          name === "raw" ||
          classify({ target: name, language: "typescript", origin: "local" }) === "raw-sql")
      )
        flow.escapes = true;
      rootUse({ node, flow, name });
    },
    Identifier(node) {
      if (safe.has(node)) return;
      const ref = scopes.at(node).lookup(node.name);
      if (ref?.typeOnly) return;
      if (ref === undefined && node.name === "require") flow.escapes = true;
      if (called.has(node)) return;
      if (primitiveName({ ref, name: node.name })) flow.escapes = true;
    },
  };
}

export function primitiveName({ ref, name }: { ref: Binding | null | undefined; name: string }) {
  if (ref === undefined) return globals.test(name);
  return !!ref?.specifier && modules.test(ref.specifier);
}
function nonValues(safe: WeakSet<object>): VisitorObject {
  return {
    ...ignoreBindingsAndKeys(safe),
    TSFunctionType(node) {
      for (const param of node.params) safe.add(param);
    },
    TSTypeReference(node) {
      safe.add(node.typeName);
    },
    TSQualifiedName(node) {
      safe.add(node.left);
      safe.add(node.right);
    },
    TSTypeQuery(node) {
      safe.add(node.exprName);
    },
  };
}

// A direct invocation is recorded by the ordinary operation visitor. A primitive
// used as a value can travel through an arbitrary table, argument or export.
export function closed(program: Program) {
  const scopes = syntaxScopes(program);
  const called = new WeakSet<object>();
  const safe = new WeakSet<object>();
  const flow: Flow = { scopes, called, safe, escapes: false };
  function call(node: { callee: Expression }) {
    called.add(node.callee);
  }
  new Visitor({
    CallExpression: call,
    NewExpression: call,
    TaggedTemplateExpression(node) {
      called.add(node.tag);
    },
    ...references(flow),
    ...nonValues(safe),
    ExportNamedDeclaration(node) {
      if (node.source && modules.test(node.source.value)) flow.escapes = true;
    },
    ExportAllDeclaration(node) {
      if (modules.test(node.source.value)) flow.escapes = true;
    },
    ImportExpression(node) {
      if (node.source.type !== "Literal" || modules.test(String(node.source.value)))
        flow.escapes = true;
    },
  }).visit(program);
  return !flow.escapes;
}

type Project = {
  view: Snapshot;
  parse: ParseFile;
  linked: import("../resolution/file-queries.ts").FileQueries["linked"];
};

// A parser belongs to one snapshot. The query gate and the dispatch scan share its proof.
const eligible = new WeakMap<ParseFile, ReadonlySet<string>>();
export function closedFor(parse: ParseFile, path: string) {
  return eligible.get(parse)?.has(path) === true;
}

function connect(
  adjacent: Map<string, Set<string>>,
  file: import("../syntax/file-schema.ts").FileFacts,
) {
  const targets = adjacent.getOrInsertComputed(file.path, () => new Set());
  for (const edge of file.imports) {
    if (!edge.to || edge.erased) continue;
    targets.add(edge.to);
    adjacent.getOrInsertComputed(edge.to, () => new Set()).add(file.path);
  }
}

function isolated(adjacent: Map<string, Set<string>>, excluded: Set<string>) {
  // Values can escape through both imported arguments and returned bindings.
  for (const path of excluded)
    for (const neighbor of adjacent.get(path) ?? []) excluded.add(neighbor);
  return new Set(adjacent.keys()).difference(excluded);
}

export const primitiveScope = Effect.fnUntraced(function* ({ view, parse, linked }: Project) {
  const inspect = lookup(
    "primitiveFlow",
    Schema.Boolean,
    function* (path) {
      const file = yield* parse(path);
      const value = !!file.value && !!file.program && !file.gaps.length && closed(file.program);
      return { value, gaps: [] };
    },
    parse.local,
  );
  return yield* Effect.cached(
    Effect.gen(function* () {
      const excluded = new Set<string>();
      const adjacent = new Map<string, Set<string>>();
      let nextYield = (yield* Clock.currentTimeMillis) + 20;
      for (const path of sources(view)) {
        if ((yield* Clock.currentTimeMillis) >= nextYield) {
          yield* Effect.sleep(0);
          nextYield = (yield* Clock.currentTimeMillis) + 20;
        }
        if (!/\.[cm]?[jt]sx?$/u.test(path)) continue;
        const result = yield* linked(path);
        if (!result.value || result.gaps.length || !(yield* inspect(path)).value)
          excluded.add(path);
        if (result.value) connect(adjacent, result.value);
      }
      const safe = isolated(adjacent, excluded);
      eligible.set(parse, safe);
      return safe.size > 0;
    }),
  );
});
