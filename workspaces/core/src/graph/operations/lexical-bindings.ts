import type * as Oxc from "oxc-parser";
import { Visitor } from "oxc-parser";
import { effectBody } from "./function-shapes.ts";
import type { Scope } from "../syntax/scopes.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";

type Id = Pick<Oxc.IdentifierReference, "name">;
export function lexicalBindings({ scopes, program }: ScopedProgram) {
  const names = new Map<Scope, Map<string, object>>();
  const constants = new Map<object, Oxc.Expression>();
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
  function resolve(value: Oxc.Expression) {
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
