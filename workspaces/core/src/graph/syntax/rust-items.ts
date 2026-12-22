import { rustCode } from "./rust-macros.ts";
import { rustString } from "./rust-tokens.ts";
import type { Source } from "./source.ts";

function delimiters(source: Source, code: string) {
  const stack: number[] = [];
  const blockEnds = new Map<number, number>();
  for (const token of code.matchAll(/[{}]/gu)) {
    if (token[0] === "{") stack.push(token.index);
    else {
      const open = stack.pop();
      if (open === undefined) source.gap(token.index, "unmatched Rust brace");
      else blockEnds.set(open, token.index + 1);
    }
  }
  for (const open of stack) source.gap(open, "unclosed Rust block");
  return blockEnds;
}

function implName(header: string) {
  const target = header.split(/\s+for\s+/u).at(-1) ?? "";
  return /^(?:<[^>]*>\s*)?(?:\w+::)*(\w+)/u.exec(target.trim())?.[1];
}

function declarationName(header: string) {
  return /^\s*(\w+)/u.exec(header)?.[1];
}

export type Block = { start: number; end: number; name: string; test: boolean; shape: string };
const declaration =
  /(?:^|(?<=[;{}\]]))\s*(?:(pub(?:\s*\([^)]*\))?)\s+)?(?:async\s+|unsafe\s+|extern\s+|const\s+(?=fn\b))*(fn|struct|enum|trait|impl|mod|type|const|static)\b([^;{}]*)([;{])/gu;

export function isTest(code: string, start: number) {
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

export function scope(blocks: Block[], offset: number) {
  const parents = blocks.filter((block) => block.start <= offset && offset < block.end);
  const module = parents.filter((block) => block.shape === "mod").map((block) => block.name);
  return {
    module,
    test: parents.some((block) => block.test),
    top: parents.length === module.length,
  };
}

export function declarations(source: Source, code: string) {
  const blockEnds = delimiters(source, code);
  const blocks: Block[] = [];
  const testFile = fileTest(code);
  for (const item of code.matchAll(declaration)) {
    const parsed = itemDetails(source, item, blockEnds);
    if (!parsed) continue;
    const { start, bodyStart, end, name, visibility, shape, delimiter } = parsed;
    const parent = scope(blocks, start);
    const test = testFile || parent.test || isTest(code, item.index);
    const module = parent.module;
    const attrs: { role?: "test"; role_reason?: string } = test
      ? { role: "test", role_reason: "Rust test attribute or enclosing test module" }
      : {};
    const inline = delimiter === "{";
    source.symbol({
      name,
      shape,
      exported: visibility === "pub",
      range: { start, end },
      module,
      inline,
      ...attrs,
      ...modulePath(source, code, item.index, shape),
    });
    if (shape === "mod" && !inline)
      source.edge(start, name, "static", false, false, {
        module,
        declaration: true,
        usage: test ? "test" : "structural",
      });
    if (inline) blocks.push({ name, shape, start: bodyStart, end, test });
  }
  return blocks;
}

function itemDetails(source: Source, item: RegExpExecArray, blockEnds: Map<number, number>) {
  const [, visibility, shape, header, delimiter] = item;
  const start = item.index + item[0].length - item[0].trimStart().length;
  const bodyStart = item.index + item[0].length;
  const end = delimiter === "{" ? blockEnds.get(bodyStart - 1) : bodyStart;
  if (!shape || !end) return;
  const body = header ?? "";
  const name = shape === "impl" ? implName(body) : declarationName(body);
  if (!name) {
    source.gap(start, "unsupported Rust " + shape);
    return;
  }
  return { start, bodyStart, end, name, visibility, shape, delimiter };
}

function modulePath(source: Source, code: string, start: number, shape: string) {
  if (shape !== "mod") return {};
  const attrs = /(?:#\s*\[[^\]]*\]\s*)+$/u.exec(code.slice(0, start));
  if (!attrs) return {};
  if (/\bcfg_attr\b|\bcfg\s*\((?!\s*test\s*\))/u.test(attrs[0]))
    source.issue(start, "Conditional Rust module selection");
  if (!/\bpath\s*=/u.test(attrs[0])) return {};
  const raw = /#\s*\[\s*path\s*=\s*((?:r#*)?".*?"#*)\s*\]/su.exec(
    source.text.slice(attrs.index, start),
  )?.[1];
  const path = raw && rustString(raw);
  if (path && !/^\/|[\0\\]/u.test(path)) return { modulePath: path };
  source.issue(start, "Unsupported Rust module path attribute");
  return {};
}
