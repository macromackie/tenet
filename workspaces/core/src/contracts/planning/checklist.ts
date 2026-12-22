import { Effect, Schema, SchemaGetter, SchemaIssue } from "effect";
import { Digest, fingerprint } from "../../snapshot/index.ts";
import {
  AttributedImpact,
  PlanClaim,
  PlanRow,
  SubjectSet,
  PathSet,
  pathDigest,
  subjectId,
  type Subject,
} from "./plan-schema.ts";
import { Tables, tables, unpack } from "./plan-tables.ts";
import { PolicyChange } from "./authority.ts";
import { pathVectors } from "./tool-targets.ts";
import { authorityRule } from "./contract-claims.ts";
import { invalid } from "../policy/errors.ts";
import { compare, distinctIds, Text, decode } from "../policy/policy-values.ts";

export function isAuthority(claim: PlanClaim) {
  return (
    claim.binding.kind === "embedded" &&
    claim.binding.rule === authorityRule &&
    claim.cell === "head/head"
  );
}

function pathIds() {
  const vectors = pathVectors();
  const ids = new Map<readonly string[], Digest>();
  return (paths: readonly string[]) => ids.getOrInsertComputed(vectors(paths), pathDigest);
}

export function intern() {
  const digest = pathIds();
  const paths = new Map<Digest, PathSet>();
  const sets = new Map<Digest, SubjectSet>();
  const ids = new Map<readonly Subject[], Digest>();
  function pathId(input: readonly string[]) {
    const id = digest(input);
    paths.getOrInsert(id, { id, paths: input });
    return id;
  }
  const subjectsFor = Effect.fnUntraced(function* (subjects: readonly Subject[]) {
    const existing = ids.get(subjects);
    if (existing) return existing;
    const members = subjects.toSorted((a, b) => compare(a.id, b.id));
    for (const [i, member] of members.entries()) {
      if (member.id === members[i - 1]?.id) return yield* invalid("Duplicate subject " + member.id);
    }
    const id = subjectId(members, digest);
    sets.set(id, { id, members });
    ids.set(subjects, id);
    return id;
  });
  function lists() {
    return {
      paths: [...paths.values()],
      sets: [...sets.values()].sort((a, b) => compare(a.id, b.id)),
    };
  }
  return { pathId, subjectsFor, lists };
}

const fields = {
  scope: Schema.Literals(["changed", "all"]),
  rows: Schema.Array(PlanRow).check(Schema.makeFilter(distinctIds)),
  claims: Schema.Array(PlanClaim).check(Schema.makeFilter(distinctIds)),
  attribution: Schema.optionalKey(AttributedImpact),
  changes: Schema.Array(PolicyChange),
  gaps: Schema.Array(Text),
};
const Structure = Schema.Struct({
  schema: Schema.Literal("tenet.plan/3"),
  id: Digest,
  ...fields,
  paths: Schema.Array(PathSet).check(Schema.makeFilter(distinctIds)),
  sets: Schema.Array(SubjectSet).check(Schema.makeFilter(distinctIds)),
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
const Payload = Schema.Struct({
  format: Schema.Literal("tenet.plan/4"),
  ...fields,
  ...Tables.fields,
});
type Payload = typeof Payload.Type;

function freeze(value: unknown) {
  if (value === null || typeof value !== "object" || Object.isFrozen(value)) return;
  if (Array.isArray(value)) {
    for (const item of value) freeze(item);
  } else {
    for (const item of Object.values(value)) freeze(item);
  }
  Object.freeze(value);
}

const verified = new WeakSet<object>();
const Inventory = Schema.declare(
  (input): input is ChecklistPlan =>
    typeof input === "object" && input !== null && verified.has(input),
);
// A repeat read still checks the entire wire payload. Keep no plan alive just for reuse.
let recent: WeakRef<ChecklistPlan> | undefined;
function inventory(body: Payload, expected?: Digest) {
  const id = fingerprint([body.format, body]);
  if (expected !== undefined && expected !== id) return;
  const known = recent?.deref();
  if (known?.id === id) return known;
  const lists = unpack(body, pathIds());
  if (!lists) return;
  const plan: ChecklistPlan = { ...body, id, schema: "tenet.plan/3", ...lists };
  if (!verifyLinks(plan)) return;
  freeze(lists);
  // JSON and worker IPC copy only the tables. Consumers see the same read-only lists.
  Object.defineProperties(plan, {
    schema: { enumerable: false },
    sets: { enumerable: false },
    paths: { enumerable: false },
  });
  freeze(plan);
  verified.add(plan);
  recent = new WeakRef(plan);
  return plan;
}
export const ArchivedPlan = Schema.Struct({ ...Payload.fields, id: Digest }).pipe(
  Schema.decodeTo(Inventory, {
    decode: SchemaGetter.transformEffect(({ id, ...body }) => {
      const plan = inventory(body, id);
      return plan
        ? Effect.succeed(plan)
        : Effect.fail(new SchemaIssue.InvalidValue({ message: "Invalid checklist plan" }));
    }),
    encode: SchemaGetter.forbiddenEncoding,
  }),
);
const Runtime = Structure.check(
  Schema.makeFilter(verifyLinks),
  Schema.makeFilter(({ id, ...body }) => id === fingerprint(["tenet.plan/3", body])),
);
export const ChecklistPlan = Schema.Union([Inventory, ArchivedPlan, Runtime]);

export const seal = Effect.fnUntraced(function* ({
  sets,
  paths,
  ...rest
}: Omit<ChecklistPlan, "schema" | "id">) {
  const body = yield* decode(Payload, { format: "tenet.plan/4", ...rest, ...tables(sets, paths) });
  const plan = inventory(body);
  if (!plan) return yield* invalid("Invalid checklist plan");
  return plan;
});
