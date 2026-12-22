import {
  Visitor,
  type CallExpression,
  type Class,
  type Expression,
  type Program,
} from "oxc-parser";
import { declarations, ignoredNames } from "./module-usage.ts";
import type { ImportEdge } from "../syntax/file-schema.ts";
import { reference, propertyName } from "../syntax/expression-references.ts";
import { syntaxScopes } from "../syntax/scope-visitor.ts";
import type { Scope } from "../syntax/scopes.ts";
import type { Source } from "../syntax/source.ts";

type Body = { name: string; start: number; end: number; uses: Set<string> };
export type Module = {
  bodies: Body[];
  eager: Set<string>;
  imports: Map<string, { path: string; name: string }>;
  exports: Map<string, { path: string | null; name: string }[]>;
  targets: Set<string>;
  starts: readonly number[];
};
type Input = { program: Program; source: Source };

type Init = { expr: Expression; root: Scope };
function wrapper({ expr, root }: Init & { expr: CallExpression }) {
  const callee = expr.callee.type === "CallExpression" ? expr.callee.callee : expr.callee;
  const binding = reference(callee, root)?.binding;
  if (binding?.specifier === "effect") return binding.name;
  return;
}

function callback(expr: Expression | undefined) {
  return expr?.type === "FunctionExpression" || expr?.type === "ArrowFunctionExpression"
    ? expr
    : undefined;
}

function delayed({ expr, root }: Init): ReturnType<typeof callback> {
  if (expr.type !== "CallExpression") return callback(expr);
  const name = wrapper({ expr, root });
  if (name === "Layer.effect") {
    const value = expr.arguments[1];
    if (value?.type === "CallExpression") return delayed({ expr: value, root });
  }
  if (!name || !/^Effect\.(?:fn|fnUntraced|gen)$/u.test(name)) return;
  const [fn] = expr.arguments;
  if (fn?.type !== "SpreadElement") return callback(fn);
  return;
}

function methods(decl: Class) {
  const bodies: Body[] = [];
  if (!decl.id || decl.decorators.length || decl.superClass) return bodies;
  for (const item of decl.body.body) {
    if (item.type !== "MethodDefinition" || item.static || item.computed || item.decorators.length)
      return [];
    const { start, end } = item.value;
    bodies.push({ name: decl.id.name, start, end, uses: new Set() });
  }
  return bodies;
}
function attachment({ expr, root }: Init) {
  if (expr.type !== "CallExpression") return;
  if (
    reference(expr.callee, root)?.callee !== "Object.assign" ||
    root.lookup("Object") !== undefined
  )
    return;
  return attachedObject(expr);
}
function attachedObject(expr: CallExpression) {
  if (expr.arguments.length !== 2) return;
  const [target, source] = expr.arguments;
  if (target?.type !== "Identifier" || source?.type !== "ObjectExpression") return;
  if (source.properties.every((p) => p.type === "Property" && p.shorthand))
    return { target: target.name };
  return;
}

// Object.assign mutates its target. An attachment to a locally constructed
// function is observable through either name, even when only one is exported.
type Variables = { decl: import("oxc-parser").VariableDeclaration; root: Scope; bodies: Body[] };
function variables({ decl, root, bodies }: Variables) {
  for (const { id, init } of decl.declarations) {
    if (id.type !== "Identifier" || !init) continue;
    const fn = delayed({ expr: init, root });
    if (fn) {
      bodies.push({ name: id.name, start: fn.start, end: fn.end, uses: new Set() });
      continue;
    }
    const assign = attachment({ expr: init, root });
    if (!assign) continue;
    const original = bodies.find((body) => body.name === assign.target);
    if (!original) continue;
    original.uses.add(id.name);
    bodies.push({ name: id.name, start: init.start, end: init.end, uses: new Set() });
  }
}

function declarationsOf(program: Program) {
  const { root } = syntaxScopes(program);
  const bodies: Body[] = [];
  for (const node of program.body) {
    const decl = node.type === "ExportNamedDeclaration" ? node.declaration : node;
    if (!decl) continue;
    if (decl.type === "FunctionDeclaration" && decl.id && decl.body)
      bodies.push({ name: decl.id.name, start: decl.start, end: decl.end, uses: new Set() });
    if (decl.type === "ClassDeclaration") bodies.push(...methods(decl));
    if (decl.type === "VariableDeclaration" && decl.kind === "const")
      variables({ decl, root, bodies });
  }
  return bodies;
}

function references(program: Program) {
  const scopes = syntaxScopes(program);
  const bodies = declarationsOf(program);
  const eager = new Set<string>();
  const ignore = new WeakSet<object>();
  function use({ node, name }: { node: { name: string; start: number }; name: string }) {
    if (ignore.has(node) || scopes.at(node).declaringScope(node.name) !== scopes.root) return;
    const owner = bodies.find((b) => b.start <= node.start && node.start < b.end);
    (owner?.uses ?? eager).add(name);
  }
  new Visitor({
    ...ignoredNames(ignore),
    VariableDeclarator(node) {
      ignore.add(node.id);
    },
    MemberExpression(node) {
      if (!node.computed) ignore.add(node.property);
      const { object } = node;
      const key = propertyName(node);
      if (object.type === "Identifier" && key && scopes.root.lookup(object.name)?.name === "*") {
        use({ node: object, name: object.name + "." + key });
        ignore.add(object);
      }
    },
    TSTypeQuery(node) {
      ignore.add(node.exprName);
    },
    TSTypeReference(node) {
      ignore.add(node.typeName);
    },
    TSQualifiedName(node) {
      ignore.add(node.left);
      ignore.add(node.right);
    },
    Identifier(node) {
      use({ node, name: node.name });
    },
    JSXIdentifier(node) {
      use({ node, name: node.name });
    },
  }).visit(program);
  return { bodies, eager };
}

function resolve(edges: readonly ImportEdge[]) {
  const links = new Map<string, string>();
  const targets = new Set<string>();
  for (const edge of edges) {
    if (!edge.to || edge.typeOnly || edge.usage !== "runtime") continue;
    links.set(edge.specifier, edge.to);
    if (edge.kind === "dynamic" || edge.kind === "require") targets.add(edge.to);
  }
  return { links, targets };
}
export function analyze({
  program,
  source,
  edges,
}: Input & { edges: readonly ImportEdge[] }): Module {
  const module = declarations(program, source);
  const { links, targets } = resolve(edges);
  const imports: Module["imports"] = new Map();
  for (const [local, item] of module.imports) {
    const path = links.get(item.specifier);
    if (path && !item.typeOnly) imports.set(local, { path, name: item.imported });
  }
  const exports: Module["exports"] = new Map();
  for (const item of module.exports) {
    if (item.typeOnly) continue;
    const path = item.specifier ? links.get(item.specifier) : null;
    if (path === undefined) continue;
    exports
      .getOrInsertComputed(item.name, () => [])
      .push({ path, name: item.imported ?? item.local });
  }
  return { imports, exports, targets, starts: source.starts, ...references(program) };
}

type Entry = { path: string; name: string; external: boolean };
// A runtime import always evaluates the module. Its unused functions stay
// dormant unless a live binding reads them, including as callback values.
export function reach({ modules, path }: { modules: Map<string, Module>; path: string }) {
  const queue: Entry[] = [];
  const seen = new Map<string, Set<string>>();
  function add(item: Entry) {
    const keys = seen.getOrInsertComputed(item.path, () => new Set());
    const key = (item.external ? "export " : "") + item.name;
    if (keys.has(key)) return;
    keys.add(key);
    queue.push(item);
  }
  roots({ modules, path, add });
  for (const item of queue) {
    follow({ modules, item, add });
  }
  return seen;
}
type Edges = { modules: Map<string, Module>; add: (item: Entry) => void };
function roots({ modules, path, add }: Edges & { path: string }) {
  for (const [file, module] of modules) {
    for (const name of module.eager) add({ path: file, name, external: false });
    for (const target of module.targets) add({ path: target, name: "*", external: true });
    if (file === path) {
      add({ path: file, name: "*", external: true });
      for (const body of module.bodies) add({ path: file, name: body.name, external: false });
    }
  }
}
function follow({ modules, item, add }: Edges & { item: Entry }) {
  const { path, name } = item;
  const module = modules.get(path);
  if (!module) return;
  if (item.external) return forward({ module, path, name, add });
  useLocal({ module, name, path, add });
}
type LocalEdge = { module: Module; name: string; path: string; add: Edges["add"] };
function forward({ module, name, path, add }: LocalEdge) {
  const groups =
    name === "*" ? module.exports.values() : [module.exports.get(name), module.exports.get("*")];
  for (const group of groups)
    for (const entry of group ?? [])
      add({ path: entry.path ?? path, name: entry.name, external: entry.path !== null });
}
function useLocal({ module, name, path, add }: LocalEdge) {
  const separator = name.indexOf(".");
  const edge = module.imports.get(separator === -1 ? name : name.slice(0, separator));
  if (edge)
    add({
      path: edge.path,
      name: separator === -1 ? edge.name : name.slice(separator + 1),
      external: true,
    });
  for (const body of module.bodies)
    if (body.name === name) for (const use of body.uses) add({ path, name: use, external: false });
}
