import type { GraphIssue } from "./model.ts";
import type { Source } from "./source.ts";
import { mask, substitute, tokenize, usePaths, type Range } from "./rust-tokens.ts";
import { budget, invocation, trees, type Trees, type Invocation } from "./rust-token-trees.ts";
import { argumentsOf, supported } from "./rust-tokens.ts";

type Names = Map<number, Map<string, string>>;
function imports(tree: Trees, code: string) {
  const names: Names = new Map();
  const { tokens, parents } = tree;
  for (const [i, token] of tokens.entries()) {
    if (token.value !== "use" || code[token.start] !== "u") continue;
    const end = code.indexOf(";", token.end);
    if (end < 0) continue;
    const locals = names.getOrInsertComputed(parents[i] ?? -1, () => new Map());
    usePaths(undefined, token.start, code.slice(token.end, end), (path, alias) => {
      const name = alias ?? path.split("::").at(-1);
      if (name) locals.set(name, locals.has(name) ? "" : path);
    });
  }
  return names;
}

function resolve(tree: Trees, names: Names, call: Invocation) {
  const [root = ""] = call.path.split("::");
  for (let i = tree.parents[call.first] ?? -1, depth = 0; depth <= 64; depth++) {
    const binding = names.get(i)?.get(root);
    if (binding !== undefined) return substitute(call.path, root, binding);
    if (i === -1) return call.path;
    i = tree.parents[i] ?? -1;
  }
  return;
}

function definitions(tree: Trees) {
  const ranges: Range[] = [];
  for (let i = 0; i < tree.tokens.length; i++) {
    const call = invocation(tree, i);
    if (!call?.definition) continue;
    ranges.push(call);
    i = call.last ?? tree.tokens.length;
  }
  return ranges;
}

type Problem = { call: Invocation; detail: string; generated?: boolean; binding?: string };
function include(call: Invocation, text: string): Problem {
  const expansion =
    /^include\s*!\s*\(\s*concat\s*!\s*\(\s*env\s*!\s*\(\s*"OUT_DIR"\s*\)\s*,\s*"([^"\r\n]*)"/u.exec(
      text.slice(call.start, call.end),
    );
  const detail = expansion
    ? "Rust include! needs the build.rs output $OUT_DIR" +
      expansion[1] +
      ". The snapshot lacks its expansion and transitive inputs."
    : "Rust include! requires captured source expansion";
  return { call, detail, generated: !!expansion };
}

function shadow(tree: Trees, names: Names, call: Invocation) {
  const name = tree.tokens[call.open - 1]?.value ?? "";
  names.getOrInsertComputed(tree.parents[call.first] ?? -1, () => new Map()).set(name, "");
}
function dispatch(
  call: Invocation,
  text: string,
  binding: string | undefined,
  limit: string | undefined,
  problems: Problem[],
) {
  const detail = "Unexpanded Rust macro " + call.path + "!";
  if (limit) {
    problems.push({ call, detail: detail + " (" + limit + ")" });
    return;
  }
  const name = binding && supported(binding);
  if (name === "include") {
    problems.push(include(call, text));
    return;
  }
  if (name) return name;
  if (binding && /^(?:crate|self|super)::/u.test(binding)) {
    problems.push({ call, binding, detail });
    return supported(binding.split("::").at(-1) ?? "");
  }
  problems.push({ call, detail });
  return;
}

export type RustSyntax = ReturnType<typeof analyze>;
export function analyze(text: string) {
  const lex = tokenize(text);
  const tree = trees(lex.tokens);
  const code = mask(lex.code, definitions(tree));
  const names = imports(tree, code);
  const check = budget(tree);
  const hidden: Range[] = [];
  const types: Range[] = [];
  const problems: Problem[] = [];
  for (let i = 0; i < tree.tokens.length; i++) {
    const call = invocation(tree, i);
    if (!call) continue;
    if (call.definition) {
      shadow(tree, names, call);
      i = call.last ?? tree.tokens.length;
      continue;
    }
    const binding = resolve(tree, names, call);
    const name = dispatch(call, text, binding, check(call), problems);
    if (!name || !argumentsOf({ tree, call, name, hidden, types })) {
      if (!name) hidden.push(call);
      i = call.last ?? tree.tokens.length;
    }
  }
  return { code: mask(code, hidden), types, problems };
}

export function rustCode(text: string) {
  return analyze(text).code;
}

export function rustExecution({ code, types }: RustSyntax) {
  return mask(code, types);
}

type ModuleAt = (offset: number) => { module: string[]; top: boolean };
export function macros({
  source,
  syntax,
  moduleAt,
}: {
  source: Source;
  syntax: RustSyntax;
  moduleAt: ModuleAt;
}) {
  const includes: { module: string[]; issue: GraphIssue }[] = [];
  const { problems, types } = syntax;
  for (const { call, detail, generated, binding } of problems) {
    const { start, end, path } = call;
    const { module, top } = moduleAt(start);
    const issue = source.issue(
      start,
      detail,
      "macro_expansion",
      generated ? "cargo_out_dir" : undefined,
      { start, end, path, ...(binding && { binding, module }) },
    );
    if (top && generated !== undefined) includes.push({ module, issue });
  }
  return { includes, types };
}
