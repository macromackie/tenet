import { identifier, type Token } from "./rust-tokens.ts";

const close = new Map([
  ["(", ")"],
  ["{", "}"],
  ["[", "]"],
]);
const closers = new Set(close.values());
const reserved = new Set(
  "as async await break const continue dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return static struct trait true type unsafe use where while yield try do abstract become box final macro override priv typeof unsized virtual".split(
    " ",
  ),
);

export function trees(tokens: Token[]) {
  const ends = new Map<number, number>();
  const stack: number[] = [];
  const parents: number[] = [];
  const depths: number[] = [];
  let scope = -1;
  let mismatch = -1;

  for (const [i, { value }] of tokens.entries()) {
    parents.push(scope);
    depths.push(stack.length);
    if (close.has(value)) {
      if (value === "{") {
        scope = i;
      }
      stack.push(i);
    } else if (closers.has(value)) {
      const start = stack.pop();
      if (start === undefined) continue;
      const opening = valueAt(tokens, start);
      if (close.get(opening) !== value) mismatch = i;
      if (start > mismatch) ends.set(start, i);
      if (opening === "{") scope = parents[start] ?? -1;
    }
  }
  return { tokens, ends, parents, depths };
}
export type Trees = ReturnType<typeof trees>;

export function valueAt(tokens: Token[], i: number) {
  return tokens[i]?.value ?? "";
}
export function parameters(code: string) {
  const params = new Map<number, string[]>();
  for (const header of code.matchAll(/\bfn\s+\w+[^;{(]*\(([^;{}]*)\)[^;{)]*\{/gu)) {
    const names = (header[1] ?? "").matchAll(/\b(\w+)\s*:(?!:)/gu);
    params.set(
      header.index + header[0].length - 1,
      Array.from(names, (m) => m[1] ?? ""),
    );
  }
  return params;
}

function patternNames(tree: Trees, start: number, patterns: Set<number>) {
  const { tokens, ends } = tree;
  let first = start + 1;
  if (valueAt(tokens, first) === "mut") first++;
  const last = ends.get(first) ?? first;
  if (![":", "="].includes(valueAt(tokens, last + 1))) return [];
  const names: string[] = [];
  for (let i = first; i <= last; i++) {
    const name = valueAt(tokens, i);
    if (!identifier(name) || name === "mut" || name === "ref") continue;
    patterns.add(i);
    names.push(name);
  }
  return names;
}

export function locals(tree: Trees, code: string) {
  const params = parameters(code);
  const at = new Map<number, string[]>();
  const pending = new Map<number, string[]>();
  const patterns = new Set<number>();
  for (const [i, token] of tree.tokens.entries()) {
    const parent = tree.parents[i] ?? -1;
    const names = params.get(token.start);
    if (names) at.set(i, names);
    if (token.value === "let") pending.set(parent, patternNames(tree, i, patterns));
    const bindings = pending.get(parent);
    if (bindings && token.value === ";") {
      at.set(i, bindings);
      pending.delete(parent);
    }
  }
  return { at, patterns };
}

function firstSegment(tokens: Token[], i: number) {
  while (tokens[i - 1]?.value === "::" && identifier(tokens[i - 2]?.value)) i -= 2;
  return i;
}
function header(tokens: Token[], bang: number) {
  const name = valueAt(tokens, bang - 1);
  if (!identifier(name) || reserved.has(name)) return;
  const definition = name === "macro_rules" && identifier(tokens[bang + 1]?.value);
  const open = bang + (definition ? 2 : 1);
  if (close.has(tokens[open]?.value ?? "")) return { definition, open };
  return;
}
export function invocation({ tokens, ends }: Trees, bang: number) {
  if (tokens[bang]?.value !== "!") return;
  const head = header(tokens, bang);
  if (!head) return;
  const first = firstSegment(tokens, bang - 1);
  const path = tokens
    .slice(first, bang)
    .map((t) => t.value)
    .join("");
  const { definition, open } = head;
  const last = ends.get(open);
  const start = tokens[first]?.start ?? 0;
  const end = tokens[last ?? tokens.length - 1]?.end ?? start;
  return { first, path, last, start, end, definition, open };
}
export type Invocation = NonNullable<ReturnType<typeof invocation>>;

export function budget(tree: Trees) {
  let remaining = 262144;
  return ({ open, last }: Invocation) => {
    if (last === undefined) return "unbalanced delimiters";
    if (last - open + 1 > 16384) return "token limit";
    remaining -= last - open + 1;
    if (remaining < 0) return "file traversal limit";
    const base = tree.depths[open] ?? 0;
    for (let i = open + 1; i <= last; i++) {
      if ((tree.depths[i] ?? 0) - base > 64) return "nesting limit";
    }
    return;
  };
}
