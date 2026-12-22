import { indexedData } from "./python-data.ts";
import { Scope } from "../syntax/scopes.ts";
import type { Operations } from "./operation-log.ts";
import { member } from "../syntax/expression-references.ts";
import { pythonCode } from "../syntax/python-declarations.ts";

function importedName(prefix: string, name: string, alias: string | undefined) {
  const namespace = !prefix || prefix.endsWith(".");
  const specifier = namespace ? prefix + name : prefix;
  const local = alias ?? (prefix ? name : (name.split(".")[0] ?? name));
  return { local, binding: { specifier, name: namespace ? "*" : name } };
}

function pythonImports(log: Operations, code: string, scope: Scope, offset = 0) {
  const pattern = /^(?:from[ \t]+([\w.]+)[ \t]+)?import[ \t]+(\([^)]*\)|[^;\r\n]+)/gmu;
  for (const match of code.matchAll(pattern)) {
    const prefix = match[1] ?? "";
    const list = match[2] ?? "";
    const start = offset + match.index + match[0].length - list.length;
    for (const spec of list.matchAll(/([\w.*]+)(?:\s+as\s+(\w+))?/gu)) {
      const name = spec[1];
      if (!name) continue;
      const { local, binding } = importedName(prefix, name, spec[2]);
      scope.names.set(local, binding);
      if (!offset && !local.startsWith("_"))
        log.expose(log.source.at(start + spec.index), name, local, binding);
    }
  }
}

function dotted(scope: Scope, path: string) {
  const [base = "", ...rest] = path.split(".");
  const binding = scope.lookup(base);
  if (binding && rest.length) return member(binding, rest.join("."));
  if (binding === undefined && /^(?:subprocess|urllib|os|requests|httpx|socket)\./u.test(path))
    return { specifier: null, name: path };
  return binding;
}

function pythonCalls(log: Operations, scope: Scope, line: string, offset: number, code: string) {
  const calls = /\b(?:def|class)\s+\w+|\b(\w+(?:[ \t]*\.[ \t]*\w+)*)[ \t]*\(/gu;
  for (const match of line.matchAll(calls)) {
    if (!match[1]) continue;
    const callee = match[1].replace(/\s/gu, "");
    if (/^(?:if|for|while|return|yield|assert|with|except|in|and|or|not|import)$/u.test(callee))
      continue;
    const start = offset + match.index;
    const binding = dotted(scope, callee);
    const mode =
      callee === "open" && binding === undefined
        ? openMode({ log, code, start, args: start + match[0].length })
        : undefined;
    if (callee === "getattr") log.source.gap(start, "dynamic Python attribute");
    log.invoke(start, callee, binding, mode);
  }
}

function parameters(parent: Scope, params: string) {
  const scope = new Scope(parent);
  for (const arg of params.split(",")) {
    const name = /^\s*\**(\w+)/u.exec(arg)?.[1];
    if (name) scope.names.set(name, null);
  }
  return scope;
}

function moduleScope(log: Operations, code: string) {
  const root = new Scope();
  pythonImports(log, code, root);
  for (const symbol of log.file.symbols) {
    if (symbol.column !== 1) continue;
    root.names.set(symbol.name, null);
    if (symbol.exported) log.expose(symbol, symbol.name, symbol.name);
  }
  return root;
}

function functionScopes(root: Scope) {
  const stack: { indent: number; scope: Scope }[] = [];
  return (indent: number, line: string) => {
    while ((stack.at(-1)?.indent ?? -1) >= indent) stack.pop();
    const parent = stack.at(-1)?.scope ?? root;
    const fn = /^\s*(?:async\s+)?def\s+\w+\s*\(([^)]*)\)/u.exec(line);
    if (!fn) return parent;
    const scope = parameters(parent, fn[1] ?? "");
    stack.push({ indent, scope });
    return scope;
  };
}

function assigned({ scope, path }: { scope: Scope; path: string }) {
  return /^\w+(?:\.\w+)*$/u.test(path) ? (dotted(scope, path) ?? null) : null;
}
type Assignment = { log: Operations; scope: Scope; line: string; start: number; code: string };
function bindAssignment({ log, scope, line, start, code }: Assignment) {
  const assignment = /^(\w+)\s*=(?!=)\s*(.*)$/u.exec(line);
  if (!assignment?.[1]) return;
  const name = assignment[1];
  const value = assignment[2]?.trim() ?? "";
  const path = value.replace(/\s/gu, "");
  const binding = assigned({ scope, path });
  if (/\w+\s*\[/u.test(value) && !indexedData({ log, start, name, value, code, scope }))
    log.source.gap(start, "dynamic Python binding");
  scope.names.set(name, binding);
  if (!scope.parent && !name.startsWith("_")) log.expose(log.source.at(start), name, name, binding);
}

export function pythonOperations(log: Operations) {
  const code = pythonCode(log.source);
  const root = moduleScope(log, code);
  const context = functionScopes(root);
  for (const [i, line] of code.split(/\r\n?|\n/u).entries()) {
    const offset = log.source.starts[i] ?? 0;
    const indent = line.search(/\S/u);
    if (indent < 0) continue;
    const scope = context(indent, line);
    if (/^\s+(?:from|import)\b/u.test(line)) {
      pythonImports(log, line.trim(), scope, offset + indent);
      if (line.includes("(")) log.source.gap(offset + indent, "multiline local Python import");
    }
    if (/^__all__\s*=|(?:\]|\))\s*\(/u.test(line))
      log.source.gap(offset + indent, "unsupported dynamic Python binding");
    for (const part of line.matchAll(/[^;]+/gu)) {
      const start = offset + part.index;
      pythonCalls(log, scope, part[0], start, code);
      bindAssignment({
        log,
        scope,
        line: part[0].trim(),
        start: start + part[0].search(/\S/u),
        code,
      });
    }
  }
}

function* argumentsOf({ code, start }: { code: string; start: number }) {
  let depth = 0;
  let arg = start;
  for (let i = start; i < code.length; i++) {
    const c = code.charAt(i);
    if ("([{".includes(c)) depth++;
    if (")]}".includes(c)) depth--;
    if (depth < 0 || (depth === 0 && c === ",")) {
      yield { start: arg, end: i };
      if (depth < 0) return;
      arg = i + 1;
    }
  }
}

type OpenCall = { log: Operations; code: string; start: number; args: number };
function openMode({ log, code, start, args }: OpenCall) {
  let index = 0;
  for (const arg of argumentsOf({ code, start: args })) {
    const text = log.source.text.slice(arg.start, arg.end).trim();
    const pos = index++;
    if (text.startsWith("*")) log.source.gap(start, "dynamic Python open arguments");
    const keyword = /^mode\s*=\s*/u.exec(text);
    if (!keyword && (pos !== 1 || /^\w+\s*=/u.test(text))) continue;
    const mode = text.slice(keyword?.[0].length ?? 0);
    if (!/^["'][rwaxtb+]+["']$/u.test(mode)) log.source.gap(start, "dynamic Python open mode");
    return /[wax+]/u.test(mode) ? "fs-write" : "call";
  }
  return "call";
}
