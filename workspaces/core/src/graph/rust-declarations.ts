import { macros } from "./rust-macros.ts";
import type { Source } from "./source.ts";

export function rustCode(text: string) {
  const tokens =
    /\/\/[^\n\r]*|\/\*|r(#+)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\.|[^'\\\r\n])'/gu;
  const parts: string[] = [];
  let start = 0;
  for (let token = tokens.exec(text); token; token = tokens.exec(text)) {
    if (token[0] === "/*") tokens.lastIndex = commentEnd(text, tokens.lastIndex);
    parts.push(
      text.slice(start, token.index),
      text.slice(token.index, tokens.lastIndex).replace(/[^\r\n]/g, " "),
    );
    start = tokens.lastIndex;
  }
  return parts.join("") + text.slice(start);
}

function commentEnd(text: string, start: number) {
  const delimiters = /\/\*|\*\//gu;
  delimiters.lastIndex = start;
  let depth = 1;
  for (let token = delimiters.exec(text); token; token = delimiters.exec(text)) {
    depth += token[0] === "/*" ? 1 : -1;
    if (!depth) return delimiters.lastIndex;
  }
  return text.length;
}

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

export function usePaths(
  s: Source,
  start: number,
  tree: string,
  bind: (path: string, alias: string | undefined) => void,
) {
  const stack: string[] = [];
  let prefix = "";
  for (const item of tree.split(/([{},])/u)) {
    if (item === "{") {
      if (stack.length >= 64) return void s.issue(start, "Rust use tree exceeds nesting limit");
      stack.push(prefix);
      prefix = "";
    } else if (item === "}") stack.pop();
    else if (item !== ",") {
      prefix = item.replace(/\s+as\s+\w+/u, "").replace(/\s/gu, "");
      if (!prefix || prefix.endsWith("::")) continue;
      const path = (stack.join("") + prefix).replace(/::self$/u, "");
      if (!/^(?:::)?[\w*]+(?:::[\w*]+){0,63}$/u.test(path)) {
        s.issue(start, "unsupported Rust use path");
        continue;
      }
      bind(path, /\s+as\s+(\w+)/u.exec(item)?.[1]);
    }
  }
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
  return { module, test: parents.some((b) => b.test) };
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
    });
    if (shape === "mod" && !inline)
      s.edge(start, name, "static", false, false, {
        module,
        declaration: true,
        usage: test ? "test" : "runtime",
      });
    if (inline) blocks.push({ name, shape, start: boundary, end, test });
  }
  return blocks;
}

export function rust(s: Source, code: string) {
  const blocks = declarations(s, code);
  for (const item of code.matchAll(/\b(use|extern\s+crate)\s+([^;]+);/gu)) {
    const { module, test } = scope(blocks, item.index);
    usePaths(s, item.index, item[2] ?? "", (path, alias) => {
      const binding = alias ? { alias } : {};
      s.edge(item.index, path, "static", false, false, {
        module,
        ...binding,
        usage: test || isTest(code, item.index) ? "test" : "runtime",
      });
      for (const part of path.split("::")) s.effect(part);
    });
  }
  const includes = macros(s, code, (offset) => {
    const parents = blocks.filter((b) => b.start <= offset && offset < b.end);
    if (parents.every((b) => b.shape === "mod")) return parents.map((b) => b.name);
    return;
  });
  for (const item of code.matchAll(/#\s*\[\s*path\s*=/gu))
    s.issue(item.index, "unsupported Rust module path attribute");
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
