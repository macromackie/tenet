import Ajv2020 from "ajv/dist/2020.js";
import { Effect, Schema } from "effect";
import type {
  AskReport,
  CheckReport,
  ErrorReport,
  StatusReport,
  SyncReport,
} from "@tenet/core/check";
import askSchema from "../../../core/schemas/ask.schema.json";
import checkSchema from "../../../core/schemas/check.schema.json";
import errorSchema from "../../../core/schemas/error.schema.json";
import statusSchema from "../../../core/schemas/status.schema.json";
import syncSchema from "../../../core/schemas/sync.schema.json";
import { attempt, expectThat, failure } from "../errors.ts";

export const schemas = {
  ask: askSchema,
  check: checkSchema,
  error: errorSchema,
  status: statusSchema,
  sync: syncSchema,
};

const ajv = new Ajv2020({ strict: true });

function decoder<T>(name: keyof typeof schemas) {
  return Effect.fn("tenet.web.decode." + name)(function* (source: string) {
    const validate = yield* attempt("Compile " + name, () => ajv.compile<T>(schemas[name]));
    const codec = Schema.fromJsonString(Schema.declare<T>(validate));
    return yield* Schema.decodeUnknownEffect(codec)(source).pipe(Effect.mapError(failure(name)));
  });
}

export const errorDocument = decoder<ErrorReport>("error");
const check = decoder<CheckReport>("check");
export const status = decoder<StatusReport>("status");
export const answer = decoder<AskReport>("ask");
export const sync = decoder<SyncReport>("sync");

function supported({ claims, rows }: CheckReport, finding: CheckReport["findings"][number]) {
  return claims.some(
    (claim) =>
      finding.claims.includes(claim.id) &&
      finding.clauses.includes(claim.clause) &&
      claim.findings.includes(finding.id) &&
      finding.evidence.some((id) => claim.evidence.includes(id)) &&
      rows.some((row) => row.id === claim.row && row.findings.includes(finding.id)),
  );
}

export const report = Effect.fn("tenet.web.report")(function* (source: string) {
  const result = yield* check(source);
  const { counts, rows, claims } = result;
  const ids = new Set(rows.map((row) => row.id));
  yield* expectThat(ids.size === rows.length && ids.size === counts.total, "Invalid row inventory");
  const byClaim = new Map(claims.map((claim) => [claim.id, claim]));
  yield* expectThat(byClaim.size === claims.length, "Duplicate claim");
  for (const row of rows) {
    yield* expectThat(
      row.settled && row.state !== "pending" && row.state !== "running",
      "Open row " + row.id,
    );
    for (const id of row.claims) {
      const claim = byClaim.get(id);
      yield* expectThat(
        claim?.settled === true && claim.row === row.id,
        "Invalid claim for " + row.id,
      );
      byClaim.delete(id);
    }
  }
  yield* expectThat(byClaim.size === 0, "Unassigned claim");
  for (const state of ["pass", "fail", "unchanged", "unaffected", "inconclusive"] as const) {
    const actual = rows.filter((row) => row.state === state).length;
    yield* expectThat(actual === counts[state], "Incorrect count for " + state);
  }
  for (const finding of result.findings)
    yield* expectThat(supported(result, finding), "Missing evidence for " + finding.id);
  return result;
});
