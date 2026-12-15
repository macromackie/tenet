import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseSync, Visitor } from "oxc-parser";

const ROOT = resolve(import.meta.dir, "../../..");
const BROWSER_EXEMPT = new Set(["workspaces/web/src/playback.ts"]);
const ADAPTER_SEAMS = new Set([
  "workspaces/core/src/cli/program.ts",
  "workspaces/evals/src/main.ts",
  "workspaces/evals/src/runner/observer.ts",
  "workspaces/evals/src/runner/pi.ts",
  "workspaces/evals/src/runner/process.ts",
]);

function scan(file: string) {
  const src = readFileSync(resolve(ROOT, file), "utf8");
  const { program, errors } = parseSync(file, src);
  const violations: string[] = errors.map((e) => `${file}: parse ${e.message}`);
  const flag = (kind: string) => violations.push(`${file}: ${kind}`);
  new Visitor({
    TSAnyKeyword: () => flag("any"),
    TSAsExpression(node) {
      const ann = node.typeAnnotation;
      if (
        ann.type === "TSTypeReference" &&
        ann.typeName.type === "Identifier" &&
        ann.typeName.name === "const"
      )
        return;
      flag("as");
    },
    TSTypeAssertion: () => flag("angle-as"),
    TSNonNullExpression: () => flag("non-null"),
    NewExpression(node) {
      if (node.callee.type === "Identifier" && node.callee.name === "Promise") flag("new Promise");
    },
    ThrowStatement() {
      if (!ADAPTER_SEAMS.has(file)) flag("throw");
    },
    TryStatement() {
      if (!ADAPTER_SEAMS.has(file)) flag("try");
    },
  }).visit(program);
  return violations;
}

test("strict Effect 4.2.1 standard holds across all governed production sources", () => {
  const files = [...new Bun.Glob("workspaces/{core,evals,web}/src/**/*.ts").scanSync(ROOT)]
    .filter((file) => !BROWSER_EXEMPT.has(file))
    .sort();
  expect(files.length).toBeGreaterThanOrEqual(276);
  const violations = files.flatMap(scan);
  expect(violations).toEqual([]);
});
