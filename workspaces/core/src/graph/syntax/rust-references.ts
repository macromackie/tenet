import { macros, type RustSyntax } from "./rust-macros.ts";
import { locals, trees, valueAt, type Trees } from "./rust-token-trees.ts";
import { usePaths, identifier, substitute, tokenize, type Range } from "./rust-tokens.ts";
import type { Source } from "./source.ts";
import { type Block, isTest, scope, declarations } from "./rust-items.ts";

export function rust({ source, syntax }: { source: Source; syntax: RustSyntax }) {
  const { code } = syntax;
  const blocks = declarations(source, code);
  const { includes, types } = macros({
    source,
    syntax,
    moduleAt: (offset) => scope(blocks, offset),
  });
  references(source, code, blocks, types);
  for (const item of code.matchAll(/\b\w+(?=\s*(?:::|\())/gu)) source.effect(item[0]);
  source.imports.sort((left, right) => left.line - right.line || left.column - right.column);
  return includes;
}

type Lexical = { names: Map<string, string>; stars: string[] };
function bindings(source: Source, code: string, blocks: Block[], tree: Trees) {
  const scopes = new Map<number, Lexical>();
  const skippedRanges = new Map<number, number>();
  const tokenAtOffset = new Map(tree.tokens.map((token, tokenIndex) => [token.start, tokenIndex]));
  for (const item of code.matchAll(
    /\b(pub(?:\s*\([^)]*\))?\s+)?(use|extern\s+crate)\s+([^;]+);/gu,
  )) {
    const { module, test } = scope(blocks, item.index);
    const tokenIndex = tokenAtOffset.get(item.index) ?? -1;
    const parentIndex = tree.parents[tokenIndex] ?? -1;
    const locals = scopes.getOrInsertComputed(parentIndex, () => ({ names: new Map(), stars: [] }));
    skippedRanges.set(tokenIndex, tokenAtOffset.get(item.index + item[0].length - 1) ?? tokenIndex);
    const usage = test || isTest(code, item.index) ? "test" : "structural";
    usePaths(source, item.index, item[3] ?? "", (path, alias) => {
      const name = alias ?? path.split("::").at(-1);
      if (name === "*") locals.stars.push(path.slice(0, -3));
      else if (name && name !== "_") {
        if (locals.names.has(name)) source.issue(item.index, "Ambiguous Rust binding " + name);
        locals.names.set(name, path);
      }
      source.edge(item.index, path, item[1] ? "reexport" : "static", false, false, {
        module,
        ...(alias && { alias }),
        usage,
      });
    });
  }
  return { scopes, skippedRanges };
}

function visible(
  scopes: Map<number, Lexical>,
  tree: Trees,
  tokenIndex: number,
  name: string,
  moduleRoot: number,
) {
  const stars: string[] = [];
  let parentIndex = tree.parents[tokenIndex] ?? -1;
  while (true) {
    const scope = scopes.get(parentIndex);
    const binding = scope?.names.get(name);
    if (binding !== undefined) return { binding, stars };
    if (scope) stars.push(...scope.stars);
    if (parentIndex === -1 || parentIndex === moduleRoot) break;
    parentIndex = tree.parents[parentIndex] ?? -1;
  }
  return { binding: undefined, stars };
}

function reference(
  source: Source,
  code: string,
  path: string,
  start: number,
  blocks: Block[],
  types: Range[],
  stars: string[],
) {
  const { module, test } = scope(blocks, start);
  const typeOnly =
    types.some((t) => t.start <= start && start < t.end) || typePosition(code, start, blocks);
  const usage = typeOnly ? "type" : "runtime";
  const context = { module, reference: true, ...(stars.length && { wildcards: stars }) };
  source.edge(start, path, "static", typeOnly, typeOnly, {
    ...context,
    usage: test ? "test" : usage,
  });
}

function typePosition(code: string, start: number, blocks: Block[]) {
  const prefix = code.slice(Math.max(0, start - 512), start);
  if (
    /^\w+(?:\s*::\s*\w+)*\s*\(/u.test(code.slice(start, start + 512)) &&
    !/\bfn\s+\w+[^;{}]*$/u.test(prefix)
  )
    return false;
  if (/(?:->|\bas|\bimpl|\bdyn|\btype\s+\w+\s*=|(?<!:):|::?<|<)\s*[\w\s:&'<,]*$/u.test(prefix))
    return true;
  const enclosing = blocks.findLast((block) => block.start <= start && start < block.end);
  if (enclosing && ["struct", "enum", "trait"].includes(enclosing.shape)) return true;
  return /\bfn\s+\w+[^;{}]*$/u.test(prefix);
}

function pathAt({ tokens }: Trees, tokenIndex: number) {
  const name = valueAt(tokens, tokenIndex);
  if (!identifier(name)) return;
  if (/^(?:fn|mod|struct|enum|impl|let|pub|if|while|match|return|for|as|in)$/u.test(name)) return;
  const previous = valueAt(tokens, tokenIndex - 1);
  if (/^(?:\.|::|fn|mod|struct|enum|type|const|static|trait|let|mut|#)$/u.test(previous)) return;
  let path = name;
  while (tokens[tokenIndex + 1]?.value === "::" && identifier(valueAt(tokens, tokenIndex + 2))) {
    path += "::" + valueAt(tokens, tokenIndex + 2);
    tokenIndex += 2;
  }
  return { name, path, lastIndex: tokenIndex };
}
function candidate(
  scopes: Map<number, Lexical>,
  tree: Trees,
  tokenIndex: number,
  moduleRoot: number,
) {
  const item = pathAt(tree, tokenIndex);
  if (!item) return;
  const { name, path, lastIndex } = item;
  const next = valueAt(tree.tokens, lastIndex + 1);
  if (["!", ":", "="].includes(next)) return;
  const { binding, stars } = visible(scopes, tree, tokenIndex, name, moduleRoot);
  if (binding !== undefined) {
    const bound = substitute(path, name, binding);
    return bound ? { path: bound, stars: [] } : undefined;
  }
  if (path !== name) return { path, stars: [] };
  if (stars.length && (next === "(" || /^[A-Z]/u.test(name))) return { path, stars };
  return;
}

function shadow(scopes: Map<number, Lexical>, key: number, names: string[] = []) {
  for (const name of names) {
    const scope = scopes.getOrInsertComputed(key, () => ({ names: new Map(), stars: [] }));
    scope.names.set(name, "");
  }
}

function references(source: Source, code: string, blocks: Block[], types: Range[]) {
  const tree = trees(tokenize(code).tokens);
  const { scopes, skippedRanges } = bindings(source, code, blocks, tree);
  const moduleOpenings = new Set(
    blocks.filter((block) => block.shape === "mod").map((block) => block.start - 1),
  );
  const moduleRoots = new Map<number, number>();
  const { at, patterns } = locals(tree, code);
  patterns.forEach((tokenIndex) => skippedRanges.set(tokenIndex, tokenIndex));
  let skipThrough = -1;
  for (const [tokenIndex, { value, start }] of tree.tokens.entries()) {
    skipThrough = skippedRanges.get(tokenIndex) ?? skipThrough;
    if (tokenIndex <= skipThrough) continue;
    const parentIndex = tree.parents[tokenIndex] ?? -1;
    const moduleRoot = moduleRoots.get(parentIndex) ?? -1;
    if (value === "{")
      moduleRoots.set(tokenIndex, moduleOpenings.has(start) ? tokenIndex : moduleRoot);
    shadow(scopes, value === "{" ? tokenIndex : parentIndex, at.get(tokenIndex));
    const result = candidate(scopes, tree, tokenIndex, moduleRoot);
    if (result) reference(source, code, result.path, start, blocks, types, result.stars);
  }
}
