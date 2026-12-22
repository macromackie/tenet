import { Schema, Struct } from "effect";
import { Digest } from "../../snapshot/index.ts";
import { Config, PackId } from "./tenet-config.ts";
import { CeilingRatchet, Decision, DecisionRecord } from "./decisions.ts";
import { Entries, ExampleSpec, Kind } from "./frontmatter.ts";
import { Governs } from "./scope.ts";

import { Argv, ClauseId, ContractId, distinctIds, Relative, Root, Text } from "./policy-values.ts";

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
  binding: Schema.optionalKey(Schema.Literal("semantic")),
}).check(Schema.makeFilter((rule) => !rule.binding || rule.tool === null));
export type Rule = typeof Rule.Type;
export const Standard = Schema.Struct({
  id: PackId,
  digest: Digest,
  rules: Schema.Array(Rule),
});
export type Standard = typeof Standard.Type;
export const Standards = Schema.Array(Standard).check(Schema.makeFilter(distinctIds));

export const Range = Schema.Struct({
  startByte: Schema.Natural,
  endByte: Schema.Natural,
  startLine: Schema.Int.check(Schema.isGreaterThan(0)),
  endLine: Schema.Int.check(Schema.isGreaterThan(0)),
}).check(Schema.makeFilter((r) => r.endByte >= r.startByte && r.endLine >= r.startLine));
export type Range = typeof Range.Type;
export const Section = Schema.Struct({
  kind: Schema.Literals(["title", "section", "reference"]),
  range: Range,
});
export type Section = typeof Section.Type;

export const Clause = Schema.Struct({
  range: Range,
  id: ClauseId,
  scope: Schema.optionalKey(Governs),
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
  source: Schema.String,
  sourceHash: Digest,
  shared: Schema.Array(Range),
  sections: Schema.Array(Section),
  root: Root,
  owner: Text,
  kind: Kind,
  governs: Governs,
  entries: Schema.optionalKey(Entries),
  topology: Schema.optionalKey(Relative),
  topologyDigest: Schema.optionalKey(Digest),
  example: Schema.NullOr(Relative),
  exampleSpec: Schema.optionalKey(Schema.NullOr(ExampleSpec)),
  clauses: Schema.Array(Clause).check(Schema.isMinLength(1), Schema.makeFilter(distinctIds)),
}).check(Schema.makeFilter(({ id, clauses }) => clauses.every((c) => c.id.startsWith(id + "#"))));
export type Contract = typeof Contract.Type;

export const ScopeHealth = Schema.Struct({
  contract: Text,
  path: Text,
  matched: Schema.Natural,
  patterns: Schema.Array(
    Schema.Struct({
      glob: Text,
      kind: Schema.Literals(["include", "exclude"]),
      matches: Schema.Natural,
    }),
  ),
});
export type ScopeHealth = typeof ScopeHealth.Type;

export const ExampleVisibility = Schema.Union([
  Schema.Struct({ state: Schema.Literal("verified"), claim: Digest }),
  Schema.Struct({ state: Schema.Literal("nominated") }),
  Schema.Struct({
    state: Schema.Literal("withheld"),
    reasons: Schema.Array(Text).check(Schema.isMinLength(1)),
  }),
]);
export type ExampleVisibility = typeof ExampleVisibility.Type;

const Comparison = Schema.Literals(["regression", "authority", "ceiling"]);
const EffectiveClause = Schema.Struct({
  ...Struct.omit(Clause.fields, ["text", "scope"]),
  heading: Text,
  comparison: Comparison,
});
export const EffectiveContract = Schema.Struct({
  ...Struct.pick(Contract.fields, ["id", "path", "root", "owner", "kind", "shared", "sourceHash"]),
  title: Text,
  matched: ScopeHealth.fields.matched,
  patterns: ScopeHealth.fields.patterns,
  clauses: Schema.Array(EffectiveClause).check(
    Schema.isMinLength(1),
    Schema.makeFilter(distinctIds),
  ),
  example: Schema.NullOr(Schema.Struct({ spec: ExampleSpec, visibility: ExampleVisibility })),
});
export type EffectiveContract = typeof EffectiveContract.Type;

const EffectivePack = Schema.Struct({
  id: PackId,
  digest: Digest,
  parents: Schema.Array(PackId).check(Schema.isUnique()),
  rules: Schema.Array(Schema.Struct({ rule: Rule, comparison: Comparison })),
});
export const ContractInventory = Schema.Struct({
  schema: Schema.Literal("tenet.inventory/1"),
  contracts: Schema.Array(EffectiveContract).check(Schema.makeFilter(distinctIds)),
  packs: Schema.Array(EffectivePack).check(Schema.makeFilter(distinctIds)),
});
export type ContractInventory = typeof ContractInventory.Type;

const Names = Schema.Array(Text).check(Schema.isUnique());
const Directory = Schema.Union([Schema.Literal("."), Relative]);
export const PackageBoundary = Schema.Struct({
  id: Text,
  manager: Schema.Literals(["npm", "cargo"]),
  manifest: Relative,
  ownership: Text,
  testOnly: Names,
  testSources: Names,
  testSupport: Schema.Boolean,
  tsconfig: Schema.String,
  builtins: Names,
});
export const TopologyNode = Schema.Struct({
  name: Text,
  allowed: Names,
  boundary: Schema.optionalKey(PackageBoundary),
  root: Schema.optionalKey(Directory),
  lane: Schema.optionalKey(Text),
  layer: Schema.optionalKey(Text),
  allowedConsumers: Schema.optionalKey(Names),
});
export type TopologyNode = typeof TopologyNode.Type;
export const Topology = Schema.Struct({
  declared: Schema.Boolean,
  kind: Schema.Literals(["modules", "packages"]),
  roots: Schema.Array(Directory).check(Schema.isUnique()),
  nodes: Schema.Array(TopologyNode),
  root: Directory,
  edges: Schema.Record(Text, Names),
  boundaries: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        root: Directory,
        exclusions: Schema.Array(Schema.Struct({ pattern: Text, reason: Text })),
      }),
    ),
  ),
});
export type Topology = typeof Topology.Type;

export const Policy = Schema.Struct({
  topology: Schema.NullOr(Topology),
  digest: Digest,
  config: Schema.NullOr(Config),
  legacy_config: Schema.optionalKey(Schema.Array(Text)),
  ceiling_ratchet: Schema.optionalKey(CeilingRatchet),
  decisions: Schema.optionalKey(
    Schema.Array(Schema.Union([DecisionRecord, Decision])).check(Schema.makeFilter(distinctIds)),
  ),
  contracts: Schema.Array(Contract).check(Schema.makeFilter(distinctIds)),
  packs: Standards,
});
export type Policy = typeof Policy.Type;
