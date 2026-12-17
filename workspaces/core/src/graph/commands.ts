import { directory, effectiveDirectory } from "./mise-discovery.ts";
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
  context?: { job: string; matrix: string; predicate: string; artifacts: string; runner: string };
};

export function task(cwd: string, manager: string, name: string) {
  return [manager, cwd, name].join(":");
}

function unquote(token: string) {
  return token.replace(/"(?:\\.|[^"\\])*"|'[^']*'|\\./gu, (part) => {
    if (part.startsWith("\\")) return part.slice(1);
    const text = part.slice(1, -1);
    return part.startsWith('"') ? text.replace(/\\(["\\$])/gu, "$1") : text;
  });
}

function options(bin: string, argv: string[]) {
  if (bin === "uv" && argv[0] === "run") argv.shift();
  if (bin === "env") {
    while (/^(-i|--ignore-environment|-u|--unset)$/u.test(argv[0] ?? ""))
      argv.splice(0, /unset|-u/u.test(argv[0] ?? "") ? 2 : 1);
  }
  if (argv[0] === "--") argv.shift();
}

function unwrap(argv: string[]) {
  while (argv.length) {
    const bin = argv[0] ?? "";
    if (bin === "mise" && argv[1] === "exec" && argv.includes("--"))
      argv.splice(0, argv.indexOf("--") + 1);
    else if (/^(?:exec|env|command|npx|bunx|uv|[\w]+=[\s\S]*)$/u.test(bin)) {
      argv.shift();
      options(bin, argv);
    } else break;
  }
  if (argv[0] === "bun") bunFlags(argv);
  return argv;
}

function bunFlags(argv: string[]) {
  if (argv[1] === "--bun") argv.splice(0, 2);
  else if (argv[1] === "--no-env-file") argv.splice(1, 1);
}
const lex =
  /\d*(?:<<<|<<-?|<&|<>|>>|>&|>\||[<>])|&&|\|\||\|&|&>>?|[;|&]|(?:\\.|[^\s;|&'"<>\\]+|"(?:\\.|[^"\\])*"|'[^']*')+/gu;
const redirect = /^(\d*)([<>]|<<<|<<-?|<&|<>|>>|>&|>\||&>>?)$/u;
export type Redirect = {
  fd: string;
  op: string;
  word: string;
  body?: { text: string; at: Span; endLine: number };
};
type Simple = { command: Command; redirects: Redirect[]; pipe: boolean };

function redirection(op: string, fd: string | undefined, operand: string) {
  return { fd: fd || (op.startsWith("<") ? "0" : "1"), op, word: unquote(operand) };
}
function header(line: string) {
  // A command substitution can wrap the whole interpreter invocation.
  const command =
    /^\s*(?:[\w]+=|(?:echo|printf|export)\s+(?:[\w]+=)?)?"?\$\((?!\()([^)]*<<[^)]*)$/u.exec(line);
  return command?.[1] ?? line;
}

function* simpleCommands(line: string) {
  const tokens = line.replace(/\$\(\([^()]*\)\)/gu, "$").matchAll(lex);
  let words: string[] = [];
  let redirects: Redirect[] = [];
  for (const token of tokens) {
    const raw = token[0];
    if (raw.startsWith("#")) break;
    const match = redirect.exec(raw);
    if (match?.[2]) {
      const op = match[2];
      const operand = tokens.next().value?.[0];
      if (operand !== undefined) redirects.push(redirection(op, match[1], operand));
    } else if (/^[;|&]+$/u.test(raw)) {
      yield { argv: unwrap(words), redirects, tail: line.slice(token.index) };
      words = [];
      redirects = [];
    } else words.push(unquote(raw));
  }
  if (words.length || redirects.length) yield { argv: unwrap(words), redirects, tail: "" };
}

function consume(lines: string[], start: number, item: Redirect, at: Span, gaps: string[]) {
  const body: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const line = item.op === "<<-" ? raw.replace(/^\t+/u, "") : raw;
    if (line === item.word) {
      item.body = {
        text: body.join("\n"),
        at: { ...at, line: at.line + start },
        endLine: at.line + i - 1,
      };
      return i;
    }
    body.push(line);
  }
  gaps.push(at.path + ":" + (at.line + start - 1) + " unterminated heredoc");
  return lines.length;
}

function step(command: Command, redirects: Redirect[], tail: string) {
  const suppressed = command.suppressed || /^\|\|\s*(?:true|:|exit\s+0)(?:\s|;|$)/u.test(tail);
  return { command: { ...command, suppressed }, redirects, pipe: /^\|(?!\|)/u.test(tail) };
}

function logicalLine(lines: string[], i: number) {
  let line = lines[i] ?? "";
  while (line.endsWith("\\") && i + 1 < lines.length) line = line.slice(0, -1) + lines[++i];
  if (/^\s*\w+=\(/u.test(line)) {
    while (!/\)\s*$/u.test(lines[i] ?? "") && i + 1 < lines.length) i++;
    return { line: "", end: i };
  }
  return { line, end: i };
}
function changeDirectory(cwd: string, argv: string[]) {
  if (argv[0] !== "cd") return cwd;
  return directory(cwd, argv[1] ?? "") ?? "$";
}
export function shellSteps(text: string, at: Span, dir: string, ignored: boolean) {
  const steps: Simple[] = [];
  const gaps: string[] = [];
  let cwd = dir;
  const lines = text.split(/\r?\n/u);
  for (let i = 0; i < lines.length; i++) {
    const site = { ...at, line: at.line + i };
    const { line, end } = logicalLine(lines, i);
    i = end;
    const pending: Redirect[] = [];
    for (const { argv, redirects, tail } of simpleCommands(header(line))) {
      pending.push(...redirects.filter((r) => /^<<-?$/u.test(r.op)));
      cwd = changeDirectory(cwd, argv);
      const effective = effectiveDirectory(argv, cwd);
      if (!effective || effective === "$") {
        gaps.push(at.path + ":" + site.line + " unresolved working directory");
        continue;
      }
      steps.push(
        step(
          { argv: unwrap(argv), cwd: effective, at: site, suppressed: ignored },
          redirects,
          tail,
        ),
      );
    }
    for (const item of pending) i = consume(lines, i + 1, item, at, gaps);
  }
  return { steps, gaps };
}

export function shell(text: string, at: Span, dir = ".", ignored = false) {
  return shellSteps(text, at, dir, ignored)
    .steps.map((s) => s.command)
    .filter((c) => c.argv.length);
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
    if (a === "-") return;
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
