import { Effect, Schema as S } from "effect";
import { lookup } from "../resolution/parse-cache.ts";
import { Path, type ImportEdge, type Span } from "../syntax/file-schema.ts";
import { analyze, reach, type Module } from "./deferred-bodies.ts";
import type { ParseFile } from "../resolution/parser.ts";
import type { Lookup } from "../resolution/file-queries.ts";

const names = S.Array(S.String);
const Body = S.Struct({ name: S.String, start: S.Natural, end: S.Natural, uses: names });
const Imported = S.Struct({ path: Path, name: S.String });
const Forwarded = S.Struct({ path: S.NullOr(Path), name: S.String });
const Summary = S.Struct({
  starts: S.Array(S.Natural),
  bodies: S.Array(Body),
  eager: names,
  targets: S.Array(Path),
  imports: S.Array(S.Tuple([S.String, Imported])),
  exports: S.Array(S.Tuple([S.String, S.Array(Forwarded)])),
});

function serialize(module: Module): typeof Summary.Type {
  return {
    starts: module.starts,
    bodies: module.bodies.map((body) => ({ ...body, uses: [...body.uses] })),
    imports: [...module.imports],
    exports: [...module.exports],
    eager: [...module.eager],
    targets: [...module.targets],
  };
}
function restore(summary: typeof Summary.Type): Module {
  return {
    starts: summary.starts,
    bodies: summary.bodies.map((body) => ({ ...body, uses: new Set(body.uses) })),
    imports: new Map(summary.imports),
    exports: new Map(summary.exports.map(([key, list]) => [key, [...list]])),
    eager: new Set(summary.eager),
    targets: new Set(summary.targets),
  };
}
type Dependencies = { parse: ParseFile; imports: Lookup<readonly ImportEdge[]> };
type Entry = { path: string; files: ReadonlySet<string> };

export function deferredQuery({ parse, imports }: Dependencies) {
  const load = lookup(
    "deferred",
    S.NullOr(Summary),
    function* (path) {
      const file = yield* parse(path);
      if (!file.value || !file.program || file.gaps.length) return { value: null, gaps: file.gaps };
      const edges = yield* imports(path);
      if (edges.gaps.length) return { value: null, gaps: edges.gaps };
      const module = analyze({ program: file.program, source: file.source, edges: edges.value });
      return { value: serialize(module), gaps: [] };
    },
    parse.linked,
  );
  return Effect.fnUntraced(function* ({ path, files }: Entry) {
    const modules = new Map<string, Module>();
    for (const file of files) {
      const { value } = yield* load(file);
      if (!value) return () => false;
      modules.set(file, restore(value));
    }
    const live = reach({ modules, path });
    return (span: Span) => {
      const module = modules.get(span.path);
      const line = module?.starts[span.line - 1];
      if (!module || line === undefined) return false;
      const offset = line + span.column - 1;
      const body = module.bodies.find((b) => b.start <= offset && offset < b.end);
      return !!body && !live.get(span.path)?.has(body.name);
    };
  });
}
