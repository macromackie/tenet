import type { Operations } from "./operations.ts";
import type { Source } from "./source.ts";
export function pythonCode(text: string, source?: Source) {
  return text.replace(
    /#[^\r\n]*|"""(?:\\[\s\S]|[^\\])*?(?:"""|$)|'''(?:\\[\s\S]|[^\\])*?(?:'''|$)|"(?:\\[\s\S]|[^"\\\r\n])*"?|'(?:\\[\s\S]|[^'\\\r\n])*'?/gu,
    (token: string, offset: number) => {
      if (token.startsWith("#")) return " ".repeat(token.length);
      const prefix = text.slice(Math.max(0, offset - 3), offset);
      if (/\b(?:fr?|rf)$/iu.test(prefix)) return interpolation(token, offset, source);
      // Keep a multiline string in one logical statement, even when its contents are dedented.
      return token.replace(/[^\r\n]/g, "_").replace(/_(?=\r\n?|\n)/gu, "\\");
    },
  );
}

function interpolation(token: string, offset: number, source?: Source) {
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

function* argumentsOf(code: string, start: number) {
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

export function openMode(log: Operations, code: string, start: number, args: number) {
  let index = 0;
  for (const arg of argumentsOf(code, args)) {
    const text = log.source.text.slice(arg.start, arg.end).trim();
    const pos = index++;
    if (text.startsWith("*")) log.source.gap(start, "dynamic Python open arguments");
    const keyword = /^mode\s*=\s*/u.exec(text);
    if (!keyword && (pos !== 1 || /^\w+\s*=/u.test(text))) continue;
    return modeValue(log, start, text.slice(keyword?.[0].length ?? 0));
  }
  return "call";
}

function modeValue(log: Operations, start: number, text: string) {
  const value = /^["']([rwaxtb+]+)["']$/u.exec(text);
  if (!value) log.source.gap(start, "dynamic Python open mode");
  return /[wax+]/u.test(value?.[1] ?? "") ? "fs-write" : "call";
}
