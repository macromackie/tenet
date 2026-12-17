import type { Source } from "./source.ts";
import type { Trees, Invocation } from "./rust-token-trees.ts";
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

const syntax = new Set(["stringify", "cfg", "file", "line", "column", "module_path"]);
const standard = new Set([
  ...syntax,
  ...["assert", "assert_eq", "assert_ne"].flatMap((name) => [name, "debug_" + name]),
  "format",
  "format_args",
  "format_args_nl",
  "vec",
  ...["print", "eprint", "write"].flatMap((name) => [name, name + "ln"]),
  "dbg",
  "panic",
  "unimplemented",
  "todo",
  "unreachable",
  "matches",
  "concat",
  "env",
  "option_env",
  "include",
  "include_bytes",
  "include_str",
  "compile_error",
  "pin",
  "addr_of",
  "addr_of_mut",
]);
const levels = ["warn", "error", "trace", "info", "debug"];
const events = ["event", "span"];
const tracing = [
  ...levels.flatMap((level) => [level, level + "_span"]),
  "enabled",
  ...events.flatMap((event) => [event, event + "_enabled"]),
];
const ecosystems = new Map([
  ["serde_json", ["json"]],
  ["clap", ["value_parser"]],
  ["anyhow", ["bail", "ensure", "anyhow"]],
  ["tracing", tracing],
  ["log", [...levels, "log", "log_enabled"]],
]);

export function supported(path: string) {
  const parts = path.replace(/^::/u, "").split("::");
  const name = parts.pop() ?? "";
  const crate = parts.join("::");
  if (
    standard.has(name) &&
    (!crate || ["std", "core", "alloc", "core::pin", "std::pin"].includes(crate))
  )
    return name;
  for (const [owner, macros] of ecosystems)
    if ((!crate || owner === crate) && macros.includes(name)) return name;
  return;
}

type Operand = { tree: Trees; open: number; last: number };
function pattern({ tree: { tokens, ends }, open, last }: Operand) {
  let start: number | undefined;
  for (let i = open + 1; i < last; i++) {
    const token = tokens[i];
    if (!token) break;
    if (start !== undefined && ["if", ","].includes(token.value))
      return { start, end: token.start };
    if (token.value === ",") start = token.end;
    i = ends.get(i) ?? i;
  }
  if (start !== undefined) return { start, end: tokens[last]?.start ?? start };
  return;
}

function objectKeys({ tree: { tokens }, open, last, hidden }: Operand & { hidden: Range[] }) {
  for (let i = open + 1; i < last; i++) {
    const token = tokens[i];
    if (token?.value !== ":") continue;
    // A quoted or parenthesized JSON key does not introduce a Rust type annotation.
    const key = tokens[i - 1]?.value;
    if (key === "" || key === ")") hidden.push(token);
  }
}

type MacroArguments = {
  tree: Trees;
  call: Invocation;
  name: string;
  hidden: Range[];
  types: Range[];
};
export function argumentsOf({ tree, call, name, hidden, types }: MacroArguments) {
  const { open, last } = call;
  if (last === undefined || syntax.has(name)) {
    hidden.push(call);
    return false;
  }
  if (name === "json") objectKeys({ tree, open, last, hidden });
  if (name === "value_parser") types.push(call);
  if (name === "matches") {
    const range = pattern({ tree, open, last });
    if (range) hidden.push(range);
  }
  // Evaluated operands stay in the same lexical stream as ordinary Rust expressions.
  return true;
}

export function rustString(raw: string) {
  const verbatim = /^r(#*)"(.*)"\1$/su.exec(raw);
  if (verbatim) return verbatim[2];
  if (!/^"(?:[^"\\]|\\(?:["\\nrt'0]|x[0-7][a-fA-F\d]|u\{[a-fA-F\d_]+\}|\r?\n\s*))*"$/u.test(raw))
    return;
  const escapes = new Map(Object.entries({ n: "\n", r: "\r", t: "\t", "0": "\0" }));
  let valid = true;
  const text = raw
    .slice(1, -1)
    .replace(/\\(x[\da-fA-F]{2}|u\{[^}]+\}|\r?\n\s*|.)/gu, (escape: string) => {
      const key = escape.slice(1);
      if (key.includes("\n")) return "";
      if (key.length === 1) return escapes.get(key) ?? key;
      const hex = key.startsWith("x") ? key.slice(1) : key.slice(2, -1).replaceAll("_", "");
      const code = Number.parseInt(hex, 16);
      if (!hex || hex.length > 6 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
        valid = false;
        return "";
      }
      return String.fromCodePoint(code);
    });
  return valid ? text : undefined;
}
