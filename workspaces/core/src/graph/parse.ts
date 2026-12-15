import { decodeContents } from "./inputs.ts";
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

type Parsed = Effect.Success<ReturnType<typeof extract>>;
const caches = new WeakMap<Snapshot, Map<string, Parsed>>();
export const extractorVersion = 10;

export function shareSyntax(view: Snapshot, previous: Snapshot) {
  caches.set(
    view,
    caches.getOrInsertComputed(previous, () => new Map()),
  );
}

export const parseFile = Effect.fnUntraced(function* (view: Snapshot, read: Reader, path: string) {
  const gaps: string[] = [];
  const entry = yield* read.get(view.projectedFile, path);
  if (!entry) return { value: null, gaps: [path + ": file missing"] };
  if (isLockfile(path) && entry.mode !== "symlink") return { value: null, gaps };
  const cache = caches.getOrInsertComputed(view, () => new Map());
  const key = JSON.stringify([extractorVersion, path, entry.mode, entry.hash]);
  const cached = cache.get(key);
  if (cached) return cached;
  const text = yield* decodeContents(view, entry, path, gaps);
  if (text === null) return { value: null, gaps };
  const language = languageOf(path);
  if (!language) return { value: null, gaps: [path + ": unsupported language"] };
  if (language !== "typescript" && text.length > 2 ** 21) {
    return {
      value: null,
      gaps: [path + ": structural extraction limit exceeded (2,097,152 code units)"],
    };
  }
  const result = yield* extract(new Source(path, text), language);
  cache.set(key, result);
  return result;
});

const extract = Effect.fnUntraced(function* (source: Source, language: Language) {
  const { path, text } = source;
  let program: Program | undefined;
  let globalScript = false;
  if (language === "typescript") ({ program, globalScript } = yield* typescript(source));
  else if (language === "python") python(source);
  const includes = language === "rust" ? rust(source) : [];
  const complexity = program ? measure(source, program) : [];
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
