import { Schema } from "effect";
import {
  Visitor,
  type AssignmentExpression,
  type AssignmentTargetMaybeDefault,
  type Expression,
  type CallExpression,
  type IdentifierReference,
  type VisitorObject,
} from "oxc-parser";
import { lookup } from "./cache.ts";
import { type Span, type LifecycleSite, OperationProfile } from "./decode.ts";
import { callable, effectBody, effectName } from "./function-shapes.ts";
import { grouped, parseIssues } from "./issues.ts";
import type { ParseFile } from "./parse.ts";
import { propertyName } from "./references.ts";
import { syntaxScopes, type Scope } from "./scopes.ts";
import { unwrap } from "./typescript.ts";
import type { Syntax } from "./typescript-facts.ts";

export { OperationProfile };
export type LifecycleSite = typeof LifecycleSite.Type;
export type OperationProfile = typeof OperationProfile.Type;

const patterns: [LifecycleSite["kind"], RegExp][] = [
  ["acquire-release", /^acquire(?:Release|UseRelease|Disposable)$/u],
  ["scope", /^(?:scope|scoped|scopedWith|provideScope)$/u],
  ["fork", /^fork(?:Child|In|Scoped|Detach|Daemon|All)?$/u],
  ["retry", /^retry(?:OrElse)?$/u],
  [
    "catch",
    /^catch(?:All|Tag|Tags|Reason|Reasons|Defect|Cause|If|Filter|CauseIf|CauseFilter|NoSuchElement|Eager)?$/u,
  ],
  ["finalizer", /^(?:addFinalizer|ensuring|onExit|onExitIf|onExitFilter|onInterrupt|onError)$/u],
  ["timeout", /^timeout(?:Option|OrElse|Fail)?$/u],
];

type Id = Pick<IdentifierReference, "name">;
export function lexicalBindings({ scopes, program }: Syntax) {
  const names = new Map<Scope, Map<string, object>>();
  const constants = new Map<object, Expression>();
  const mutable = new Set<object>();
  function key(id: Id) {
    const scope = scopes.at(id).declaringScope(id.name) ?? scopes.root;
    return names.getOrInsertComputed(scope, () => new Map()).getOrInsert(id.name, {});
  }
  new Visitor({
    VariableDeclaration(node) {
      if (node.kind !== "const") return;
      for (const { id, init } of node.declarations) {
        if (id.type !== "Identifier" || !init) continue;
        const value = unwrap(init);
        const wrapper = value.type === "CallExpression" && effectBody(value, scopes.at(id));
        constants.set(key(id), wrapper && wrapper.name !== "gen" ? wrapper.body : value);
      }
    },
    AssignmentExpression({ left }) {
      if (left.type === "Identifier") mutable.add(key(left));
    },
  }).visit(program);

  function exported(name: string) {
    const binding = key({ name });
    if (mutable.has(binding)) return;
    const init = constants.get(binding);
    if (init) return resolve(init);
    return scopes.root.lookup(name)?.callable;
  }
  function resolve(value: Expression) {
    let expr = unwrap(value);
    const seen = new Set<object>();
    while (expr.type === "Identifier" && !seen.has(expr)) {
      const binding = key(expr);
      if (mutable.has(binding)) break;
      const init = constants.get(binding);
      if (!init) return scopes.at(expr).lookup(expr.name)?.callable ?? expr;
      seen.add(expr);
      expr = init;
    }
    return expr;
  }
  return { key, resolve, mutable, exported };
}

function initial(path: string, direct: OperationProfile["direct"]) {
  const { name, line, column, awaitsInBranches, delegatedYieldsInBranches } = direct;
  return {
    owner: name,
    generatorBody: false,
    location: { path, line, column },
    direct,
    nestedCallables: 0,
    inclusiveBranches: direct.branches,
    inclusiveAwaits: direct.awaits,
    inclusiveYields: direct.delegatedYields,
    conditionalSteps: awaitsInBranches + delegatedYieldsInBranches,
    maxDecisionDepth: direct.decisionDepth,
    lifecycle: new Array<LifecycleSite>(),
    privateHelpers: new Map<number, typeof Span.Type>(),
    transitions: new Array<string>(),
    writes: new Set<object>(),
  };
}
type Profile = ReturnType<typeof initial>;

function merge(parent: Profile, child: Profile) {
  parent.nestedCallables += child.nestedCallables + 1;
  parent.inclusiveBranches += child.inclusiveBranches;
  parent.inclusiveAwaits += child.inclusiveAwaits;
  parent.inclusiveYields += child.inclusiveYields;
  parent.conditionalSteps += child.conditionalSteps;
  parent.maxDecisionDepth = Math.max(parent.maxDecisionDepth, child.maxDecisionDepth);
  parent.lifecycle.push(...child.lifecycle);
  parent.transitions.push(...child.transitions);
  for (const binding of child.writes) parent.writes.add(binding);
  for (const [key, at] of child.privateHelpers) parent.privateHelpers.set(key, at);
}

function root(expr: Expression) {
  let id = unwrap(expr);
  while (id.type === "MemberExpression") id = unwrap(id.object);
  return id;
}

function writes(record: (id: IdentifierReference) => void): VisitorObject {
  function target(item: AssignmentTargetMaybeDefault) {
    write(item.type === "AssignmentPattern" ? item.left : item);
  }
  function write(left: AssignmentExpression["left"]): void {
    if (left.type === "ArrayPattern") {
      for (const item of left.elements) {
        if (item) target(item.type === "RestElement" ? item.argument : item);
      }
    } else if (left.type === "ObjectPattern") {
      for (const prop of left.properties) {
        target(prop.type === "RestElement" ? prop.argument : prop.value);
      }
    } else {
      const id = root(left);
      if (id.type === "Identifier") record(id);
    }
  }
  return {
    AssignmentExpression: (node) => write(node.left),
    UpdateExpression: (node) => write(node.argument),
    ForOfStatement(node) {
      if (node.left.type !== "VariableDeclaration") write(node.left);
    },
    ForInStatement(node) {
      if (node.left.type !== "VariableDeclaration") write(node.left);
    },
  };
}

function transitions(current: () => Profile | undefined): VisitorObject {
  function note(expr: Expression) {
    const value = unwrap(expr);
    if (value.type === "Identifier") current()?.transitions.push(value.name);
    if (value.type === "MemberExpression") {
      const name = propertyName(value);
      if (name) current()?.transitions.push(name);
    }
  }
  return {
    SwitchStatement: (node) => note(node.discriminant),
    BinaryExpression({ left, right, operator }) {
      if (!/^[!=]==?$/u.test(operator)) return;
      if (left.type === "Literal") note(right);
      if (right.type === "Literal") note(left);
    },
  };
}

function scopeReads(syntax: Syntax, current: () => Profile | undefined): VisitorObject {
  return {
    YieldExpression({ delegate, argument }) {
      if (!delegate || !argument) return;
      const scope = syntax.scopes.at(root(argument));
      if (effectName(argument, scope) === "scope")
        current()?.lifecycle.push({ kind: "scope", location: syntax.source.at(argument.start) });
    },
  };
}

function operations(syntax: Syntax, profiles: Profile[]) {
  const { program, scopes } = syntax;
  const { key, resolve } = lexicalBindings(syntax);
  const owners = new Map<object, string>();
  const generators = new WeakSet<object>();
  const stack: { profile: Profile; scope: Scope }[] = [];
  const current = () => stack.at(-1)?.profile;
  let next = 0;
  function enter(fn: object) {
    const profile = profiles[next++];
    if (!profile) return;
    profile.owner = owners.get(fn) ?? profile.owner;
    profile.generatorBody = profile.direct.parent !== null && generators.has(fn);
    stack.push({ profile, scope: scopes.at(fn) });
  }
  const exit = () => {
    stack.pop();
  };
  function captured(id: IdentifierReference) {
    const frame = stack.at(-1);
    const scope = scopes.at(id).declaringScope(id.name);
    if (!scope || !frame) return;
    for (let outer = frame.scope.parent; outer; outer = outer.parent)
      if (outer === scope) frame.profile.writes.add(key(id));
  }
  new Visitor({
    ...writes(captured),
    ...transitions(current),
    ...scopeReads(syntax, current),
    FunctionDeclaration: enter,
    FunctionExpression: enter,
    ArrowFunctionExpression: enter,
    "FunctionDeclaration:exit": exit,
    "FunctionExpression:exit": exit,
    "ArrowFunctionExpression:exit": exit,
    VariableDeclarator({ id, init }) {
      if (id.type === "Identifier" && init) owners.set(unwrap(init), id.name);
    },
    CallExpression(node) {
      const callee = resolve(node.callee);
      const scope = scopes.at(root(callee.type === "CallExpression" ? callee.callee : callee));
      const wrapper = effectBody(node, scope);
      const owner = owners.get(node) ?? current()?.owner;
      if (wrapper && owner) owners.set(wrapper.body, owner);
      if (wrapper?.name === "gen" && !owners.has(node)) generators.add(wrapper.body);
      const profile = current();
      if (profile) call(syntax, profile, node, callee, scope);
    },
  }).visit(program);
}

function call(
  syntax: Syntax,
  profile: Profile,
  node: CallExpression,
  callee: Expression,
  scope: Scope,
) {
  const { source, scopes } = syntax;
  const name = effectName(callee, scope);
  const kind = name && patterns.find(([, pattern]) => pattern.test(name))?.[0];
  if (kind) profile.lifecycle.push({ kind, location: source.at(node.start) });
  if (!callable(callee)) return;
  if (scopes.at(callee).parent !== scopes.root) return;
  const location = source.at(callee.start);
  const symbol = source.symbols.find(
    (s) => s.line === location.line && s.column === location.column,
  );
  if (symbol && !symbol.exported) profile.privateHelpers.set(callee.start, location);
}

export function lifecycleQuery(parse: ParseFile) {
  return lookup(
    "lifecycle",
    Schema.Array(OperationProfile),
    function* (path) {
      const parsed = yield* parse(path);
      const coverage = grouped(parseIssues(path, parsed.gaps));
      if (!parsed.value || !parsed.program) return { value: [], ...coverage };
      const { program, source } = parsed;
      const profiles = parsed.value.complexity.map((score) => initial(path, score));
      operations({ program, source, scopes: syntaxScopes(program) }, profiles);
      for (const child of profiles.toReversed()) {
        const index = child.direct.parent;
        const parent = index === null ? undefined : profiles[index];
        if (parent) merge(parent, child);
      }
      const value = profiles.map(({ writes, privateHelpers, ...profile }) => ({
        ...profile,
        lifecycle: profile.lifecycle.sort(
          (a, b) => a.location.line - b.location.line || a.location.column - b.location.column,
        ),
        sharedMutableBindings: writes.size,
        privateHelpers: [...privateHelpers.values()].filter(
          (at) => at.line !== profile.location.line || at.column !== profile.location.column,
        ),
      }));
      return { value, ...coverage };
    },
    parse.local,
  );
}
