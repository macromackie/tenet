import type { Source } from "./source.ts";
export type Token = { value: string; start: number; end: number };
export type Range = { start: number; end: number };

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

// Replace each UTF-16 unit, including both halves of a supplementary character.
export function mask(text: string, ranges: Range[]) {
  const parts: string[] = [];
  let offset = 0;
  for (const { start, end } of ranges.sort((a, b) => a.start - b.start)) {
    if (end <= offset) continue;
    parts.push(
      text.slice(offset, start),
      text.slice(Math.max(start, offset), end).replace(/[^\r\n]/g, " "),
    );
    offset = end;
  }
  return parts.join("") + text.slice(offset);
}

export function tokenize(text: string) {
  const lexer =
    /\s+|\/\/[^\n\r]*|\/\*|[bc]?r(#{0,255})"|[bc]?"(?:\\[\s\S]|[^"\\])*"?|b?'(?:\\(?:x[\da-fA-F]{2}|u\{[\da-fA-F_]+\}|.)|[^'\\\r\n])'|'?((?:r#)?[_\p{ID_Start}]\p{ID_Continue}*)|\d[\w]*|::|!=|->|=>|[\s\S]/gu;
  const tokens: Token[] = [];
  const hidden: Range[] = [];
  for (let match = lexer.exec(text); match; match = lexer.exec(text)) {
    const value = match[0];
    const start = match.index;
    if (/^\s/u.test(value)) continue;
    skipLiteral(lexer, text, match);
    const end = lexer.lastIndex;
    const comment = value === "/*" || value.startsWith("//");
    const literal = !match[2] && /["']/u.test(value);
    if (comment || literal) hidden.push({ start, end });
    if (!comment) tokens.push({ value: literal ? "" : value, start, end });
  }
  return { tokens, code: mask(text, hidden) };
}

// An imported item can share a name with its crate (e.g. anyhow::anyhow).
export function sameRoot(name: string, binding: string) {
  return name === binding || binding.startsWith(name + "::");
}

export function substitute(path: string, name: string, binding: string) {
  if (!binding) return;
  if (path !== name && sameRoot(name, binding)) return path;
  return binding + path.slice(name.length);
}

export function identifier(value?: string) {
  return !!value && /^(?:r#)?[_\p{ID_Start}]\p{ID_Continue}*$/u.test(value);
}

function unsupported(s: Source | undefined, start: number, message: string) {
  s?.issue(start, message);
}
export function usePaths(
  s: Source | undefined,
  start: number,
  tree: string,
  bind: (path: string, alias: string | undefined) => void,
) {
  const stack: string[] = [];
  let prefix = "";
  for (const item of tree.split(/([{},])/u)) {
    if (item === "{") {
      if (stack.length >= 64)
        return void unsupported(s, start, "Rust use tree exceeds nesting limit");
      stack.push(prefix);
      prefix = "";
    } else if (item === "}") stack.pop();
    else if (item !== ",") {
      prefix = item.replace(/\s+as\s+\w+/u, "").replace(/\s/gu, "");
      if (!prefix || prefix.endsWith("::")) continue;
      const path = (stack.join("") + prefix).replace(/::self$/u, "");
      if (!/^(?:::)?[\w*]+(?:::[\w*]+){0,63}$/u.test(path)) {
        unsupported(s, start, "unsupported Rust use path");
        continue;
      }
      bind(path, /\s+as\s+(\w+)/u.exec(item)?.[1]);
    }
  }
}

function skipLiteral(lexer: RegExp, text: string, match: RegExpExecArray) {
  if (match[0] === "/*") lexer.lastIndex = commentEnd(text, lexer.lastIndex);
  if (match[1] !== undefined) {
    const closing = '"' + match[1];
    const end = text.indexOf(closing, lexer.lastIndex);
    lexer.lastIndex = end < 0 ? text.length : end + closing.length;
  }
}
