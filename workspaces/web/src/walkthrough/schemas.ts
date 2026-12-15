import { isDeepStrictEqual } from "node:util";
import Ajv2020 from "ajv/dist/2020.js";
import { Effect, Schema } from "effect";
import type { Event } from "@tenet/core/cli";
import type { CheckReport, AskReport } from "@tenet/core/evidence";
import type { Status } from "@tenet/core/guide";
import type { SyncPlan } from "@tenet/core/packs";
import errorSchema from "../../../core/schemas/error.schema.json";
import askSchema from "../../../core/schemas/ask.schema.json";
import checkSchema from "../../../core/schemas/check.schema.json";
import eventSchema from "../../../core/schemas/event.schema.json";
import statusSchema from "../../../core/schemas/status.schema.json";
import syncSchema from "../../../core/schemas/sync.schema.json";
import { attempt, expectThat, failure, WebBuildError } from "../errors.ts";

const ajv = new Ajv2020({ strict: true, schemas: [checkSchema] });

function decoder<T>(name: string, schema: object) {
  return Effect.fn("tenet.web.decode." + name)(function* (source: string) {
    const validate = yield* attempt("Compile " + name, () => ajv.compile<T>(schema));
    const codec = Schema.fromJsonString(Schema.declare<T>(validate));
    return yield* Schema.decodeUnknownEffect(codec)(source).pipe(Effect.mapError(failure(name)));
  });
}

export const errorDocument = decoder<{ code: string; hint?: string }>("error", errorSchema);
const check = decoder<CheckReport>("check", checkSchema);
const event = decoder<Event>("event", eventSchema);
export const status = decoder<Status>("status", statusSchema);
export const answer = decoder<AskReport>("ask", askSchema);
export const sync = decoder<SyncPlan>("sync", syncSchema);

const outcomes: readonly CheckReport["obligations"][number]["outcome"][] = [
  "holds",
  "violated",
  "unverified",
  "excluded",
];

const manifest = Schema.fromJsonString(
  Schema.Struct({
    inventory: Schema.Struct({
      items: Schema.Array(Schema.Struct({ cell: Schema.String, id: Schema.String })),
    }),
  }),
);

export const inventory = Effect.fn("tenet.web.inventory")(function* (
  source: string,
  result: CheckReport,
) {
  const { inventory } = yield* Schema.decodeUnknownEffect(manifest)(source).pipe(
    Effect.mapError(failure("manifest")),
  );
  const ids = inventory.items.filter((item) => item.cell.endsWith("/head")).map((item) => item.id);
  const expected = result.obligations.map((row) => row.id);
  yield* expectThat(
    isDeepStrictEqual(ids.sort(), expected.sort()),
    "Manifest differs from sealed obligations",
  );
});

const reconcile = Effect.fn("tenet.web.reconcile")(function* (report: CheckReport) {
  const { coverage, obligations, findings, run } = report;
  const ids = new Set(obligations.map((row) => row.id));
  yield* expectThat(ids.size === obligations.length, "Duplicate obligation");
  const expanded = obligations.some((row) => row.outcome === "excluded");
  const grouped =
    report.schema === "tenet.check/2" ? report.exclusions.reduce((n, g) => n + g.count, 0) : 0;
  if (report.schema === "tenet.check/2")
    yield* expectThat(grouped === coverage.excluded, "Incorrect exclusion groups");
  const omitted = expanded ? 0 : grouped;
  yield* expectThat(ids.size + omitted === coverage.applicable, "Incorrect applicable count");
  for (const outcome of outcomes) {
    const count = obligations.filter((row) => row.outcome === outcome).length;
    yield* expectThat(
      count + (outcome === "excluded" ? omitted : 0) === coverage[outcome],
      "Incorrect coverage for " + outcome,
    );
  }
  yield* expectThat(
    coverage.reused === obligations.filter((row) => row.reused).length,
    "Incorrect reuse count",
  );
  yield* expectThat(
    coverage.applicable === coverage.requested + coverage.excluded,
    "Incorrect exclusions",
  );
  yield* expectThat(
    coverage.requested === coverage.holds + coverage.violated + coverage.unverified,
    "Incorrect request count",
  );
  for (const finding of findings) {
    yield* expectThat(finding.ask === run + "/" + finding.id, "Mismatched finding reference");
    const linked = obligations.some(
      (row) =>
        row.outcome === "violated" &&
        row.clause === finding.clause &&
        row.evidence.includes(finding.evidence[0]),
    );
    yield* expectThat(linked, "Missing evidence for " + finding.ask);
  }
  return report;
});

export function report(source: string) {
  return check(source).pipe(Effect.flatMap(reconcile));
}

export const events = Effect.fn("tenet.web.events")(function* (source: string, live: boolean) {
  const lines = yield* Effect.forEach(source.trimEnd().split("\n"), (line) => event(line));
  const terminal = lines.pop();
  if (terminal?.type !== "result")
    return yield* new WebBuildError({ message: "Missing result event" });
  const result = yield* reconcile(terminal.report);
  yield* expectThat(terminal.run === result.run, "Mismatched result run");
  const pending = new Map(result.obligations.map((row) => [row.id, row.outcome]));
  for (const line of lines) {
    if (line.type !== "progress")
      return yield* new WebBuildError({ message: "Unexpected result event" });
    yield* expectThat(line.run === result.run, "Mismatched progress run");
    const { id, outcome, failures } = line.data;
    yield* expectThat(pending.get(id) === outcome, "Unexpected progress for " + id);
    yield* expectThat(
      failures.length > 0 === (outcome === "violated"),
      "Unexpected failures for " + id,
    );
    pending.delete(id);
  }
  yield* expectThat(
    live ? pending.size === 0 : lines.length === 0,
    "Incorrect progress event count",
  );
  return result;
});
