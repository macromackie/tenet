import type { CallExpression } from "oxc-parser";
import { local, functionBinding, type Scope } from "./scopes.ts";

type Definition = { expr: CallExpression; scope: Scope; name: string };
export function effectFunction({ expr, scope, name }: Definition) {
  const callee = expr.callee.type === "CallExpression" ? expr.callee.callee : expr.callee;
  if (callee.type !== "MemberExpression" || callee.object.type !== "Identifier" || callee.computed)
    return;
  const binding = scope.lookup(callee.object.name);
  if (binding?.specifier !== "effect" || binding.name !== "Effect" || binding.typeOnly) return;
  if (callee.property.type !== "Identifier") return;
  return defined({ expr, name, method: callee.property.name });
}

function defined({ expr, name, method }: Omit<Definition, "scope"> & { method: string }) {
  const [first] = expr.arguments;
  if (!first) return;
  if (method === "fn" && first.type === "Literal" && typeof first.value === "string")
    return { ...local(name), factory: true };
  if (!/^fn(?:Untraced)?$/u.test(method)) return;
  const value = first.type === "ObjectExpression" ? expr.arguments[1] : first;
  if (!value) return;
  if (value.type === "FunctionExpression" || value.type === "ArrowFunctionExpression")
    return functionBinding(name, value);
  return;
}
