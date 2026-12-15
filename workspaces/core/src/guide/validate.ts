import { Effect, Schema } from "effect";
import { ReshapeAction } from "../contracts/index.ts";
import { Finding } from "../evidence/index.ts";
import type { OperationRef } from "../graph/index.ts";
import { GuideValidationError } from "./errors.ts";

const Text = Schema.NonEmptyString;
const List = Schema.Array(Text).check(Schema.isUnique());
const Positive = Schema.Int.check(Schema.isGreaterThan(0));
const strict: { onExcessProperty: "error" } = { onExcessProperty: "error" };

export const LastRun = Schema.Struct({
  run: Text,
  snapshot: Text,
  complete: Schema.Boolean,
  requested: Schema.Natural,
  unverified: Schema.Natural,
  violated: Schema.Natural,
});
export type LastRun = typeof LastRun.Type;

const Legacy = Schema.Struct({
  count: Schema.Natural,
  locks: List,
  packCovered: Schema.Natural,
  localProduct: Schema.Natural,
  obsolete: Schema.Natural,
  contracts: Schema.Array(
    Schema.Struct({
      path: Text,
      scopeRoot: Text,
      legacyName: Text,
      disposition: Schema.Literals(["pack-covered", "local-product", "obsolete"]),
      proposedId: Text,
      proposedKind: Schema.Literals(["boundary", "package"]),
      proposedGoverns: Schema.Array(Text),
      hasLocalAdaptations: Schema.Boolean,
      hasChecks: Schema.Boolean,
    }),
  ),
});

export const Summary = Schema.Struct({
  packs: List,
  contracts: Schema.Natural,
  legacy: Schema.optionalKey(Legacy),
  last_run: Schema.NullOr(LastRun),
  next_action: Text,
});
export type Summary = typeof Summary.Type;

export const Placement = Schema.Struct({
  path: Text,
  owner: Schema.NullOr(Text),
  generated: Schema.Boolean,
  name_conforms: Schema.NullOr(Schema.Boolean),
  placement_conforms: Schema.NullOr(Schema.Boolean),
  example: Schema.NullOr(Text),
  allowed_dependencies: List,
  requirements: List,
  effects: List,
  hazards: List,
  verification: List,
  edit_footprint: List,
});
export type Placement = typeof Placement.Type;

const header = { schema: Schema.Literal("tenet.status/1"), snapshot: Text };
export const Status = Schema.Union([
  Schema.Struct({
    ...header,
    mode: Schema.Literal("repository"),
    repository: Summary,
    guide: Schema.optionalKey(Schema.Never),
  }),
  Schema.Struct({
    ...header,
    mode: Schema.Literals(["guide", "hypothetical"]),
    guide: Placement,
    repository: Schema.optionalKey(Schema.Never),
  }),
]);
export type Status = typeof Status.Type;

const Operation = Schema.Struct({
  id: Text,
  path: Text,
  line: Positive,
  column: Positive,
  kind: Schema.Literals([
    "call",
    "eval",
    "dynamic-import",
    "child-process",
    "fs-write",
    "unsafe-block",
    "raw-sql",
    "network",
  ]),
  target: Text,
  callee: Schema.NullOr(Text),
}) satisfies Schema.Codec<OperationRef>;

export const Advisory = Schema.Struct({
  kind: ReshapeAction,
  subject: Text,
  summary: Text,
  detail: Text,
  evidence: Schema.optionalKey(List),
  mechanism: Schema.optionalKey(Text),
  paths: Schema.optionalKey(List),
  operations: Schema.optionalKey(Schema.Array(Operation)),
  exclusions: Schema.optionalKey(List),
  source: Schema.optionalKey(Text),
});
export type Advisory = typeof Advisory.Type;

export const RoadmapStep = Schema.Struct({
  ...Advisory.fields,
  kind: Schema.Literals([...ReshapeAction.literals, "boundary", "complexity", "stale-scope"]),
  owner: Schema.NullOr(Text),
  order: Positive,
  findings: Schema.Array(Finding),
  dependencyRank: Schema.Natural,
  advisory: Schema.Boolean,
}).check(Schema.makeFilter((step) => step.advisory === (step.findings.length === 0)));
export type RoadmapStep = typeof RoadmapStep.Type;

export const Roadmap = Schema.Struct({
  snapshot: Text,
  steps: Schema.Array(RoadmapStep).check(
    Schema.makeFilter((steps) => steps.every((step, i) => step.order === i + 1)),
  ),
  gaps: Schema.Array(Text),
});
export type Roadmap = typeof Roadmap.Type;

function invalid(cause: Schema.SchemaError) {
  return new GuideValidationError({ message: cause.message, cause });
}

export const validateStatus = Effect.fn("tenet.guide.validateStatus")(function* (raw: unknown) {
  return yield* Schema.decodeUnknownEffect(Status, strict)(raw).pipe(Effect.mapError(invalid));
});

export const validateRoadmap = Effect.fn("tenet.guide.validateRoadmap")(function* (raw: unknown) {
  return yield* Schema.decodeUnknownEffect(Roadmap, strict)(raw).pipe(Effect.mapError(invalid));
});

export function encode<A>(schema: Schema.Codec<A, A>, value: A) {
  return Schema.encodeEffect(schema, strict)(value).pipe(Effect.mapError(invalid));
}
