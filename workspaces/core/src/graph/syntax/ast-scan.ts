import type * as Oxc from "oxc-parser";
import { Visitor } from "oxc-parser";

const MUTATORS = new Set([
  "set",
  "add",
  "delete",
  "clear",
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
]);

const PURE_LEAVES = new Set([
  "Literal",
  "Identifier",
  "PrivateIdentifier",
  "ArrowFunctionExpression",
  "FunctionExpression",
  "ThisExpression",
]);

function unwrapNode(node: Oxc.Node): Oxc.Expression | null {
  switch (node.type) {
    case "ParenthesizedExpression":
    case "ChainExpression":
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion":
      return node.expression;
    default:
      return null;
  }
}

export type ScanTarget = { readonly refs: Set<string>; readonly writes?: Set<string> };
export type SpanSlot = {
  readonly start: number;
  readonly end: number;
  readonly targets: ScanTarget[];
};

function replacer(key: string, value: unknown) {
  if (key === "start" || key === "end") return undefined;
  if (typeof value === "bigint") return value.toString() + "n";
  return value;
}

export function stripSpans(node: unknown) {
  return JSON.stringify(node, replacer);
}

export function directiveComments(path: string, comments: readonly Oxc.Comment[]) {
  const js = /\.[cm]?jsx?$/u.test(path);
  const out: (readonly [string, string])[] = [];
  for (const c of comments) {
    const triple = c.type === "Line" && /^\s*\/\s*<reference\b/iu.test(c.value);
    const pragma =
      /@(?:ts-(?:ignore|expect-error|nocheck|check)|jsx(?:ImportSource|Frag|Runtime)?)\b/u.test(
        c.value,
      );
    const jsdoc = js && c.type === "Block" && c.value.startsWith("*");
    if (triple || pragma || jsdoc) out.push([c.type, c.value]);
  }
  return out;
}

export function isGlobalScript(path: string, program: Oxc.Program) {
  if (!program.body.length || /\.[cm][jt]s$/u.test(path)) return false;
  const external = program.body.some(
    (n) =>
      n.type === "ImportDeclaration" ||
      n.type === "TSImportEqualsDeclaration" ||
      n.type === "TSExportAssignment" ||
      n.type.startsWith("Export"),
  );
  if (external) return false;
  if (!path.endsWith(".d.ts")) return true;
  return program.body.some((n) => n.type !== "TSModuleDeclaration" || n.id.type !== "Literal");
}

function rootId(node: Oxc.Node | null | undefined): string | null {
  let cur = node;
  while (cur) {
    if (cur.type === "Identifier") return cur.name;
    cur = cur.type === "MemberExpression" ? cur.object : unwrapNode(cur);
  }
  return null;
}

function writeTargets(target: Oxc.Node, out: Set<string>) {
  const id = rootId(target);
  if (id) return void out.add(id);
  if (target.type === "ArrayPattern") {
    for (const el of target.elements) if (el) writeTargets(el, out);
  } else if (target.type === "ObjectPattern") {
    for (const p of target.properties)
      writeTargets(p.type === "Property" ? p.value : p.argument, out);
  } else if (target.type === "AssignmentPattern") writeTargets(target.left, out);
  else if (target.type === "RestElement") writeTargets(target.argument, out);
}

function isPureContainer(node: Oxc.Expression): boolean {
  if (node.type === "TemplateLiteral") return node.expressions.every(isPureExpr);
  if (node.type === "ArrayExpression")
    return node.elements.every((el) => !el || (el.type !== "SpreadElement" && isPureExpr(el)));
  if (node.type === "ObjectExpression")
    return node.properties.every(
      (p) => p.type === "Property" && (!p.computed || isPureExpr(p.key)) && isPureExpr(p.value),
    );
  if (node.type === "ClassExpression")
    return !node.decorators.length && !node.body.body.some((m) => m.type === "StaticBlock");
  return false;
}

function isPureOperator(node: Oxc.Expression): boolean {
  if (node.type === "UnaryExpression")
    return node.operator !== "delete" && isPureExpr(node.argument);
  if (node.type === "BinaryExpression" || node.type === "LogicalExpression")
    return isPureExpr(node.left) && isPureExpr(node.right);
  if (node.type === "ConditionalExpression")
    return isPureExpr(node.test) && isPureExpr(node.consequent) && isPureExpr(node.alternate);
  return isPureContainer(node);
}

export function isPureExpr(
  node: Oxc.Expression | Oxc.PrivateIdentifier | null | undefined,
): boolean {
  if (!node || PURE_LEAVES.has(node.type) || node.type === "PrivateIdentifier") return true;
  const inner = unwrapNode(node);
  return inner ? isPureExpr(inner) : isPureOperator(node);
}

function findSlot(slots: readonly SpanSlot[], pos: number): SpanSlot | undefined {
  let lo = 0,
    hi = slots.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const slot = slots[mid];
    if (!slot) return undefined;
    if (pos < slot.start) hi = mid - 1;
    else if (pos >= slot.end) lo = mid + 1;
    else return slot;
  }
  return undefined;
}

function isStaticMutator(obj: string | null, method: string) {
  return (
    (obj === "Object" && /^(?:assign|defineProperty|setPrototypeOf)$/u.test(method)) ||
    (obj === "Reflect" && /^(?:set|deleteProperty)$/u.test(method))
  );
}

function mutatorTarget(node: Oxc.CallExpression): string | null {
  const callee = node.callee;
  if (
    callee.type !== "MemberExpression" ||
    callee.computed ||
    callee.property.type !== "Identifier"
  )
    return null;
  const method = callee.property.name;
  if (MUTATORS.has(method)) return rootId(callee.object);
  const first = isStaticMutator(rootId(callee.object), method) ? node.arguments[0] : undefined;
  return first && first.type !== "SpreadElement" ? rootId(first) : null;
}

function recordMutator(node: Oxc.CallExpression, targets: readonly ScanTarget[]) {
  const id = mutatorTarget(node);
  if (id) for (const t of targets) t.writes?.add(id);
}

export function directConstants(body: readonly Oxc.Statement[]) {
  const result = new Map<string, Oxc.Expression>();
  for (const node of body) {
    if (node.type !== "VariableDeclaration" || node.kind !== "const") continue;
    for (const { id, init } of node.declarations)
      if (id.type === "Identifier" && init) result.set(id.name, init);
  }
  return result;
}

function ignoreKey(ignore: WeakSet<object>) {
  return (node: { key: object; computed?: boolean }) => {
    if (!node.computed) ignore.add(node.key);
  };
}

export function ignoreBindingsAndKeys(ignore: WeakSet<object>): Oxc.VisitorObject {
  const key = ignoreKey(ignore);
  return {
    ImportDeclaration(n) {
      for (const s of n.specifiers) {
        ignore.add(s.local);
        if (s.type === "ImportSpecifier") ignore.add(s.imported);
      }
    },
    Property: key,
    MethodDefinition: key,
    TSPropertySignature: key,
  };
}

export function ignoreSyntaxNames(ignore: WeakSet<object>): Oxc.VisitorObject {
  const key = ignoreKey(ignore);
  return {
    ...ignoreBindingsAndKeys(ignore),
    ExportSpecifier(n) {
      ignore.add(n.local);
      ignore.add(n.exported);
    },
    PropertyDefinition: key,
    TSMethodSignature: key,
    JSXAttribute: (n) => void ignore.add(n.name),
  };
}

function ignoreVisitor(ignore: WeakSet<object>): Oxc.VisitorObject {
  return {
    ...ignoreSyntaxNames(ignore),
    MemberExpression: (n) => {
      if (!n.computed) ignore.add(n.property);
    },
    TSQualifiedName: (n) => void ignore.add(n.right),
    JSXMemberExpression: (n) => void ignore.add(n.property),
  };
}

export function scanProgram(program: Oxc.Program, slots: readonly SpanSlot[]) {
  const ignore = new WeakSet<object>();
  const typeImports: { readonly specifier: string; readonly imported: string }[] = [];
  let hasEval = false;
  const onId = (n: { name: string; start: number }) => {
    if (ignore.has(n)) return;
    if (n.name === "eval") hasEval = true;
    for (const t of findSlot(slots, n.start)?.targets ?? []) t.refs.add(n.name);
  };
  const onWrite = (pos: number, node: Oxc.Node) => {
    for (const t of findSlot(slots, pos)?.targets ?? []) if (t.writes) writeTargets(node, t.writes);
  };
  new Visitor({
    ...ignoreVisitor(ignore),
    Identifier: onId,
    JSXIdentifier: onId,
    AssignmentExpression: (n) => onWrite(n.start, n.left),
    UpdateExpression: (n) => onWrite(n.start, n.argument),
    UnaryExpression: (n) => {
      if (n.operator === "delete") onWrite(n.start, n.argument);
    },
    CallExpression: (n) => {
      const slot = findSlot(slots, n.start);
      if (slot) recordMutator(n, slot.targets);
    },
    TSImportType(n) {
      let q = n.qualifier;
      while (q?.type === "TSQualifiedName") q = q.left;
      const imported = q?.type === "Identifier" ? q.name : "*";
      typeImports.push({ specifier: n.source.value, imported });
    },
  }).visit(program);
  return { typeImports, hasEval };
}
