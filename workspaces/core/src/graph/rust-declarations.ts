import { macros, rustCode, type RustSyntax } from "./rust-macros.ts";
import { locals, trees, valueAt, type Trees } from "./rust-token-trees.ts";
import {
  usePaths,
  rustString,
  identifier,
  substitute,
  tokenize,
  type Range,
} from "./rust-tokens.ts";
import type { Source } from "./source.ts";
function delimiters(s: Source, code: string) {
  const stack: number[] = [];
  const ends = new Map<number, number>();
  for (const token of code.matchAll(/[{}]/gu)) {
    if (token[0] === "{") stack.push(token.index);
    else {
      const open = stack.pop();
      if (open === undefined) s.gap(token.index, "unmatched Rust brace");
      else ends.set(open, token.index + 1);
    }
  }
  for (const open of stack) s.gap(open, "unclosed Rust block");
  return ends;
}

function implName(header: string) {
  const target = header.split(/\s+for\s+/u).at(-1) ?? "";
  return /^(?:<[^>]*>\s*)?(?:\w+::)*(\w+)/u.exec(target.trim())?.[1];
}

function declarationName(header: string) {
  return /^\s*(\w+)/u.exec(header)?.[1];
}

type Block = { start: number; end: number; name: string; test: boolean; shape: string };
const declaration =
  /(?:^|(?<=[;{}\]]))\s*(?:(pub(?:\s*\([^)]*\))?)\s+)?(?:async\s+|unsafe\s+|extern\s+|const\s+(?=fn\b))*(fn|struct|enum|trait|impl|mod|type|const|static)\b([^;{}]*)([;{])/gu;

function isTest(code: string, start: number) {
  const attributes = /(?:#\s*\[[^\]]*\]\s*)+$/u.exec(code.slice(0, start))?.[0] ?? "";
  return /#\s*\[\s*(?:(?:\w+::)?test|cfg\s*\(\s*test\s*\))\s*\]/u.test(attributes);
}

function fileTest(code: string) {
  return /^\s*#!\s*\[\s*cfg\s*\(\s*test\s*\)\s*\]/u.test(code);
}

export function testOnly(text: string) {
  if (!text.includes("test")) return false;
  const code = rustCode(text);
  if (fileTest(code)) return true;
  let found = false;
  let depth = 0;
  let offset = 0;
  for (const item of code.matchAll(declaration)) {
    for (const c of code.slice(offset, item.index)) {
      if (c === "{") depth++;
      if (c === "}") depth--;
    }
    offset = item.index;
    if (depth) continue;
    if (!isTest(code, item.index)) return false;
    found = true;
  }
  return found;
}

function scope(blocks: Block[], offset: number) {
  const parents = blocks.filter((b) => b.start <= offset && offset < b.end);
  const module = parents.filter((b) => b.shape === "mod").map((b) => b.name);
  return { module, test: parents.some((b) => b.test), top: parents.length === module.length };
}

function declarations(s: Source, code: string) {
  const ends = delimiters(s, code);
  const blocks: Block[] = [];
  const whole = fileTest(code);
  for (const item of code.matchAll(declaration)) {
    const parsed = itemDetails(s, item, ends);
    if (!parsed) continue;
    const { start, boundary, end, name, visibility, shape, delimiter } = parsed;
    const parent = scope(blocks, start);
    const test = whole || parent.test || isTest(code, item.index);
    const module = parent.module;
    const attrs: { role?: "test"; role_reason?: string } = test
      ? { role: "test", role_reason: "Rust test attribute or enclosing test module" }
      : {};
    const inline = delimiter === "{";
    s.symbol({
      name,
      shape,
      exported: visibility === "pub",
      range: { start, end },
      module,
      inline,
      ...attrs,
      ...modulePath(s, code, item.index, shape),
    });
    if (shape === "mod" && !inline)
      s.edge(start, name, "static", false, false, {
        module,
        declaration: true,
        usage: test ? "test" : "structural",
      });
    if (inline) blocks.push({ name, shape, start: boundary, end, test });
  }
  return blocks;
}

export function rust({ source: s, syntax }: { source: Source; syntax: RustSyntax }) {
  const { code } = syntax;
  const blocks = declarations(s, code);
  const { includes, types } = macros({
    source: s,
    syntax,
    moduleAt: (offset) => scope(blocks, offset),
  });
  references(s, code, blocks, types);
  for (const item of code.matchAll(/\b\w+(?=\s*(?:::|\())/gu)) s.effect(item[0]);
  s.imports.sort((a, b) => a.line - b.line || a.column - b.column);
  return includes;
}

function itemDetails(s: Source, item: RegExpExecArray, ends: Map<number, number>) {
  const [, visibility, shape, header, delimiter] = item;
  const start = item.index + item[0].length - item[0].trimStart().length;
  const boundary = item.index + item[0].length;
  const end = delimiter === "{" ? ends.get(boundary - 1) : boundary;
  if (!shape || !end) return;
  const body = header ?? "";
  const name = shape === "impl" ? implName(body) : declarationName(body);
  if (!name) {
    s.gap(start, "unsupported Rust " + shape);
    return;
  }
  return { start, boundary, end, name, visibility, shape, delimiter };
}

function modulePath(s: Source, code: string, start: number, shape: string) {
  if (shape !== "mod") return {};
  const attrs = /(?:#\s*\[[^\]]*\]\s*)+$/u.exec(code.slice(0, start));
  if (!attrs) return {};
  if (/\bcfg_attr\b|\bcfg\s*\((?!\s*test\s*\))/u.test(attrs[0]))
    s.issue(start, "Conditional Rust module selection");
  if (!/\bpath\s*=/u.test(attrs[0])) return {};
  const raw = /#\s*\[\s*path\s*=\s*((?:r#*)?".*?"#*)\s*\]/su.exec(
    s.text.slice(attrs.index, start),
  )?.[1];
  const path = raw && rustString(raw);
  if (path && !/^\/|[\0\\]/u.test(path)) return { modulePath: path };
  s.issue(start, "Unsupported Rust module path attribute");
  return {};
}

type Lexical = { names: Map<string, string>; stars: string[] };
function bindings(s: Source, code: string, blocks: Block[], tree: Trees) {
  const scopes = new Map<number, Lexical>();
  const skip = new Map<number, number>();
  const byOffset = new Map(tree.tokens.map((token, i) => [token.start, i]));
  for (const item of code.matchAll(
    /\b(pub(?:\s*\([^)]*\))?\s+)?(use|extern\s+crate)\s+([^;]+);/gu,
  )) {
    const { module, test } = scope(blocks, item.index);
    const i = byOffset.get(item.index) ?? -1;
    const parent = tree.parents[i] ?? -1;
    const locals = scopes.getOrInsertComputed(parent, () => ({ names: new Map(), stars: [] }));
    skip.set(i, byOffset.get(item.index + item[0].length - 1) ?? i);
    const usage = test || isTest(code, item.index) ? "test" : "structural";
    usePaths(s, item.index, item[3] ?? "", (path, alias) => {
      const name = alias ?? path.split("::").at(-1);
      if (name === "*") locals.stars.push(path.slice(0, -3));
      else if (name && name !== "_") {
        if (locals.names.has(name)) s.issue(item.index, "Ambiguous Rust binding " + name);
        locals.names.set(name, path);
      }
      s.edge(item.index, path, item[1] ? "reexport" : "static", false, false, {
        module,
        ...(alias && { alias }),
        usage,
      });
    });
  }
  return { scopes, skip };
}

function visible(scopes: Map<number, Lexical>, tree: Trees, i: number, name: string, root: number) {
  const stars: string[] = [];
  let parent = tree.parents[i] ?? -1;
  while (true) {
    const scope = scopes.get(parent);
    const binding = scope?.names.get(name);
    if (binding !== undefined) return { binding, stars };
    if (scope) stars.push(...scope.stars);
    if (parent === -1 || parent === root) break;
    parent = tree.parents[parent] ?? -1;
  }
  return { binding: undefined, stars };
}

function reference(
  s: Source,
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
  const usage = test ? "test" : typeOnly ? "type" : "runtime";
  const context = { module, reference: true, ...(stars.length && { wildcards: stars }) };
  s.edge(start, path, "static", typeOnly, typeOnly, { ...context, usage });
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
  const parent = blocks.findLast((b) => b.start <= start && start < b.end);
  if (parent && ["struct", "enum", "trait"].includes(parent.shape)) return true;
  return /\bfn\s+\w+[^;{}]*$/u.test(prefix);
}

function pathAt({ tokens }: Trees, i: number) {
  const name = valueAt(tokens, i);
  if (!identifier(name)) return;
  if (/^(?:fn|mod|struct|enum|impl|let|pub|if|while|match|return|for|as|in)$/u.test(name)) return;
  const prev = valueAt(tokens, i - 1);
  if (/^(?:\.|::|fn|mod|struct|enum|type|const|static|trait|let|mut|#)$/u.test(prev)) return;
  let path = name;
  while (tokens[i + 1]?.value === "::" && identifier(valueAt(tokens, i + 2))) {
    path += "::" + valueAt(tokens, i + 2);
    i += 2;
  }
  return { name, path, last: i };
}
function candidate(scopes: Map<number, Lexical>, tree: Trees, i: number, root: number) {
  const item = pathAt(tree, i);
  if (!item) return;
  const { name, path, last } = item;
  const next = valueAt(tree.tokens, last + 1);
  if (["!", ":", "="].includes(next)) return;
  const { binding, stars } = visible(scopes, tree, i, name, root);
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

function references(s: Source, code: string, blocks: Block[], types: Range[]) {
  const tree = trees(tokenize(code).tokens);
  const { scopes, skip } = bindings(s, code, blocks, tree);
  const roots = new Set(blocks.filter((b) => b.shape === "mod").map((b) => b.start - 1));
  const modules = new Map<number, number>();
  const { at, patterns } = locals(tree, code);
  patterns.forEach((i) => skip.set(i, i));
  let until = -1;
  for (const [i, { value, start }] of tree.tokens.entries()) {
    until = skip.get(i) ?? until;
    if (i <= until) continue;
    const parent = tree.parents[i] ?? -1;
    const root = modules.get(parent) ?? -1;
    if (value === "{") modules.set(i, roots.has(start) ? i : root);
    shadow(scopes, value === "{" ? i : parent, at.get(i));
    const result = candidate(scopes, tree, i, root);
    if (result) reference(s, code, result.path, start, blocks, types, result.stars);
  }
}
