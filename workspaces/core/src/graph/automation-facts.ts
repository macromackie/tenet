import { Effect } from "effect";
import { graphError } from "./errors.ts";
import { memo } from "./cache.ts";
import type { ParseFile } from "./parse.ts";
import { testFacts } from "./test-facts.ts";
import { subprocesses } from "./commands.ts";
import { runnerConfig, selectors } from "./test-selection.ts";
import { configurationFacts } from "./configuration.ts";
import { ownershipFacts } from "./ownership.ts";
import type { Graph } from "./model.ts";

function facts(path: string, text: string, program: import("oxc-parser").Program) {
  return {
    commands: subprocesses(path, text, program),
    selection: runnerConfig.test(path) ? selectors(path, program) : null,
    config: configurationFacts(path, text, program),
    ownership: ownershipFacts(path, text, program),
  };
}
export type AutomationFacts = ReturnType<typeof facts>;

export function automationQueries(parse: ParseFile): Pick<Graph, "testFacts" | "automationFacts"> {
  const syntax = Effect.fnUntraced(function* (path: string) {
    const file = yield* parse(path).pipe(Effect.mapError(graphError));
    if (!file.value || !file.program || file.gaps.length) return null;
    return { text: file.source.text, program: file.program };
  });
  const missing = (path: string) => [path + ": invalid JavaScript or TypeScript"];
  return {
    testFacts: memo(
      Effect.fnUntraced(function* (path) {
        const file = yield* syntax(path);
        const { tests, gaps } = file
          ? testFacts(path, file.text, file.program)
          : { tests: [], gaps: missing(path) };
        return { value: tests, gaps, issues: [], warnings: [] };
      }),
    ),
    automationFacts: memo(
      Effect.fnUntraced(function* (path) {
        const file = yield* syntax(path);
        const value = file ? facts(path, file.text, file.program) : null;
        return { value, gaps: file ? [] : missing(path), issues: [], warnings: [] };
      }),
    ),
  };
}
