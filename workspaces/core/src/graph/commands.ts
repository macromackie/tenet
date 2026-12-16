import { posix } from "node:path";
import { Visitor, type CallExpression, type Program } from "oxc-parser";
import type { Span } from "./model.ts";
import { Source } from "./source.ts";
import { syntaxScopes } from "./scopes.ts";

export type Command = {
  at: Span;
  cwd: string;
  argv: string[];
  suppressed: boolean;
};

export function task(cwd: string, manager: string, name: string) {
  return [manager, cwd, name].join(":");
}

function unquote(token: string) {
  return token.replace(/"[^"]*"|'[^']*'/gu, (part) => part.slice(1, -1));
}

function unwrap(argv: string[]) {
  while (/^(?:exec|env|command|npx|bunx|uv|[\w]+=[\s\S]*)$/u.test(argv[0] ?? "")) {
    if (argv.shift() === "uv" && argv[0] === "run") argv.shift();
  }
  if (argv[0] === "mise" && argv[1] === "exec" && argv.includes("--"))
    argv.splice(0, argv.indexOf("--") + 1);
  if (argv[0] === "bun") bunFlags(argv);
  return argv;
}

function bunFlags(argv: string[]) {
  if (argv[1] === "--bun") argv.splice(0, 2);
  else if (argv[1] === "--no-env-file") argv.splice(1, 1);
}
const lex = /(?:[^\s;|&'"]+|"[^"]*"|'[^']*')+|&&|\|\||[;|&]/gu;
function directory(cwd: string, argv: string[]) {
  return argv[0] === "cd" && argv[1] ? posix.join(cwd, argv[1]) : cwd;
}
export function shell(text: string, at: Span, dir = ".", ignored = false) {
  const commands: Command[] = [];
  let cwd = dir;
  for (const [i, line] of text.split("\n").entries()) {
    let words: string[] = [];
    for (const token of (line + " ;").matchAll(lex)) {
      if (token[0].startsWith("#")) break;
      if (!/^[;|&]+$/u.test(token[0])) {
        words.push(unquote(token[0]));
        continue;
      }
      const argv = unwrap(words);
      words = [];
      if (!argv.length) continue;
      cwd = directory(cwd, argv);
      const tail = line.slice(token.index);
      const suppressed = ignored || /^\|\|\s*(?:true|:|exit\s+0)(?:\s|;|$)/u.test(tail);
      commands.push({ at: { ...at, line: at.line + i }, cwd, argv, suppressed });
    }
    if (words.length)
      commands.push({
        at: { ...at, line: at.line + i },
        cwd,
        argv: unwrap(words),
        suppressed: ignored,
      });
  }
  return commands;
}

function child(node: CallExpression, scopes: ReturnType<typeof syntaxScopes>) {
  const expr = node.callee;
  if (expr.type === "Identifier") {
    const ref = scopes.at(expr).lookup(expr.name);
    if (ref?.specifier?.endsWith("child_process")) return ref.name;
    if (ref === undefined) return expr.name;
  }
  if (
    expr.type === "MemberExpression" &&
    expr.property.type === "Identifier" &&
    expr.object.type === "Identifier"
  ) {
    return processOwner(expr.object, scopes) ? expr.property.name : "";
  }
  return "";
}

function processOwner(
  expr: import("oxc-parser").IdentifierReference,
  scopes: ReturnType<typeof syntaxScopes>,
) {
  const ref = scopes.at(expr).lookup(expr.name);
  return (expr.name === "Bun" && ref === undefined) || ref?.specifier?.endsWith("child_process");
}
function arg(value: CallExpression["arguments"][number] | null) {
  if (value?.type === "Literal" && typeof value.value === "string") return value.value;
  if (value?.type === "TemplateLiteral") return value.quasis.map((q) => q.value.raw).join("$");
  return "$";
}

function subprocess(node: CallExpression, scopes: ReturnType<typeof syntaxScopes>) {
  const name = child(node, scopes);
  if (!/^(?:spawn|execFile|exec|fork)(?:Sync)?$/u.test(name)) return;
  const [first, second] = node.arguments;
  if (!first) return;
  if (first.type === "ArrayExpression") return first.elements.map(arg);
  if (/^exec(?:Sync)?$/u.test(name)) return arg(first);
  const args = second?.type === "ArrayExpression" ? second.elements.map(arg) : [];
  return [arg(first), ...args];
}

export function subprocesses(path: string, text: string, program: Program) {
  const source = new Source(path, text);
  const scopes = syntaxScopes(program);
  const commands: Command[] = [];
  function capture(node: import("oxc-parser").ArrayExpression) {
    const argv = unwrap(node.elements.map(arg));
    commands.push({ argv, cwd: ".", at: source.at(node.start), suppressed: false });
  }
  new Visitor({
    AssignmentExpression(node) {
      if (
        node.left.type === "Identifier" &&
        node.left.name === "argv" &&
        node.right.type === "ArrayExpression"
      )
        capture(node.right);
    },
    CallExpression(node) {
      const argv = subprocess(node, scopes);
      if (!argv) return;
      const at = source.at(node.start);
      if (typeof argv === "string") commands.push(...shell(argv, at));
      else commands.push({ argv: unwrap(argv), cwd: ".", at, suppressed: false });
    },
    Property(node) {
      if (node.key.type !== "Identifier" || !["command", "cmd"].includes(node.key.name)) return;
      if (node.value.type !== "ArrayExpression") return;
      capture(node.value);
    },
  }).visit(program);
  return commands;
}

export function taskName({ argv, cwd }: Command) {
  const [bin, sub, id] = argv;
  if (!bin || !sub) return;
  if (bin === "bun" && sub === "test") return;
  const name = sub === "run" ? (id ?? "$") : sub;
  if (bin === "mise") return task(cwd, bin, name);
  if (!/^(?:bun|npm|pnpm|yarn)$/u.test(bin)) return;
  return task(cwd, "package", name);
}

function script(args: string[]) {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a || a === "run" || a === "--") continue;
    if (/^(?:--loader|--require|-r|--import|--cwd|--config)$/u.test(a)) {
      i++;
      continue;
    }
    if (!a.startsWith("-")) return a;
  }
  return;
}
export function entry({ argv, cwd }: Command) {
  const [bin, ...args] = argv;
  if (!bin) return;
  const interpreter = /^(?:bun|node|deno|tsx|ts-node|python[\d.]*|bash|sh|zsh|source|\.)$/u.test(
    bin,
  );
  let file: string | undefined = bin;
  if (interpreter) {
    if (args.some((a) => /^(?:-[ec]|--eval)$/u.test(a))) return;
    file = script(args);
  }
  if (!file) return;
  if (!interpreter && !/^(?:\.?\.?\/|[\w.-]+\/|\$)/u.test(file)) return;
  const path = posix.join(cwd, file);
  if (/[\x24`*?]/u.test(path)) return { dynamic: path };
  return { path };
}

export function matches(path: string, cwd: string, pattern: string) {
  const target = posix.join(cwd, pattern).replace(/\/$/u, "");
  return (
    target === "." ||
    path === target ||
    path.startsWith(target + "/") ||
    new Bun.Glob(target).match(path)
  );
}
