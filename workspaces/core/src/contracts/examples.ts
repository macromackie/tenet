import { governed } from "./scope.ts";
import { posix } from "node:path";
import type { ExportOrigin, FileFacts, FileOperations } from "../graph/index.ts";
import type { Contract } from "./index.ts";

const kinds = ["machine", "boundary", "package"];

function matches(shape: string, expected: string) {
  const actual = ["fn", "def"].includes(shape) ? "function" : shape;
  if (!kinds.includes(expected)) return actual === expected;
  return ["function", "class", "struct", "enum", "const", "let", "var"].includes(actual);
}

function local(origin: ExportOrigin) {
  return !origin.sourcePath && !origin.sourceName && !origin.wildcard;
}

function localNames(contract: Contract, file: FileOperations) {
  const { shape, export: name } = contract.exampleSpec ?? {};
  const types = shape === "interface" || shape === "type";
  const names = new Set<string>();
  for (const origin of file.exports) {
    if (!local(origin)) continue;
    if (name && origin.exportedName !== name) continue;
    if (origin.typeOnly && !types) continue;
    names.add(origin.localName);
  }
  return names;
}

function nominated(contract: Contract, path: string, file?: FileOperations) {
  if (!contract.example || !governed(contract)(path) || /\.d\.[cm]?ts$/u.test(path)) return false;
  if (posix.join(contract.root, contract.example) !== path) return false;
  return !file || file.path === path;
}

export function evaluateExampleShape(
  contract: Contract,
  facts: FileFacts | null,
  file?: FileOperations,
): boolean {
  if (!facts || !nominated(contract, facts.path, file)) return false;
  const name = contract.exampleSpec?.export;
  const expected = contract.exampleSpec?.shape ?? contract.kind;
  if (contract.kind === "function" && expected !== "function") return false;
  const names = file ? localNames(contract, file) : null;
  return facts.symbols.some(
    (symbol) =>
      symbol.exported &&
      !symbol.erased &&
      symbol.name !== "default" &&
      (names ? names.has(symbol.name) : !name || symbol.name === name) &&
      matches(symbol.shape, expected),
  );
}
