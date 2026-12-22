import { Schema as S } from "effect";
import { Span } from "../syntax/file-schema.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import { Visitor, type CallExpression, type Expression, type Statement } from "oxc-parser";
import { fingerprint } from "../../snapshot/index.ts";
import { binding, runnerBindings } from "./test-selection.ts";
import { Source } from "../syntax/source.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";

const Assertion = S.Struct({
  at: Span,
  matcher: S.String,
  actual: S.String,
  identity: S.String,
  precision: S.NullOr(S.Number),
  snapshot: S.Boolean,
});
export const Test = S.Struct({
  at: Span,
  name: S.String,
  suite: S.Boolean,
  control: S.NullOr(S.String),
  assertions: S.mutable(S.Array(Assertion)),
  violations: S.mutable(S.Array(S.Struct({ at: Span, reason: S.String }))),
  retry: S.Number,
});

export type TestFact = { -readonly [K in keyof typeof Test.Type]: (typeof Test.Type)[K] };
type Scopes = ReturnType<typeof runnerBindings>;
type Argument = CallExpression["arguments"][number];
function literal(arg?: Argument) {
  if (arg?.type !== "Literal" || (typeof arg.value === "object" && arg.value !== null))
    return undefined;
  return arg.value;
}

function dynamic(name: string, src: Source, start: number) {
  if (restricted(name)) src.gap(start, "Dynamic runner option");
}
function restricted(name: string) {
  return name === "skip" || name === "only";
}
function options(args: Argument[], source: Source) {
  let retry = 0,
    control = null;
  for (const arg of args) {
    if (arg.type !== "ObjectExpression") continue;
    for (const p of arg.properties) {
      if (p.type !== "Property") continue;
      const name = p.key.type === "Identifier" ? p.key.name : "";

      if (p.value.type !== "Literal") {
        dynamic(name, source, p.start);
        continue;
      }
      if (p.value.value && restricted(name)) control = name;
      if (/^retr(?:y|ies)$/u.test(name)) retry = Number(p.value.value);
    }
  }
  return { retry, control };
}

function harmless(statement: Statement) {
  if (statement.type === "EmptyStatement") return true;
  if (statement.type === "ReturnStatement")
    return !statement.argument || statement.argument.type === "Literal";
  return statement.type === "ExpressionStatement" && statement.expression.type === "Literal";
}

function bodyOf(args: Argument[]) {
  for (const a of args)
    if (a.type === "FunctionExpression" || a.type === "ArrowFunctionExpression") return a.body;
  return undefined;
}

function vacuous(body: ReturnType<typeof bodyOf>) {
  if (!body) return false;
  if (body.type !== "BlockStatement") return body.type === "Literal";
  for (const s of body.body) {
    if (!harmless(s)) return false;
    if (s.type === "ReturnStatement") return true;
  }
  return true;
}

function definition(node: CallExpression, name: string, parent: TestFact | undefined, src: Source) {
  const [root, flag] = name.split(".");
  if (!root || !/^(?:[xf]?(?:test|it|describe)|suite)$/u.test(root)) return;
  if (flag && !/^(?:only|skip|concurrent|serial|todo|each)$/u.test(flag)) {
    src.gap(node.start, "Unresolved runner modifier");
    return;
  }
  if (name.endsWith(".each") && node.callee.type !== "CallExpression") return;
  return makeTest(node, name, parent, src);
}
function makeTest(node: CallExpression, name: string, parent: TestFact | undefined, src: Source) {
  const title = literal(node.arguments[0]);
  const { retry, control } = options(node.arguments, src);
  const test: TestFact = {
    at: src.at(node.start),
    name: fingerprint([parent?.name ?? "", String(title ?? "<dynamic>")]),
    suite: /describe|suite/u.test(name),
    control: name.match(/\.(skip|only)\b/u)?.[1] ?? control,
    assertions: [],
    violations: [],
    retry,
  };
  return checkBody(test, name, node);
}
function checkBody(test: TestFact, name: string, node: CallExpression) {
  if (name.startsWith("x")) test.control = "skip";
  if (name.startsWith("f")) test.control = "only";
  const body = bodyOf(node.arguments);
  if (!test.suite && !test.control && !name.endsWith(".todo") && vacuous(body))
    test.violations.push({ at: test.at, reason: "Empty test or unconditional early return" });
  return test;
}

function success(matcher: string, actual: Argument, expected: Argument | undefined) {
  const left = literal(actual);
  if (left === undefined) return false;
  if (/^(?:assert|ok|toBeTruthy)$/u.test(matcher)) return Boolean(left);
  if (matcher === "toBeFalsy") return !left;
  if (matcher === "toBeDefined") return true;
  if (matcher === "toBeNull") return left === null;
  if (matcher === "toBeTrue") return left === true;
  if (matcher === "toBeFalse") return left === false;
  return (
    /^(?:toBe|toEqual|toStrictEqual|equal|strictEqual|deepEqual|deepStrictEqual)$/u.test(matcher) &&
    left === literal(expected)
  );
}

function assertion(node: CallExpression, name: string, scopes: Scopes) {
  if (/^assert(?:\.|$)/u.test(name))
    return {
      actual: node.arguments[0],
      matcher: name.replace(/^assert\./u, ""),
      args: node.arguments.slice(1),
    };
  return expectation(node, scopes);
}
function expectation(node: CallExpression, scopes: Scopes) {
  const member = node.callee;
  if (
    member.type !== "MemberExpression" ||
    member.computed ||
    member.property.type !== "Identifier"
  )
    return;
  let call = member.object;
  let matcher = member.property.name;
  while (
    call.type === "MemberExpression" &&
    !call.computed &&
    call.property.type === "Identifier"
  ) {
    matcher = call.property.name + "." + matcher;
    call = call.object;
  }
  if (
    call.type !== "CallExpression" ||
    binding(call.callee, scopes)?.replace(/^\./u, "") !== "expect"
  )
    return;
  return { actual: call.arguments[0], matcher, args: node.arguments };
}

function direct(node: CallExpression, body: ReturnType<typeof bodyOf>) {
  if (!body) return false;
  if (body.type !== "BlockStatement") return unwrap(body) === node;
  for (const s of body.body) {
    if (s.type === "ReturnStatement") return s.argument === node;
    if (s.type === "ThrowStatement") break;
    if (s.type === "ExpressionStatement" && unwrap(s.expression) === node) return true;
  }
  return false;
}

function record(node: CallExpression, name: string, ctx: Context, frame: Frame) {
  const { src, scopes } = ctx;
  const { test, body } = frame;
  const item = assertion(node, name, scopes);
  if (!item?.actual) return;
  const { matcher, args, actual } = item;
  const at = src.at(node.start);
  const text = (arg: Argument) => src.text.slice(arg.start, arg.end);
  const precision = literal(args[1]);
  test.assertions.push({
    at,
    matcher,
    actual: fingerprint(text(actual)),
    identity: fingerprint([matcher, text(actual), args.map(text)]),
    precision: matcher === "toBeCloseTo" ? Number(precision ?? 2) : null,
    snapshot: /Snapshot/u.test(matcher),
  });
  if (success(matcher, actual, args[0]) && direct(node, body))
    test.violations.push({ at, reason: "Assertion always succeeds" });
}

type Frame = { node: CallExpression; test: TestFact; body: ReturnType<typeof bodyOf> };
type Context = { src: Source; scopes: Scopes; frames: Frame[]; tests: TestFact[] };

function dynamicMember(node: Extract<Expression, { type: "MemberExpression" }>, ctx: Context) {
  const root = binding(node.object, ctx.scopes);
  if (root && /^(?:test|it|describe)$/u.test(root))
    ctx.src.gap(node.start, "Computed runner modifier");
}
function visit(node: CallExpression, ctx: Context) {
  const frame = ctx.frames.at(-1);
  let callee = node.callee;
  if (callee.type === "CallExpression") callee = callee.callee;
  if (callee.type === "MemberExpression" && callee.computed) dynamicMember(callee, ctx);
  const name = binding(callee, ctx.scopes)?.replace(/^\./u, "") ?? "";
  const test = definition(node, name, frame?.test, ctx.src);
  if (test) {
    ctx.tests.push(test);
    ctx.frames.push({ node, test, body: bodyOf(node.arguments) });
  } else if (frame) record(node, name, ctx, frame);
}

export function testFacts({ source, program }: Pick<ScopedProgram, "source" | "program">) {
  const src = new Source(source.path, source.text);
  const swallowed = new WeakMap<object, { test: TestFact; start: number }>();
  const ctx: Context = { src, scopes: runnerBindings(program), frames: [], tests: [] };
  new Visitor({
    CallExpression(node) {
      visit(node, ctx);
    },
    "CallExpression:exit"(node) {
      if (ctx.frames.at(-1)?.node === node) ctx.frames.pop();
    },
    TryStatement(node) {
      const frame = ctx.frames.at(-1);
      if (frame?.body?.type !== "BlockStatement" || !frame.body.body.includes(node)) return;
      if (node.finalizer || !node.handler?.body.body.every(harmless)) return;
      const test = frame.test;
      const start = test.assertions.length;
      swallowed.set(node, { test, start });
    },
    "TryStatement:exit"(node) {
      const found = swallowed.get(node);
      if (found && found.test.assertions.length > found.start)
        found.test.violations.push({
          at: src.at(node.start),
          reason: "Assertion failure swallowed by catch",
        });
    },
  }).visit(program);
  return { tests: ctx.tests, gaps: src.gaps };
}
