import { assignments, Branches, type Branch, type Frame } from "./shell-branches.ts";
import { directory, effectiveDirectory } from "./mise-discovery.ts";
import { posix } from "node:path";
import type { Span } from "../syntax/file-schema.ts";

export type Command = {
  at: Span;
  cwd: string;
  argv: string[];
  suppressed: boolean;
  branches?: readonly Branch[];
  dependency?: boolean;
  env?: Record<string, string>;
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

export function unwrap(argv: string[]) {
  while (argv.length) {
    const bin = argv[0] ?? "";
    if (bin === "mise" && argv[1] === "exec" && argv.includes("--"))
      argv.splice(0, argv.indexOf("--") + 1);
    else if (/^(?:exec|env|command|npx|bunx|uv|[\w]+=[\s\S]*)$/u.test(bin)) {
      argv.shift();
      options(bin, argv);
    } else break;
  }
  if (argv[0] === "bun") {
    if (argv[1] === "--bun") argv.splice(0, 2);
    else if (argv[1] === "--no-env-file") argv.splice(1, 1);
  }
  return argv;
}
const lex =
  /\d*(?:<<<|<<-?|<&|<>|>>|>&|>\||[<>])|&&|\|\||\|&|&>>?|;;|[;|&()]|(?:\\.|\$\([^()]*\)|\$(?!\()|[^\s;$|&()'"<>\\]+|"(?:\\.|[^"\\])*"|'[^']*')+/gu;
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
    } else if (/^[;|&()]+$/u.test(raw)) {
      yield { words, redirects, tail: line.slice(token.index) };
      if (["(", ")", ";;"].includes(raw)) yield { words: [raw], redirects: [], tail: "" };
      words = [];
      redirects = [];
    } else words.push(raw);
  }
  yield { words, redirects, tail: "" };
}

function offset({ path, line, column }: Span, lines: number): Span {
  return { path, line: line + lines, column };
}

function consume(lines: string[], start: number, item: Redirect, at: Span, gaps: string[]) {
  const body: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const line = item.op === "<<-" ? raw.replace(/^\t+/u, "") : raw;
    if (line === item.word) {
      item.body = {
        text: body.join("\n"),
        at: offset(at, start),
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
  const suppressed = command.suppressed || /^\|\|\s*(?:true|:|exit\s+0)(?:\s|;|\)|$)/u.test(tail);
  return { command: { ...command, suppressed }, redirects, pipe: /^\|(?!\|)/u.test(tail) };
}

function openQuote({ line, quote = "" }: { line: string; quote?: string }) {
  for (const match of line.matchAll(/\\.|["']|(?:^|\s)#/gu)) {
    const token = match[0];
    if (!quote && token.endsWith("#")) break;
    if (token.startsWith("\\") && quote !== "'") continue;
    const c = token.slice(-1);
    if (c === quote) quote = "";
    else if (!quote && /["']/u.test(c)) quote = c;
  }
  return quote;
}

type SourceLine = { lines: string[]; start: number };
function continued({ lines, start: i }: SourceLine) {
  let line = lines[i] ?? "";
  while (line.endsWith("\\") && i + 1 < lines.length) line = line.slice(0, -1) + lines[++i];
  return { line, end: i };
}

function logicalLine(input: SourceLine) {
  const { lines } = input;
  let { line, end: i } = continued(input);
  let quote = openQuote({ line });
  while (quote && i + 1 < lines.length) {
    const next = lines[++i] ?? "";
    line += "\n" + next;
    quote = openQuote({ line: next, quote });
  }
  if (/^\s*\w+=\(/u.test(line)) {
    while (!/\)\s*$/u.test(lines[i] ?? "") && i + 1 < lines.length) i++;
    return { line: "", end: i };
  }
  return { line, end: i };
}
type Instruction = { words: string[]; at: Span; redirects: Redirect[]; tail: string };

type Loop = { start: number; name: string; values: string[]; next: number };

function scriptDirectory({ line, path }: { line: string; path: string }) {
  const pattern = /^(\s*\w+=)"?\$\(cd "\$\(dirname "\$0"\)((?:\/\.\.)*)" && pwd\)"?\s*$/u;
  const match = pattern.exec(line);
  if (!match || !/\.(?:sh|bash|zsh)$|(?:^|\/)mise-tasks\//u.test(path)) return line;
  const dir = posix.normalize(posix.dirname(path) + match[2]);
  return match[1] + '"$GITHUB_WORKSPACE/' + dir + '"';
}

function instructions({ text, at, gaps }: { text: string; at: Span; gaps: string[] }) {
  const list: Instruction[] = [];
  const lines = text.split(/\r?\n/u);
  for (let i = 0; i < lines.length; i++) {
    const site = offset(at, i);
    const { line, end } = logicalLine({ lines, start: i });
    i = end;
    for (const item of simpleCommands(header(scriptDirectory({ line, path: at.path })))) {
      if (item.words[0] === "do") item.words.shift();
      if (item.words.length || item.redirects.length) list.push({ ...item, at: site });
      for (const r of item.redirects)
        if (/^<<-?$/u.test(r.op)) i = consume(lines, i + 1, r, at, gaps);
    }
  }
  return list;
}

function expand({ words, vars }: { words: string[]; vars: Frame["vars"] }) {
  return words.map((word) => {
    let size = 0;
    const replaced = word.replace(
      /'[^']*'|\\.|\$(?:\{(\w+)\}|(\w+))/gu,
      (match, braced: string, plain: string) => {
        const value = vars.get(braced ?? plain) ?? match;
        size += value.length;
        return size > 16384 ? "$" : value;
      },
    );
    return unquote(replaced);
  });
}
function assign({ frame, args }: { frame: Frame; args: string[] }) {
  const assignments = args[0] === "export" ? args.slice(1) : args;
  if (!assignments.length || !assignments.every((word) => /^[a-zA-Z_]\w*=/u.test(word)))
    return false;
  for (const word of assignments) {
    const i = word.indexOf("=");
    frame.vars.set(word.slice(0, i), word.slice(i + 1));
  }
  return true;
}
type Step = { frame: Frame; item: Instruction; args: string[]; ignored: boolean; gaps: string[] };
function execute({ frame, item, args, ignored, gaps }: Step) {
  const { at, redirects, tail } = item;
  if (assign({ frame, args })) return;
  const env = assignments(args);
  const argv = unwrap(args);
  const prior = frame.cwd;
  if (argv[0] === "cd") frame.cwd = directory(prior, argv[argv[1] === "--" ? 2 : 1] ?? "") ?? "$";
  const cwd = effectiveDirectory(argv, frame.cwd) ?? "$";
  if (cwd === "$" && prior !== "$")
    gaps.push(at.path + ":" + at.line + " unresolved working directory");
  const command: Command = { argv: unwrap(argv), cwd, at, suppressed: ignored };
  if (Object.keys(env).length) command.env = env;
  return step(command, redirects, tail);
}

type Iteration = { i: number; loops: Loop[]; frame: Frame; args: string[] };
function iterate({ i, loops, frame, args }: Iteration) {
  const [op, name, keyword, ...values] = args;
  if (op === "for") {
    if (!name || keyword !== "in") return i;
    loops.push({ start: i, name, values, next: 1 });
    frame.vars.set(name, values[0] ?? "$");
  } else {
    const loop = loops.at(-1);
    if (!loop) return i;
    const value = loop.values[loop.next++];
    if (value === undefined) loops.pop();
    else {
      frame.vars.set(loop.name, value);
      return loop.start;
    }
  }
  return i;
}
export function shellSteps(text: string, at: Span, dir: string, ignored: boolean) {
  const steps: Simple[] = [],
    gaps: string[] = [];
  const list = instructions({ text, at, gaps });
  const parents: Frame[] = [],
    loops: Loop[] = [];
  let frame: Frame = { cwd: dir, vars: new Map() };
  const branches = new Branches(at.path + ":" + at.line);
  let budget = list.length + 4096;
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item) continue;
    if (--budget < 0) {
      gaps.push(at.path + ":" + item.at.line + " shell expansion limit");
      break;
    }
    const args = expand({ words: item.words, vars: frame.vars });
    const condition = /^(if|elif)$/u.test(String(args[0]));
    if (branches.consume(args, frame)) continue;
    const [op] = args;
    if (op === "(") {
      parents.push(frame);
      frame = { cwd: frame.cwd, vars: new Map(frame.vars) };
    } else if (op === ")") frame = pop(parents, frame);
    else if (/^(for|done)$/u.test(String(op))) i = iterate({ i, loops, frame, args });
    else {
      const result = execute({ frame, item, args, ignored, gaps });
      if (!result) continue;
      branches.annotate(result.command, condition);
      steps.push(result);
    }
  }
  return { steps, gaps: [...new Set(gaps)] };
}

export function shell(text: string, at: Span, dir = ".", ignored = false) {
  return shellSteps(text, at, dir, ignored)
    .steps.map((s) => s.command)
    .filter((c) => c.argv.length);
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

function pop(parents: Frame[], frame: Frame) {
  return parents.pop() ?? frame;
}
