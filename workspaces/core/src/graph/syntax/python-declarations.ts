import type { Source } from "./source.ts";

function imports(s: Source, start: number, line: string) {
  const match = /^(?:from\s+([\w.]+)\s+)?import\s+(.+)$/u.exec(line);
  if (!match?.[2]) {
    if (/^(?:import|from)\b/u.test(line)) s.issue(start, "unsupported Python import");
    return;
  }
  const prefix = match[1] ?? "";
  if (prefix && !prefix.endsWith(".")) {
    if (match[2].includes("*")) s.issue(start, "unsupported Python wildcard import");
    s.edge(start, prefix);
    return;
  }
  importNames(s, start, prefix, match[2]);
}

function importNames(s: Source, start: number, prefix: string, names: string) {
  for (const item of names.replace(/[()]/gu, "").split(",")) {
    const name = item.trim().split(/\s+as\s+/u)[0];
    if (!name) continue;
    if (!/^[\w.]+$/u.test(name)) s.issue(start, "unsupported Python import " + name);
    else s.edge(start, prefix + name);
  }
}

function effects(s: Source, code: string) {
  for (const match of code.matchAll(
    /\b(importlib\s*\.\s*import_module|import_module|__import__|exec|eval)\s*\(/gu,
  )) {
    s.issue(match.index, "dynamic Python " + match[1], "dynamic_import");
    if (match[1]?.includes("import")) s.effects.add("dynamic-import");
  }
  for (const match of code.matchAll(/\b\w+(?=\s*[.(])/gu)) s.effect(match[0]);
}

type Block = { indent: number; symbol: ReturnType<Source["symbol"]> };

function close(blocks: Block[], indent: number, last: number) {
  while ((blocks.at(-1)?.indent ?? -1) >= indent) {
    const block = blocks.pop();
    if (block) block.symbol.lines = last - block.symbol.line + 1;
  }
}

function statement(s: Source, blocks: Block[], line: string, start: number, indent: number) {
  const decl = /^(?:async\s+)?(def|class)\s+(\w+)/u.exec(line);
  if (!decl?.[1] || !decl[2]) {
    if (/^(?:async\s+)?(?:def|class)\b/u.test(line)) s.gap(start, "unsupported Python declaration");
    return imports(s, start, line);
  }
  if (!line.includes(":")) s.gap(start, "missing Python declaration colon");
  const name = decl[2];
  const visible =
    !name.startsWith("_") && blocks.every((b) => b.symbol.exported && b.symbol.shape === "class");
  const symbol = s.symbol({
    name,
    shape: decl[1],
    exported: visible,
    range: { start, end: start + 1 },
  });
  blocks.push({ indent, symbol });
}

function nesting(line: string) {
  let delta = 0;
  for (const c of line) {
    if ("([{".includes(c)) delta++;
    if (")]}".includes(c)) delta--;
  }
  return delta;
}

export function python(source: Source, code: string) {
  effects(source, code);
  const blocks: Block[] = [];
  let nestingDepth = 0;
  let lastContentLine = 0;
  let statementStart = 0;
  let statementIndent = 0;
  const statementLines: string[] = [];
  for (const [lineIndex, raw] of code.split(/\r\n?|\n/u).entries()) {
    const line = raw.trim();
    if (!line) continue;
    if (!statementLines.length) {
      const prefixLength = raw.length - raw.trimStart().length;
      statementIndent = raw.slice(0, prefixLength).replaceAll("\t", "        ").length;
      statementStart = (source.starts[lineIndex] ?? 0) + prefixLength;
      close(blocks, statementIndent, lastContentLine);
    }
    lastContentLine = lineIndex + 1;
    statementLines.push(line.replace(/\\$/u, ""));
    nestingDepth += nesting(line);
    if (nestingDepth > 0 || line.endsWith("\\")) continue;
    statement(source, blocks, statementLines.join(" "), statementStart, statementIndent);
    statementLines.length = 0;
  }
  if (nestingDepth || statementLines.length)
    source.gap(statementStart, "unbalanced Python statement");
  close(blocks, 0, lastContentLine);
}

export function pythonCode(input: string | Source) {
  const text = typeof input === "string" ? input : input.text;
  const source = typeof input === "string" ? undefined : input;
  return text.replace(
    /#[^\r\n]*|"""(?:\\[\s\S]|[^\\])*?(?:"""|$)|'''(?:\\[\s\S]|[^\\])*?(?:'''|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|'(?:\\[\s\S]|[^'\\\r\n])*'?/gu,
    (token: string, offset: number) => {
      if (token.startsWith("#")) return " ".repeat(token.length);
      const prefix = text.slice(Math.max(0, offset - 3), offset);
      if (/\b(?:fr?|rf)$/iu.test(prefix)) return interpolation({ token, offset, source });
      // Keep a multiline string in one logical statement, even when its contents are dedented.
      return token.replace(/[^\r\n]/g, "_").replace(/_(?=\r\n?|\n)/gu, "\\");
    },
  );
}

type Interpolation = { token: string; offset: number; source: Source | undefined };
function interpolation({ token, offset, source }: Interpolation) {
  const masked = token.replace(/[^\n\r]/g, " ").split("");
  const fields = /\{\{|\}\}|\{([^{}]*)\}|[{}]/gu;
  for (const field of token.matchAll(fields)) {
    const expr = field[1];
    if (expr === undefined) {
      if (field[0].length === 1)
        source?.gap(offset + field.index, "unsupported Python interpolation");
      continue;
    }
    if (expr.includes(":"))
      source?.gap(offset + field.index, "unsupported Python format specifier");
    const code = pythonCode(expr);
    for (let i = 0; i < code.length; i++) masked[field.index + 1 + i] = code.charAt(i);
  }
  return masked.join("");
}
