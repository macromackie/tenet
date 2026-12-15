import { contents } from "./inputs.ts";
import { Effect } from "effect";
import type { Program } from "oxc-parser";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { parseIssues } from "./issues.ts";
import { isLockfile, roleAssignment } from "./roles.ts";
import { Source } from "./source.ts";
import { measure } from "./complexity.ts";
import type { Language } from "./index.ts";
import { typescript } from "./typescript.ts";
import { python } from "./python.ts";
import { rust } from "./rust.ts";

function languageOf(path: string): Language | null {
  if (path.endsWith(".py")) return "python";
  if (path.endsWith(".rs")) return "rust";
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path)) return "typescript";
  return null;
}

export const parseFile = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  path: string,
  metrics = true,
) {
  const gaps: string[] = [];
  if (isLockfile(path)) {
    const entry = yield* read.get(view.file, path);
    if (entry && entry.mode !== "symlink") return { value: null, gaps };
  }
  const text = yield* contents(view, read, path, gaps);
  if (text === null) return { value: null, gaps };
  const language = languageOf(path);
  if (!language) return { value: null, gaps: [path + ": unsupported language"] };
  if (language !== "typescript" && text.length > 2 ** 21) {
    return {
      value: null,
      gaps: [path + ": structural extraction limit exceeded (2,097,152 code units)"],
    };
  }
  return yield* extract(new Source(path, text), language, metrics);
});

const extract = Effect.fnUntraced(function* (source: Source, language: Language, metrics: boolean) {
  const { path, text } = source;
  let program: Program | undefined;
  let globalScript = false;
  if (language === "typescript") ({ program, globalScript } = yield* typescript(source));
  else if (language === "python") python(source);
  const includes = language === "rust" ? rust(source) : [];
  const complexity = program && metrics ? measure(source, program) : [];
  const { symbols, imports, effects, starts } = source;
  const lines = Math.max(1, starts.length - Number(starts.at(-1) === text.length));
  return {
    source,
    program,
    value: {
      path,
      language,
      lines,
      complexity,
      symbols,
      imports,
      effects: [...effects].sort(),
      globalScript,
      ...(includes.length ? { includes } : {}),
      role: roleAssignment(path, text),
    },
    issues: [...parseIssues(path, source.gaps), ...source.linkedIssues],
    gaps: source.gaps,
  };
});
