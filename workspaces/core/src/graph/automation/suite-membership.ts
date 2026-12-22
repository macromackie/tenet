import type { Binding } from "../syntax/scopes.ts";
import type { Expression, CallExpression, Function as Fn } from "oxc-parser";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import { propertyName } from "../syntax/expression-references.ts";
import {
  literal,
  method,
  lambda,
  identifier,
  stableInputs,
  type FilterPlan,
} from "./path-filters.ts";

// Mutating a list after the equality assertion invalidates the union.
// Only a direct return of the mapped collection proves complete selection.
function returnedPlan({ fn, variables }: Plan) {
  const result = fn.body?.body.at(-1);
  if (result?.type !== "ReturnStatement" || !stableInputs(fn)) return;
  if (result.argument?.type === "CallExpression") return result.argument;
  if (result.argument?.type === "Identifier") return variables.get(result.argument.name);
  return;
}

function field(expr: Expression) {
  const arg = lambda(expr);
  if (arg?.body.type !== "ConditionalExpression") return;
  const { alternate } = arg.body;
  if (alternate.type !== "ArrayExpression" || alternate.elements.length) return;
  return memberKey({ expr: arg.body, name: arg.name });
}
function memberKey({
  expr: { test, consequent },
  name,
}: {
  expr: import("oxc-parser").ConditionalExpression;
  name: string;
}) {
  if (
    test.type !== "BinaryExpression" ||
    test.operator !== "in" ||
    test.left.type === "PrivateIdentifier"
  )
    return;
  if (!identifier({ value: test.right, name })) return;

  if (consequent.type !== "MemberExpression" || !identifier({ value: consequent.object, name }))
    return;
  const key = literal(test.left);
  if (key === propertyName(consequent)) return key;
  return;
}

function assertion(ref: Binding | null | undefined) {
  return ref?.specifier === "node:assert" && ref.name === "deepStrictEqual" && !ref.typeOnly;
}
export function checked({ call, syntax }: { call: CallExpression; syntax: ScopedProgram }) {
  const { callee } = call;
  if (callee.type !== "Identifier") return;
  const ref = syntax.scopes.at(callee).lookup(callee.name);
  if (!assertion(ref)) return;
  return equality(call.arguments);
}
function equality([left, right, ...message]: CallExpression["arguments"]) {
  if (message.length > 1 || message.some((arg) => literal(arg) === undefined)) return;
  if (left?.type !== "CallExpression" || left.arguments.length || right?.type !== "Identifier")
    return;
  const source = method({ value: left, name: "sort" });
  return source && { source, required: right.name };
}

type Plan = FilterPlan & { syntax: ScopedProgram; fn: Fn };
function guardOf(plan: Plan) {
  const { syntax, fn, variables } = plan;
  for (const node of fn.body?.body ?? []) {
    if (node.type !== "ExpressionStatement" || node.expression.type !== "CallExpression") continue;
    const guard = checked({ call: node.expression, syntax });
    if (guard?.source.type !== "Identifier") continue;
    const expr = variables.get(guard.source.name);
    if (expr) return { expr, required: guard.required, covered: guard.source.name, at: node.end };
  }
  return;
}
function assertsOk(ref: Binding | null | undefined) {
  return ref?.specifier === "node:assert" && ref.name === "ok";
}
function intact({ fn, syntax }: Plan, at: number) {
  if (!fn.body) return false;
  for (const item of fn.body.body.slice(0, -1)) {
    if (item.end === at || ["VariableDeclaration", "FunctionDeclaration"].includes(item.type))
      continue;
    if (item.type !== "ExpressionStatement" || item.expression.type !== "CallExpression")
      return false;
    const { callee } = item.expression;
    if (callee.type !== "Identifier") return false;
    const ref = syntax.scopes.at(callee).lookup(callee.name);
    if (!assertsOk(ref)) return false;
  }
  return true;
}
export function membership(plan: Plan) {
  const guard = guardOf(plan);
  if (!guard) return;
  const { expr, required, covered } = guard;
  const collection = method({ value: expr, name: "flatMap" });
  if (collection?.type !== "Identifier") return;
  const key = field(expr);
  const mapping = returnedPlan(plan);
  if (key && mapping && mapping.start >= guard.at && intact(plan, guard.at))
    return { required, covered, key, collection: collection.name, mapping };
  return;
}
