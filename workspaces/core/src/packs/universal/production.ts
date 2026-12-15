import { Effect } from "effect";
import { classifyFileRole, readGeneratedPatterns } from "../../graph/index.ts";
import { type Inspection, source } from "../inspection.ts";

export const productionFiles = Effect.fnUntraced(function* (
  check: Inspection,
  paths: readonly string[],
) {
  const { snapshot, read } = check.ctx;
  const patterns = [
    "**/generated/**",
    "**/__generated__/**",
    ...(yield* readGeneratedPatterns(snapshot, read)),
  ];
  const result: string[] = [];
  for (const path of paths) {
    if (!source.test(path) || classifyFileRole(path, "", patterns) !== "production") continue;
    const text = yield* check.text(path);
    if (text !== null && classifyFileRole(path, text) === "production") result.push(path);
  }
  return result;
});
