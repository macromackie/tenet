import { Schema } from "effect";
import type * as Oxc from "oxc-parser";
import { Visitor } from "oxc-parser";
import { lookup } from "../resolution/parse-cache.ts";
import type { Span } from "../syntax/file-schema.ts";
import { type LifecycleSite, OperationProfile } from "../syntax/typescript-schema.ts";
import { callable, effectBody, effectName } from "./function-shapes.ts";
import { grouped, parseIssues } from "../syntax/errors.ts";
import type { ParseFile } from "../resolution/parser.ts";
import { propertyName } from "../syntax/expression-references.ts";
import { syntaxScopes, type ScopedProgram } from "../syntax/scope-visitor.ts";
import type { Scope } from "../syntax/scopes.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";
import { lexicalBindings } from "./lexical-bindings.ts";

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

function root(expr: Oxc.Expression) {
  let id = unwrap(expr);
  while (id.type === "MemberExpression") id = unwrap(id.object);
  return id;
}

function writes(record: (id: Oxc.IdentifierReference) => void): Oxc.VisitorObject {
  function target(item: Oxc.AssignmentTargetMaybeDefault) {
    write(item.type === "AssignmentPattern" ? item.left : item);
  }
  function write(left: Oxc.AssignmentExpression["left"]): void {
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

function transitions(current: () => Profile | undefined): Oxc.VisitorObject {
  function note(expr: Oxc.Expression) {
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

function scopeReads(syntax: ScopedProgram, current: () => Profile | undefined): Oxc.VisitorObject {
  return {
    YieldExpression({ delegate, argument }) {
      if (!delegate || !argument) return;
      const scope = syntax.scopes.at(root(argument));
      if (effectName(argument, scope) === "scope")
        current()?.lifecycle.push({ kind: "scope", location: syntax.source.at(argument.start) });
    },
  };
}

function operations(syntax: ScopedProgram, profiles: Profile[]) {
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
  function captured(id: Oxc.IdentifierReference) {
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
  syntax: ScopedProgram,
  profile: Profile,
  node: Oxc.CallExpression,
  callee: Oxc.Expression,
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
      const coverage = grouped(parseIssues({ path, gaps: parsed.gaps }));
      if (!parsed.value || !parsed.program) return { value: [], ...coverage };
      const { program, source } = parsed;
      const profiles = parsed.value.complexity.map((score) => initial(path, score));
      operations({ program, source, scopes: syntaxScopes(program) }, profiles);
      for (const child of profiles.toReversed()) {
        const index = child.direct.parent;
        const parent = index === null ? undefined : profiles[index];
        if (parent) merge(parent, child);
      }
      const value = profiles.map((profile): OperationProfile => ({
        owner: profile.owner,
        generatorBody: profile.generatorBody,
        location: profile.location,
        direct: profile.direct,
        nestedCallables: profile.nestedCallables,
        inclusiveBranches: profile.inclusiveBranches,
        inclusiveAwaits: profile.inclusiveAwaits,
        inclusiveYields: profile.inclusiveYields,
        conditionalSteps: profile.conditionalSteps,
        maxDecisionDepth: profile.maxDecisionDepth,
        lifecycle: profile.lifecycle.sort(
          (a, b) => a.location.line - b.location.line || a.location.column - b.location.column,
        ),
        transitions: profile.transitions,
        sharedMutableBindings: profile.writes.size,
        privateHelpers: [...profile.privateHelpers.values()].filter(
          (at) => at.line !== profile.location.line || at.column !== profile.location.column,
        ),
      }));
      return { value, ...coverage };
    },
    parse.local,
  );
}
