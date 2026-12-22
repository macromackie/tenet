import { Schema } from "effect";
import { Digest, fingerprint, hashBytes } from "../../snapshot/index.ts";
import { Tool } from "../policy/policy-schema.ts";
import { RatchetContext } from "../policy/ratchet.ts";
import { Argv, Text, Relative, Root, distinctIds } from "../policy/policy-values.ts";

export const Side = Schema.Literals(["base", "head"]);
export type Side = typeof Side.Type;
export const Cell = Schema.Literals(["base/base", "base/head", "head/base", "head/head"]);
export type Cell = typeof Cell.Type;

const Paths = Schema.Array(Relative).check(Schema.isUnique());
export const ConfigurationImpact = Schema.Struct({
  side: Side,
  path: Relative,
  kind: Schema.Literals([
    "identity",
    "entry-point",
    "dependency",
    "compiler",
    "version",
    "policy",
    "selection",
    "verification",
    "unresolved",
  ]),
  consumers: Paths,
  reason: Text,
  widened: Schema.NullOr(
    Schema.Struct({
      scope: Schema.Literals(["package", "workspace", "repo"]),
      root: Root,
    }),
  ),
});
export type ConfigurationImpact = typeof ConfigurationImpact.Type;

export const AttributedImpact = Schema.Struct({
  schema: Schema.Literal("tenet.impact/1"),
  affected: Paths,
  dependencies: Paths,
  configuration: Schema.Array(ConfigurationImpact),
});
export type AttributedImpact = typeof AttributedImpact.Type;

export const Binding = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("semantic"),
    equivalence: Schema.optionalKey(
      Schema.Struct({
        authority: Text,
        successors: Schema.NonEmptyArray(Text),
        policies: Schema.NonEmptyArray(
          Schema.Struct({ side: Side, path: Relative, source: Digest, bytes: Schema.Natural }),
        ),
      }),
    ),
    standard: Schema.optionalKey(Schema.Struct({ removed: Schema.Array(Relative) })),
  }),
  Schema.Struct({ kind: Schema.Literal("embedded"), rule: Text }),
  Schema.Struct({
    kind: Schema.Literal("declared"),
    command: Argv,
    cwd: Text,
    files: Schema.Array(Relative),
    implementation: Digest,
  }),
  Schema.Struct({ kind: Schema.Literal("native"), tool: Tool }),
]);
export type Binding = typeof Binding.Type;
export const Subject = Schema.Struct({
  id: Text,
  path: Schema.NullOr(Relative),
  symbol: Schema.NullOr(Text),
  nominated: Schema.optionalKey(Schema.Boolean),
  target: Text,
  role: Text,
  ratchet: Schema.NullOr(RatchetContext),
  gap: Schema.NullOr(Text),
});
export type Subject = typeof Subject.Type;

export function fileSubject(m: Subject) {
  return (
    m.path === m.id &&
    m.target === m.id &&
    m.symbol === null &&
    m.ratchet === null &&
    m.gap === null &&
    m.nominated === undefined
  );
}

const encoder = new TextEncoder();
// Arrays of strings are already in canonical JSON order.
export function pathDigest(paths: readonly string[]) {
  return hashBytes(encoder.encode(JSON.stringify(["paths/1", paths])));
}

export function subjectId(members: readonly Subject[], digest = pathDigest) {
  const paths: string[] = [];
  const roles: string[] = [];
  for (const member of members) {
    if (!fileSubject(member)) return fingerprint(["subjects/2", members]);
    paths.push(member.id);
    roles.push(member.role);
  }
  return hashBytes(encoder.encode(JSON.stringify(["subjects/3", digest(paths), roles])));
}

export const SubjectSet = Schema.Struct({
  id: Digest,
  members: Schema.Array(Subject).check(Schema.makeFilter(distinctIds)),
}).check(
  Schema.makeFilter(
    ({ members, id }) =>
      members.every((m, i) => m.id > (members[i - 1]?.id ?? "")) &&
      (fingerprint(["subjects/2", members]) === id || subjectId(members) === id),
  ),
);
export type SubjectSet = typeof SubjectSet.Type;
export const PathSet = Schema.Struct({ id: Digest, paths: Schema.Array(Relative) }).check(
  Schema.makeFilter(({ id, paths }) => pathDigest(paths) === id),
);
export type PathSet = typeof PathSet.Type;
export const PlanClaim = Schema.Struct({
  id: Digest,
  row: Text,
  clause: Text,
  cell: Cell,
  scope: Text,
  requirement: Digest,
  subjects: Digest,
  quantifier: Schema.Literals(["behavior", "each", "set"]),
  binding: Binding,
  policyPaths: Schema.Array(Relative),
  governed: Digest,
  impact: Digest,
  disposition: Schema.Literals(["review", "unaffected", "gap"]),
  reason: Schema.NullOr(Text),
  blocking: Schema.Boolean,
});
export type PlanClaim = typeof PlanClaim.Type;
export const PlanRow = Schema.Struct({
  id: Text,
  kind: Schema.Literals(["contract", "standard"]),
  owner: Text,
  removed: Schema.Boolean,
  claims: Schema.Array(Digest).check(Schema.isUnique(), Schema.isMinLength(1)),
});
export type PlanRow = typeof PlanRow.Type;

export function semanticStandard(claim: PlanClaim) {
  return claim.binding.kind === "semantic" ? claim.binding.standard : undefined;
}
