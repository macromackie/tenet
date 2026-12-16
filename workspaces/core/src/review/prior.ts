import { Effect, Option, Schema } from "effect";
import { Coordinator, problem, type HistoryReader, type ReviewJob } from "../check/index.ts";
import { Json, type Digest } from "../snapshot/index.ts";
import { historyTools, load, type History } from "./history.ts";
import { document, matches, readState } from "./document.ts";
import { retain } from "./results.ts";
import { durable } from "./errors.ts";

export const origins = Effect.fnUntraced(function* (
  store: HistoryReader,
  first: History,
  claims: readonly Digest[],
) {
  const histories = [first];
  const missing = [...first.archive.missing];
  const pins = new Map<string, Digest>();
  for (const c of first.doc.claims) {
    if (!c.origin || !claims.includes(c.id)) continue;
    const { run, manifest } = c.origin;
    if (!first.archive.seal.origins.includes(run) || (pins.has(run) && pins.get(run) !== manifest))
      return yield* problem("Invalid origin pin");
    pins.set(run, manifest);
  }
  for (const [run, pin] of pins) {
    const history = yield* store.read(run).pipe(
      Effect.flatMap((a) =>
        a.manifest === pin && a.seal.trust === first.archive.seal.trust && a.report.run === run
          ? load(a)
          : Effect.fail(problem("Wrong origin")),
      ),
      Effect.catch(() => Effect.succeed(null)),
    );
    if (history) histories.push(history);
    else missing.push("Unavailable origin " + run);
  }
  return { histories, missing };
});

type Bind = NonNullable<Parameters<typeof historyTools>[2]>;
function binding(job: ReviewJob, histories: History[]): Bind {
  return Effect.fnUntraced(function* (api, context, name, raw, output) {
    const saved = yield* durable(() => api.snapshot(document, context));
    const doc = yield* readState(saved?.state);
    if (!matches(job, doc) || doc.phase !== "open" || api.now() >= job.lease.deadlineMs)
      return yield* problem("Inactive coordinator");
    const request = yield* Schema.decodeUnknownEffect(Json)(raw).pipe(
      Effect.mapError(() => problem("Invalid history request")),
    );
    const target = histories.find(
      (h) => typeof raw === "object" && raw && "run" in raw && h.doc.run === raw.run,
    );
    const text = output.output?.find((block) => block.type === "text")?.text;
    if (!target || !text) return yield* problem("History unavailable");
    const { manifest, seal } = target.archive;
    const data = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.JsonObject))(
      text,
    ).pipe(Effect.mapError(() => problem("Invalid history output")));
    yield* retain(
      { job, api, context, doc, batch: undefined },
      {
        claims: doc.claims.filter((c) => !c.settled),
        kind: "history",
        side: "head",
        history: { run: seal.run, manifest },
        source: manifest,
        request: [name, request],
      },
      { data, ranges: [], gaps: [] },
    );
  });
}

export const priorTools = Effect.fn("tenet.review.priorTools")(function* (job: ReviewJob) {
  const previous = job.previous;
  if (!previous || previous.report.run !== job.lease.previous) return [];
  const coordinator = Option.getOrNull(yield* Effect.serviceOption(Coordinator));
  if (!coordinator?.authorized || coordinator.verifier.trust !== previous.seal.trust) return [];
  const histories = yield* job.store.read(previous.report.run).pipe(
    Effect.flatMap((a) =>
      a.manifest === previous.manifest ? load(a) : Effect.fail(problem("Wrong previous run")),
    ),
    Effect.flatMap((first) =>
      origins(
        job.store,
        first,
        first.doc.claims.map((c) => c.id),
      ),
    ),
    Effect.map((value) => value.histories),
    Effect.catch(() => Effect.succeed([])),
  );
  return historyTools(histories, null, binding(job, histories)).list;
});
