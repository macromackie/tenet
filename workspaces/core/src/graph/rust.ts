import { Scope } from "./bindings.ts";
import { member, type Operations } from "./operations.ts";
import { usePaths, rustCode } from "./rust-declarations.ts";
export { rust, rustCode } from "./rust-declarations.ts";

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
