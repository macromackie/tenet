import { Scope } from "./bindings.ts";
import { member, type Operations } from "./operations.ts";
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

function usePaths(
  s: Source,
  start: number,
  tree: string,
  bind: (path: string, alias: string | undefined) => void,
) {
  const stack: string[] = [];
  let prefix = "";
  for (const item of tree.split(/([{},])/u)) {
    if (item === "{") {
      if (stack.length >= 64) return s.gap(start, "Rust use tree exceeds nesting limit");
      stack.push(prefix);
      prefix = "";
    } else if (item === "}") stack.pop();
    else if (item !== ",") {
      prefix = item.replace(/\s+as\s+\w+/u, "").replace(/\s/gu, "");
      if (!prefix || prefix.endsWith("::")) continue;
      const path = (stack.join("") + prefix).replace(/::self$/u, "");
      if (!/^(?:::)?[\w*]+(?:::[\w*]+){0,63}$/u.test(path)) {
        s.gap(start, "unsupported Rust use path");
        continue;
      }
      bind(path, /\s+as\s+(\w+)/u.exec(item)?.[1]);
    }
  }
}

function imports(s: Source, code: string) {
  for (const item of code.matchAll(/\b(use|extern\s+crate)\s+([^;]+);/gu)) {
    usePaths(s, item.index, item[2] ?? "", (path) => {
      s.edge(item.index, path);
      for (const part of path.split("::")) s.effect(part);
    });
  }
  for (const match of code.matchAll(
    /\b(?:include(?:_str|_bytes)?|macro_rules|\w+)\s*!\s*(?:\w+\s*)?[({[]/gu,
  )) {
    if (
      /^(?:include|macro_rules)/u.test(match[0]) ||
      !/^(?:println|print|format|vec|assert\w*|dbg|panic|todo|unreachable)\s*!/u.test(match[0])
    ) {
      s.gap(match.index, "unsupported Rust macro " + match[0].trim());
    }
  }
  for (const item of code.matchAll(/#\s*\[\s*path\s*=/gu))
    s.gap(item.index, "unsupported Rust module path attribute");
  for (const item of code.matchAll(/\b\w+(?=\s*(?:::|\())/gu)) s.effect(item[0]);
}

function implName(header: string) {
  const target = header.split(/\s+for\s+/u).at(-1) ?? "";
  return /^(?:<[^>]*>\s*)?(?:\w+::)*(\w+)/u.exec(target.trim())?.[1];
}

function declarationName(header: string) {
  return /^\s*(\w+)/u.exec(header)?.[1];
}

export function rust(s: Source) {
  const code = rustCode(s.text);
  imports(s, code);
  const ends = delimiters(s, code);
  const declaration =
    /(?:^|(?<=[;{}\]]))\s*(?:(pub(?:\s*\([^)]*\))?)\s+)?(?:async\s+|unsafe\s+|extern\s+|const\s+(?=fn\b))*(fn|struct|enum|trait|impl|mod|type|const)\b([^;{}]*)([;{])/gu;
  for (const item of code.matchAll(declaration)) {
    const [, visibility, shape, header, delimiter] = item;
    const start = item.index + item[0].length - item[0].trimStart().length;
    const boundary = item.index + item[0].length;
    const end = delimiter === "{" ? ends.get(boundary - 1) : boundary;
    if (!shape || !end) continue;
    const body = header ?? "";
    const name = shape === "impl" ? implName(body) : declarationName(body);
    if (!name) {
      s.gap(start, "unsupported Rust " + shape);
      continue;
    }
    s.symbol(name, shape, visibility === "pub", start, end);
    if (shape === "mod" && delimiter === ";") s.edge(start, name);
  }
  s.imports.sort((a, b) => a.line - b.line || a.column - b.column);
}

function rustBindings(log: Operations, code: string) {
  const root = new Scope();
  for (const symbol of log.file.symbols) {
    if (symbol.exported)
      log.expose(symbol, symbol.name, symbol.name, null, symbol.shape === "type");
    if (symbol.shape === "mod") root.names.set(symbol.name, { specifier: symbol.name, name: "*" });
  }
  for (const match of code.matchAll(/\b(pub\s+)?use\s+([^;]+);/gu)) {
    const start = match.index + (match[1]?.length ?? 0);
    usePaths(log.source, start, match[2] ?? "", (specifier, alias) => {
      const name = specifier.split("::").at(-1) ?? specifier;
      const local = alias ?? name;
      const binding = { specifier, name };
      if (name === "*") log.source.gap(start, "unsupported Rust wildcard binding");
      else root.names.set(local, binding);
      if (match[1]) log.expose(log.source.at(start), name, local, binding);
    });
  }
  return root;
}

function rustScopes(root: Scope, code: string) {
  const params = new Map<number, string[]>();
  for (const header of code.matchAll(/\bfn\s+\w+[^;{(]*\(([^;{}]*)\)[^;{)]*\{/gu)) {
    const names = (header[1] ?? "").matchAll(/\b(\w+)\s*:(?!:)/gu);
    params.set(
      header.index + header[0].length - 1,
      Array.from(names, (m) => m[1] ?? ""),
    );
  }
  let scope = root;
  return (token: RegExpExecArray) => {
    if (token[0] === "{") {
      scope = new Scope(scope);
      for (const name of params.get(token.index) ?? []) scope.names.set(name, null);
    }
    if (token[0] === "}") scope = scope.parent ?? root;

    return scope;
  };
}

function rustCall(log: Operations, scope: Scope, start: number, path: string) {
  const callee = path.replace(/\s/gu, "").replaceAll("::", ".");
  if (/^(?:if|while|for|match|return|pub|fn|let|as|in)$/u.test(callee)) return;
  const [name = "", ...rest] = callee.split(".");
  let binding = scope.lookup(name);
  if (binding && rest.length) binding = member(binding, rest.join("."));
  log.invoke(start, callee, binding);
}

function genericPaths(log: Operations, code: string) {
  const masked = code.replace(/::\s*<[\w\s,:&'[\]]+>(?=\s*[(;])/gu, (part) =>
    part.replace(/[^\r\n]/g, " "),
  );
  for (const item of masked.matchAll(/::\s*</gu))
    log.source.gap(item.index, "unsupported Rust generic path");
  return masked;
}

function letBinding(
  log: Operations,
  scope: Scope,
  code: string,
  token: RegExpExecArray,
  name: string,
) {
  const start = token.index + token[0].length;
  const expr = code
    .slice(start)
    .match(/^\s*(?::[^=;]+)?=\s*([^;]+)/u)?.[1]
    ?.trim();
  const path = expr?.replace(/\s/gu, "").replaceAll("::", ".");
  if (!path || !/^\w+(?:\.\w+)*$/u.test(path)) {
    if (expr && /\w+\s*\[|\b(?:if|match)\b/u.test(expr))
      log.source.gap(start, "dynamic Rust binding");
    scope.names.set(name, null);
    return;
  }
  bindPath(scope, name, path);
}

function bindPath(scope: Scope, name: string, path: string) {
  const [base = "", ...rest] = path.split(".");
  const binding = scope.lookup(base);
  if (binding && rest.length) scope.names.set(name, member(binding, rest.join(".")));
  else if (binding === undefined && rest.length)
    scope.names.set(name, { specifier: null, name: path });
  else scope.names.set(name, binding ?? null);
}

export function rustOperations(log: Operations) {
  const code = genericPaths(log, rustCode(log.source.text));
  const context = rustScopes(rustBindings(log, code), code);
  const tokens =
    /\bunsafe\s*(?=\{|(?:extern\s+)?fn\s+\w)|\b(?:fn|struct|enum)\s+\w+|\b(\w+(?:\s*(?:::|\.)\s*\w+)*)\s*\(|[{}]|\blet\s+(?:mut\s+)?(\w+)/gu;
  for (const match of code.matchAll(tokens)) {
    const scope = context(match);
    if (match[2]) letBinding(log, scope, code, match, match[2]);
    if (match[0].trim() === "unsafe") {
      const block = code[match.index + match[0].length] === "{";
      log.record(match.index, "unsafe-block", block ? "unsafe" : "unsafe fn", null);
      continue;
    }
    if (match[1]) rustCall(log, scope, match.index, match[1]);
  }
  for (const dynamic of code.matchAll(/(?:\]|\))\s*\(|\b(?:dyn\s+Fn|asm!)\b/gu))
    log.source.gap(dynamic.index, "unsupported dynamic Rust invocation");
}
