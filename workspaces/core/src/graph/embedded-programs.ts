import { rustExecution } from "./rust-macros.ts";
import { tokenize, type Token } from "./rust-tokens.ts";
import { Source } from "./source.ts";
import { trees } from "./rust-token-trees.ts";

import type { Span } from "./model.ts";
import { posix } from "node:path";
import { shellSteps, type Redirect, type Command } from "./commands.ts";

export type EmbeddedProgram = {
  at: Span;
  language: string;
  body: string;
  substantial: boolean;
  checked: boolean;
  endLine: number;
};
const interpreter = /^(?:python[\d.]*|node|bun|ruby|perl|deno|bash|zsh|sh)$/u;

function substantial(body: string) {
  return (
    /\b(?:def|function|class|for|while|elif|switch|case|if|JSON\.parse|json\.loads?|open|writeFile\w*|unlink|publish|gzip|tarfile|zipfile|shutil|pathlib)\b|=>/u.test(
      body,
    ) || body.split("\n").filter((line) => /^\s*[^\s#]/u.test(line)).length >= 8
  );
}

function flagWidth(bin: string, arg: string) {
  if ((bin === "deno" || bin === "bun") && arg === "run") return 1;
  if (/^(?:-r|--require|--import|--loader|--config|-X|-W)$/u.test(arg)) return 2;
  if (/^(?:--input-type=.+|--experimental-[\w=-]+|--no-[\w-]+|--strict)$/u.test(arg)) return 1;
  if (bin.startsWith("python") && /^-[uBIEOSqvx]+$/u.test(arg)) return 1;
  if (/^(?:ba|z)?sh$/u.test(bin) && /^-[euxs]+$/u.test(arg)) return 1;
  return 0;
}

function programArgument(argv: string[], bin: string) {
  for (let i = 1; i < argv.length;) {
    const arg = argv[i] ?? "";
    if (arg === "--") return i + 1;
    const width = flagWidth(bin, arg);
    if (!width) return i;
    i += width;
  }
  return argv.length;
}
function stdin(argv: string[], bin: string) {
  if (!interpreter.test(bin)) return;
  const first = argv[programArgument(argv, bin)];
  if (first === "-") return bin;
  if (!first && !/^(?:deno|bun)$/u.test(bin)) return bin;
  return;
}

function passThrough(bin: string, argv: string[]) {
  return bin === "cat" && (!argv[1] || argv.includes("-"));
}

type Document = Redirect["body"];
function descriptors(input: Document, redirects: Redirect[]) {
  const files = new Map<string, Document>([["0", input]]);
  for (const item of redirects) {
    const { fd, op, word, body } = item;
    if (op === "<&" || op === ">&") files.set(fd, files.get(word));
    else files.set(fd, body);
  }
  return files;
}

function heredocs(parsed: ReturnType<typeof shellSteps>, programs: EmbeddedProgram[]) {
  let input: Document;
  for (const { command, redirects, pipe } of parsed.steps) {
    const { argv, at } = command;
    const files = descriptors(input, redirects);
    const doc = files.get("0");
    input = undefined;
    if (!doc) continue;
    const bin = posix.basename(argv[0] ?? "");
    if (pipe && !files.has("1") && passThrough(bin, argv)) input = doc;
    if (/[\x24\x60]/u.test(bin))
      parsed.gaps.push(at.path + ":" + at.line + " dynamic heredoc consumer");
    const language = stdin(argv, bin);
    if (language)
      programs.push({
        language,
        at: doc.at,
        body: doc.text,
        endLine: doc.endLine,
        substantial: substantial(doc.text),
        checked: false,
      });
  }
}

export function payload(text: string, at: Span, cwd: string, ignored = false, language = "sh") {
  const programs: EmbeddedProgram[] = [];
  const lines = text.split("\n");
  if (!/^(?:ba|z)?sh\b/u.test(language)) {
    programs.push({
      at,
      language,
      body: text,
      substantial: substantial(text),
      checked: false,
      endLine: at.line + lines.length - 1,
    });
    return { commands: [], programs, gaps: new Array<string>() };
  }
  const parsed = shellSteps(text, at, cwd, ignored);
  heredocs(parsed, programs);
  const { gaps } = parsed;
  const commands = parsed.steps.map((s) => s.command).filter((c) => c.argv.length);
  inline(commands, programs);
  return { commands, programs, gaps };
}
function inline(commands: Command[], programs: EmbeddedProgram[]) {
  for (const { argv, at: site } of commands) {
    const lang = posix.basename(argv[0] ?? "");
    if (!interpreter.test(lang)) continue;
    const flag = programArgument(argv, lang);
    if (!/^(-e|-c|--eval)$/u.test(argv[flag] ?? "") || argv[flag - 1] === "--") continue;
    const code = argv[flag + 1] ?? "";
    programs.push({
      at: site,
      language: lang,
      body: code,
      substantial: substantial(code),
      checked: false,
      endLine: site.line,
    });
  }
}

function literal(text: string, token: Token | undefined) {
  if (!token || token.value !== "") return;
  const raw = text.slice(token.start, token.end);
  const m = /^r(#*)"(.*)"\1$/su.exec(raw);
  if (m) return m[2];
  if (!raw.startsWith('"')) return;
  return raw
    .slice(1, -1)
    .replace(/\\\r?\n\s*/gu, "")
    .replace(/\\n/gu, "\n")
    .replace(/\\"/gu, '"');
}

function argumentMethod(tokens: Token[], i: number) {
  return tokens[i]?.value === "." && /^args?$/u.test(tokens[i + 1]?.value ?? "");
}
function argumentsFor(
  tokens: Token[],
  ends: Map<number, number>,
  i: number,
  resolve: (t?: Token) => string | undefined,
) {
  const args: string[] = [];
  while (argumentMethod(tokens, i)) {
    const end = ends.get(i + 2);
    if (!end) break;
    for (let j = i + 3; j < end; j++) {
      const token = tokens[j];
      if (!token || [",", "[", "]", "&"].includes(token.value)) continue;
      args.push(resolve(token) ?? "$");
      j = ends.get(j) ?? j;
    }
    i = end + 1;
  }
  return args;
}

function bindLiteral(
  text: string,
  tokens: Token[],
  i: number,
  values: Map<string, string>,
  parent: string,
) {
  if (tokens[i + 2]?.value !== "=") return;
  const key = parent + ":" + tokens[i + 1]?.value;
  const value = literal(text, tokens[i + 3]);
  if (value !== undefined && tokens[i + 4]?.value === ";") values.set(key, value);
  else values.delete(key);
}
function constructorAt(tokens: Token[], i: number) {
  return (
    tokens[i]?.value === "Command" &&
    tokens[i + 1]?.value === "::" &&
    tokens[i + 2]?.value === "new"
  );
}
export function rustPrograms(path: string, text: string) {
  const source = new Source(path, text);
  const commands: Command[] = [];
  const gaps: string[] = [];
  const programs: EmbeddedProgram[] = [];
  const { tokens, ends, parents } = trees(tokenize(text).tokens);
  const code = rustExecution(text);
  const values = new Map<string, string>();
  for (const [i, token] of tokens.entries()) {
    if (code[token.start] === " ") continue;
    const resolve = (t?: Token) => literal(text, t) ?? values.get(parents[i] + ":" + t?.value);
    if (token.value === "let") bindLiteral(text, tokens, i, values, String(parents[i]));
    if (!constructorAt(tokens, i)) continue;
    const bin = resolve(tokens[i + 4]);
    if (!bin || !/^python[\d.]*$/u.test(posix.basename(bin))) continue;
    const at = source.at(token.start);
    const args = argumentsFor(tokens, ends, i + 6, resolve);
    if (args.includes("-c") && args[args.indexOf("-c") + 1] === "$")
      gaps.push(path + ":" + at.line + " dynamic Python payload");
    commands.push({ at, cwd: ".", argv: [bin, ...args], suppressed: false });
  }
  inline(commands, programs);
  return { commands, programs, gaps };
}
