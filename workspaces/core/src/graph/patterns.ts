import type { BindingPattern, Declaration, ModuleExportName } from "oxc-parser";

export function exportName(node: ModuleExportName) {
  return node.type === "Identifier" ? node.name : node.value;
}

export function bindings(pattern: BindingPattern): string[] {
  switch (pattern.type) {
    case "Identifier":
      return [pattern.name];
    case "AssignmentPattern":
      return bindings(pattern.left);
    case "ArrayPattern":
      return pattern.elements.flatMap((element) => {
        if (!element) return [];
        return bindings(element.type === "RestElement" ? element.argument : element);
      });
    case "ObjectPattern":
      return pattern.properties.flatMap((prop) =>
        bindings(prop.type === "RestElement" ? prop.argument : prop.value),
      );
  }
}

export function directNames(node: Declaration) {
  if (node.type === "VariableDeclaration") {
    return node.declarations.flatMap((item) =>
      bindings(item.id).map((name) => ({ name, start: item.id.start })),
    );
  }
  if ("id" in node && node.id?.type === "Identifier") return [node.id];
  return [];
}
