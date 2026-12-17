import { Effect, Schema as S } from "effect";
import { lookup } from "./cache.ts";
import type { ParseFile } from "./parse.ts";
import { testFacts } from "./test-facts.ts";
import { subprocesses } from "./commands.ts";
import { runnerConfig, selectors } from "./test-selection.ts";
import { configurationFacts } from "./configuration.ts";
import { ownershipFacts } from "./ownership.ts";
import type { Graph } from "./model.ts";
import { Span } from "./decode.ts";

const Strings = S.mutable(S.Array(S.String));
const Command = S.Struct({ at: Span, cwd: S.String, argv: Strings, suppressed: S.Boolean });
const Selection = S.Struct({
  at: Span,
  cwd: S.String,
  include: Strings,
  exclude: Strings,
  retry: S.Finite,
  focus: S.Boolean,
  gaps: Strings,
});
const Configuration = S.Struct({
  at: Span,
  kind: S.Literals(["reader", "producer", "fallback", "legacy-alias", "catch-default", "dispatch"]),
  name: S.String,
  alternative: S.optionalKey(S.String),
});
const Ownership = S.Struct({
  at: Span,
  kind: S.Literals(["forwarding-module", "pass-through", "schema", "constant", "dispatch-table"]),
  name: S.String,
  identity: S.String,
});
const AutomationFacts = S.Struct({
  commands: S.mutable(S.Array(Command)),
  selection: S.NullOr(Selection),
  config: S.Array(Configuration),
  ownership: S.Array(Ownership),
});
export type AutomationFacts = typeof AutomationFacts.Type;
const Assertion = S.Struct({
  at: Span,
  matcher: S.String,
  actual: S.String,
  identity: S.String,
  precision: S.NullOr(S.Number),
  snapshot: S.Boolean,
});
const Test = S.Struct({
  at: Span,
  name: S.String,
  suite: S.Boolean,
  control: S.NullOr(S.String),
  assertions: S.mutable(S.Array(Assertion)),
  violations: S.mutable(S.Array(S.Struct({ at: Span, reason: S.String }))),
  retry: S.Number,
});

export function automationQueries(parse: ParseFile): Pick<Graph, "testFacts" | "automationFacts"> {
  const syntax = Effect.fnUntraced(function* (path: string) {
    const file = yield* parse(path);
    if (!file.value || !file.program || file.gaps.length) return null;
    return { text: file.source.text, program: file.program };
  });
  const missing = (path: string) => [path + ": invalid JavaScript or TypeScript"];
  const tests = lookup(
    "testFacts",
    S.Array(Test),
    function* (path) {
      const file = yield* syntax(path);
      if (!file) return { value: [], gaps: missing(path) };
      const { tests, gaps } = testFacts(path, file.text, file.program);
      return { value: tests, gaps };
    },
    parse.local,
  );
  const automationFacts = lookup(
    "automationFacts",
    S.NullOr(AutomationFacts),
    function* (path) {
      const file = yield* syntax(path);
      if (!file) return { value: null, gaps: missing(path) };
      const { text, program } = file;
      const value = {
        commands: subprocesses(path, text, program),
        selection: runnerConfig.test(path) ? selectors(path, program) : null,
        config: configurationFacts(path, text, program),
        ownership: ownershipFacts(path, text, program),
      };
      return { value, gaps: [] };
    },
    parse.local,
  );
  return { testFacts: tests, automationFacts };
}
