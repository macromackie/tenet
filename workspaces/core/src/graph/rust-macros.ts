import type { GraphIssue } from "./index.ts";
import type { Source } from "./source.ts";

const ordinary = new Set([
  "assert",
  "assert_eq",
  "assert_ne",
  "debug_assert",
  "debug_assert_eq",
  "debug_assert_ne",
  "format",
  "format_args",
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
  "include_bytes",
  "include_str",
  "bail",
  "ensure",
  "anyhow",
  "warn",
  "error",
  "trace",
  "info",
  "debug",
]);

export function macros(
  source: Source,
  code: string,
  moduleAt: (offset: number) => string[] | undefined,
) {
  const includes: { module: string[]; issue: GraphIssue }[] = [];
  for (const match of code.matchAll(/\b(\w+)\s*!\s*(?:\w+\s*)?[({[]/gu)) {
    const name = match[1];
    if (!name || ordinary.has(name) || name === "macro_rules") continue;
    if (name !== "include") {
      source.issue(match.index, "Unexpanded Rust macro " + name + "!", "macro_expansion");
      continue;
    }
    const expansion =
      /^include\s*!\s*\(\s*concat\s*!\s*\(\s*env\s*!\s*\(\s*"OUT_DIR"\s*\)\s*,\s*"([^"\r\n]*)"/u.exec(
        source.text.slice(match.index),
      );
    const detail = expansion
      ? "Rust include! needs the build.rs output $OUT_DIR" +
        expansion[1] +
        ". The snapshot lacks its expansion and transitive inputs."
      : "Rust include! requires captured source expansion";
    const issue = source.issue(
      match.index,
      detail,
      "macro_expansion",
      expansion ? "cargo_out_dir" : undefined,
    );
    const module = moduleAt(match.index);
    if (module) includes.push({ module, issue });
  }
  return includes;
}
