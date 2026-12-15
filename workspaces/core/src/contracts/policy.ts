import { Schema } from "effect";
import { Digest } from "../kernel/index.ts";
import { Config, PackId } from "./config.ts";
import { Decision, DecisionRecord } from "./decisions.ts";
import { ExampleSpec, Kind } from "./frontmatter.ts";
import { Argv, ClauseId, ContractId, distinctIds, Relative, Root, Text } from "./validate.ts";

export const Tool = Schema.Literals([
  "oxlint",
  "oxfmt",
  "tsc",
  "ruff",
  "ty",
  "clippy",
  "rustfmt",
  "cargo",
]);
export type Tool = typeof Tool.Type;
export const Rule = Schema.Struct({
  clause: ClauseId,
  text: Text,
  domain: Schema.Literals([
    "file",
    "symbol",
    "edge",
    "component",
    "package",
    "contract",
    "repository",
  ]),
  scope: Text,
  tool: Schema.NullOr(Tool),
});
export type Rule = typeof Rule.Type;
export const Standard = Schema.Struct({
  id: PackId,
  digest: Digest,
  rules: Schema.Array(Rule),
});
export type Standard = typeof Standard.Type;
export const Standards = Schema.Array(Standard).check(Schema.makeFilter(distinctIds));

export const Clause = Schema.Struct({
  id: ClauseId,
  text: Text,
  parents: Schema.Array(ClauseId),
  command: Schema.NullOr(Argv),
  implementation: Schema.optionalKey(Digest),
  checkFiles: Schema.optionalKey(Schema.Array(Relative)),
  replaces: Schema.optionalKey(Schema.Array(ClauseId).check(Schema.isUnique())),
});
export type Clause = typeof Clause.Type;
export const ContractPath = Relative.check(
  Schema.isPattern(/(?:^|\/)\.contracts\/(?:.*\/)?CONTRACT\.md$/u),
);
export const Contract = Schema.Struct({
  id: ContractId,
  path: ContractPath,
  root: Root,
  owner: Text,
  kind: Kind,
  governs: Schema.Array(Relative).check(Schema.isMinLength(1)),
  example: Schema.NullOr(Relative),
  exampleSpec: Schema.optionalKey(Schema.NullOr(ExampleSpec)),
  clauses: Schema.Array(Clause).check(Schema.isMinLength(1), Schema.makeFilter(distinctIds)),
}).check(Schema.makeFilter(({ id, clauses }) => clauses.every((c) => c.id.startsWith(id + "#"))));
export type Contract = typeof Contract.Type;

export const Topology = Schema.Struct({
  root: Relative,
  edges: Schema.Record(Text, Schema.Array(Text).check(Schema.isUnique())),
});
export type Topology = typeof Topology.Type;

export const Policy = Schema.Struct({
  topology: Schema.NullOr(Topology),
  digest: Digest,
  config: Schema.NullOr(Config),
  decisions: Schema.optionalKey(
    Schema.Array(Schema.Union([DecisionRecord, Decision])).check(Schema.makeFilter(distinctIds)),
  ),
  contracts: Schema.Array(Contract).check(Schema.makeFilter(distinctIds)),
  packs: Standards,
});
export type Policy = typeof Policy.Type;
