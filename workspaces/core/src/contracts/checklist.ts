import { Schema, SchemaGetter } from "effect";
import { Digest, fingerprint } from "../snapshot/index.ts";
import { PlanClaim, PlanRow, SubjectSet, PathSet } from "./bindings.ts";
import { PolicyChange } from "./authority.ts";
import { authorityRule } from "./comparison.ts";
import { distinctIds, Text, Relative } from "./validate.ts";

export function isAuthority(claim: PlanClaim) {
  return (
    claim.binding.kind === "embedded" &&
    claim.binding.rule === authorityRule &&
    claim.cell === "head/head"
  );
}

export function internPaths(sets: Map<Digest, PathSet>) {
  const ids = new Map<readonly string[], Digest>();
  return (paths: readonly string[]) =>
    ids.getOrInsertComputed(paths, () => {
      const id = fingerprint(["paths/1", paths]);
      sets.set(id, { id, paths });
      return id;
    });
}

const Structure = Schema.Struct({
  schema: Schema.Literal("tenet.plan/3"),
  id: Digest,
  scope: Schema.Literals(["changed", "all"]),
  rows: Schema.Array(PlanRow).check(Schema.makeFilter(distinctIds)),
  claims: Schema.Array(PlanClaim).check(Schema.makeFilter(distinctIds)),
  paths: Schema.Array(PathSet).check(Schema.makeFilter(distinctIds)),
  sets: Schema.Array(SubjectSet).check(Schema.makeFilter(distinctIds)),
  changes: Schema.Array(PolicyChange),
  gaps: Schema.Array(Text),
});
export type ChecklistPlan = typeof Structure.Type;

function verifyLinks({ rows, claims, sets, paths }: ChecklistPlan) {
  const known = new Set(paths.map((s) => s.id));
  const inventory = new Map(rows.map((r) => [r.id, new Set(r.claims)]));
  const subjects = new Set(sets.map((s) => s.id));
  const entries = new Map(claims.map((c) => [c.id, c]));
  for (const claim of claims) {
    if (!known.has(claim.impact) || !known.has(claim.governed)) return false;
    if (!inventory.get(claim.row)?.has(claim.id) || !subjects.has(claim.subjects)) return false;
  }
  for (const row of rows) {
    for (const id of row.claims) {
      const claim = entries.get(id);
      if (!belongsTo(row, claim)) return false;
    }
  }
  return true;
}
function belongsTo(row: PlanRow, claim?: PlanClaim) {
  return (
    !!claim &&
    (claim.row === row.id || (row.id === authorityRule && !row.removed && isAuthority(claim)))
  );
}
export const ChecklistPlan = Structure.check(
  Schema.makeFilter(verifyLinks),
  Schema.makeFilter(({ id, ...body }) => id === fingerprint(["tenet.plan/3", body])),
);

// Historical seals bind the original plan ID. Verify it before interning the inline lists.
const InlineClaim = Schema.Struct({
  ...PlanClaim.fields,
  governed: Schema.Array(Relative),
  impact: Schema.Array(Relative),
});
const Inline = Schema.Struct({
  schema: Schema.Literal("tenet.plan/2"),
  id: Digest,
  scope: Structure.fields.scope,
  rows: Structure.fields.rows,
  claims: Schema.Array(InlineClaim).check(Schema.makeFilter(distinctIds)),
  sets: Structure.fields.sets,
  changes: Structure.fields.changes,
  gaps: Structure.fields.gaps,
}).check(Schema.makeFilter(({ id, ...body }) => id === fingerprint(["tenet.plan/2", body])));

function compact(plan: typeof Inline.Type): ChecklistPlan {
  const paths = new Map<Digest, PathSet>();
  const pathId = internPaths(paths);
  const claims = plan.claims.map((c) => ({
    ...c,
    governed: pathId(c.governed),
    impact: pathId(c.impact),
  }));
  return { ...plan, schema: "tenet.plan/3", claims, paths: [...paths.values()] };
}
export const ArchivedPlan = Schema.Union([
  ChecklistPlan,
  Inline.pipe(
    Schema.decodeTo(Structure.check(Schema.makeFilter(verifyLinks)), {
      decode: SchemaGetter.transform(compact),
      encode: SchemaGetter.forbiddenEncoding,
    }),
  ),
]);
