import type { Trees, Invocation } from "./rust-token-trees.ts";
import type { Range } from "./rust-tokens.ts";

const standard = new Set([
  "assert",
  "assert_eq",
  "assert_ne",
  "debug_assert",
  "debug_assert_eq",
  "debug_assert_ne",
  "format",
  "format_args",
  "format_args_nl",
  "vec",
  "println",
  "print",
  "eprint",
  "eprintln",
  "write",
  "writeln",
  "dbg",
  "panic",
  "unimplemented",
  "todo",
  "unreachable",
  "matches",
  "concat",
  "stringify",
  "env",
  "option_env",
  "cfg",
  "file",
  "line",
  "column",
  "module_path",
  "include",
  "include_bytes",
  "include_str",
  "compile_error",
  "pin",
  "addr_of",
  "addr_of_mut",
]);
const ecosystems = new Map([
  ["serde_json", ["json"]],
  ["clap", ["value_parser"]],
  ["anyhow", ["bail", "ensure", "anyhow"]],
  [
    "tracing",
    [
      "warn",
      "error",
      "trace",
      "info",
      "debug",
      "event",
      "span",
      "info_span",
      "debug_span",
      "warn_span",
      "error_span",
      "trace_span",
      "enabled",
      "event_enabled",
      "span_enabled",
    ],
  ],
  ["log", ["warn", "error", "trace", "info", "debug", "log", "log_enabled"]],
]);
const syntax = new Set(["stringify", "cfg", "file", "line", "column", "module_path"]);

export function supported(path: string) {
  const parts = path.replace(/^::/u, "").split("::");
  const name = parts.pop() ?? "";
  const crate = parts.join("::");
  if (
    standard.has(name) &&
    (!crate || ["std", "core", "alloc", "core::pin", "std::pin"].includes(crate))
  )
    return name;
  for (const [owner, macros] of ecosystems)
    if ((!crate || owner === crate) && macros.includes(name)) return name;
  return;
}

function pattern({ tokens, ends }: Trees, open: number, last: number) {
  let start: number | undefined;
  for (let i = open + 1; i < last; i++) {
    const token = tokens[i];
    if (!token) break;
    if (start !== undefined && ["if", ","].includes(token.value))
      return { start, end: token.start };
    if (token.value === ",") start = token.end;
    i = ends.get(i) ?? i;
  }
  if (start !== undefined) return { start, end: tokens[last]?.start ?? start };
  return;
}

function objectKeys({ tokens }: Trees, open: number, last: number, hidden: Range[]) {
  for (let i = open + 1; i < last; i++) {
    const token = tokens[i];
    if (token?.value !== ":") continue;
    // A quoted or parenthesized JSON key does not introduce a Rust type annotation.
    const key = tokens[i - 1]?.value;
    if (key === "" || key === ")") hidden.push(token);
  }
}

export function argumentsOf(
  tree: Trees,
  call: Invocation,
  name: string,
  hidden: Range[],
  types: Range[],
) {
  const { open, last } = call;
  if (last === undefined || syntax.has(name)) {
    hidden.push(call);
    return false;
  }
  if (name === "json") objectKeys(tree, open, last, hidden);
  if (name === "value_parser") types.push(call);
  if (name === "matches") {
    const range = pattern(tree, open, last);
    if (range) hidden.push(range);
  }
  // Evaluated operands stay in the same lexical stream as ordinary Rust expressions.
  return true;
}
