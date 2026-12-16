import { decodeContents } from "./inputs.ts";
import { Effect } from "effect";
import type { Program } from "oxc-parser";
import { memo, type ParseCache } from "./cache.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { parseIssues } from "./issues.ts";
import { isLockfile, roleAssignment } from "./roles.ts";
import { Source } from "./source.ts";
import { measure } from "./complexity.ts";
import type { Language } from "./model.ts";
import { typescript } from "./typescript.ts";
import { python } from "./python.ts";
import { rust } from "./rust.ts";

function languageOf(path: string): Language | null {
  if (path.endsWith(".py")) return "python";
  if (path.endsWith(".rs")) return "rust";
  if (/\.(?:[cm]?[jt]s|[jt]sx)$/u.test(path)) return "typescript";
  return null;
}

export type ParseFile = ReturnType<typeof parser>;
export function parser(view: Snapshot, cache: ParseCache) {
  return memo(
    Effect.fnUntraced(function* (path: string) {
      const gaps: string[] = [];
      const entry = view.projectedFile(path);
      if (!entry) return { value: null, gaps: [path + ": file missing"] };
      if (isLockfile(path) && entry.mode !== "symlink") return { value: null, gaps };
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
      const syntax = yield* cache.parse(path, entry.hash, language, text);
      return yield* extract(new Source(path, syntax.text), language, syntax.lexical, syntax.parsed);
    }),
  );
}

const extract = Effect.fnUntraced(function* (
  source: Source,
  language: Language,
  lexical: string,
  parsed: ReturnType<typeof import("oxc-parser").parseSync> | null,
) {
  const { path, text } = source;
  let program: Program | undefined;
  let globalScript = false;
  if (parsed) ({ program, globalScript } = yield* typescript(source, parsed));
  else if (language === "python") python(source, lexical);
  const includes = language === "rust" ? rust(source, lexical) : [];
  const { complexity, failureTests } = program
    ? measure(source, program)
    : { complexity: [], failureTests: [] };
  const { symbols, imports, effects, starts } = source;
  const lines = Math.max(1, starts.length - Number(starts.at(-1) === text.length));
  return {
    source,
    program,
    failureTests,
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
