import { parameters } from "../syntax/rust-token-trees.ts";
import { Scope, type Binding } from "../syntax/scopes.ts";
import type { Operations } from "./operation-log.ts";
import { member } from "../syntax/expression-references.ts";
import { rustExecution, type RustSyntax } from "../syntax/rust-macros.ts";

function symbolScope(log: Operations) {
  const root = new Scope();
  for (const symbol of log.file.symbols) {
    if (symbol.exported)
      log.expose(symbol, symbol.name, symbol.name, null, symbol.shape === "type");
    if (symbol.shape === "mod") root.names.set(symbol.name, { specifier: symbol.name, name: "*" });
  }
  return root;
}

function rustBindings(log: Operations) {
  const root = symbolScope(log);
  const references = new Map<number, Binding>();
  for (const edge of log.file.imports) {
    if (edge.declaration) continue;
    const specifier = edge.specifier;
    const name = specifier.slice(specifier.lastIndexOf(":") + 1);
    const local = edge.alias ?? name;
    const binding = { specifier, name };
    if (edge.reference) {
      const offset = (log.source.starts[edge.line - 1] ?? 0) + edge.column - 1;
      references.set(offset, binding);
      continue;
    }
    if (edge.module?.length) continue;
    if (name !== "*") root.names.set(local, binding);
    if (edge.kind === "reexport") log.expose(edge, name, local, binding);
  }
  return { root, references };
}

function rustScopes(root: Scope, code: string) {
  const params = parameters(code);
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

function rustCall(log: Operations, scope: Scope, start: number, path: string, reference?: Binding) {
  const callee = path.replace(/\s/gu, "").replaceAll("::", ".");
  if (/^(?:if|while|for|match|return|pub|fn|let|as|in)$/u.test(callee)) return;
  const [name = "", ...rest] = callee.split(".");
  let binding = scope.lookup(name);
  if (binding !== null && reference && !path.includes(".")) binding = reference;
  else if (binding && rest.length) binding = member(binding, rest.join("."));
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

export function rustOperations({ log, syntax }: { log: Operations; syntax: RustSyntax }) {
  const code = genericPaths(log, rustExecution(syntax));
  const { root, references } = rustBindings(log);
  const context = rustScopes(root, code);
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
    if (match[1]) rustCall(log, scope, match.index, match[1], references.get(match.index));
  }
  for (const dynamic of code.matchAll(/(?:\]|\))\s*\(|\b(?:dyn\s+Fn|asm!)\b/gu))
    log.source.gap(dynamic.index, "unsupported dynamic Rust invocation");
}
