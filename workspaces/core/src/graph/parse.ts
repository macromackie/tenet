import { contents } from "./inputs.ts";
import { Effect } from "effect";
import type { Program } from "oxc-parser";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { nearestConfig } from "./tsconfig.ts";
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

const parseTypescript = Effect.fnUntraced(function* (view: Snapshot, read: Reader, source: Source) {
  const { program, globalScript } = yield* typescript(source);
  if (!globalScript) return program;
  const data = yield* nearestConfig(view, read, source.path, source.gaps);
  if (data?.compilerOptions.moduleDetection === "force") return program;
  source.gaps.push(
    "Global script scope in " + source.path + " may participate without explicit imports",
  );
  return program;
});

export const parseFile = Effect.fnUntraced(function* (view: Snapshot, read: Reader, path: string) {
  const gaps: string[] = [];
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
  const source = new Source(path, text);
  let program: Program | undefined;
  if (language === "typescript") program = yield* parseTypescript(view, read, source);
  else if (language === "python") python(source);
  else rust(source);
  const complexity = program ? measure(source, program) : [];
  const { symbols, imports, effects, starts } = source;
  const lines = Math.max(1, starts.length - Number(starts.at(-1) === text.length));
  return {
    source,
    program,
    value: { path, language, lines, complexity, symbols, imports, effects: [...effects].sort() },
    gaps: source.gaps,
  };
});
