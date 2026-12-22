import { Effect, Option, Schema, Scope } from "effect";
import { Coordinator, problem, type HistoryReader, type ReviewJob } from "../../check/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import { availableHistory } from "./load-archive.ts";
import { historyTools } from "./history-tools.ts";
import { load, type History } from "./load-archive.ts";
import { document, matches, readState } from "../journal/pi-document.ts";
import { resolve } from "../journal/handles.ts";
import { retain } from "../inspection/results.ts";
import { durable } from "../journal/review-errors.ts";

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

type HistoryTarget = { history: History; request: Schema.JsonObject; name: string };

function targets({ history, request, name }: HistoryTarget) {
  const { doc, archive } = history;
  if (name !== "history_read") {
    if (typeof request.claim === "string") {
      const claim = resolve(doc.claims, request.claim);
      return claim ? [claim.id] : [];
    }
    if (name === "history_list" && request.row)
      return doc.claims.filter((c) => c.row === request.row).map((c) => c.id);
  }
  if (name === "history_read" && request.receipt)
    return doc.evidence
      .filter((e) => e.receipt === request.receipt && !e.origin)
      .map((e) => e.claim);
  if (request.conversation === undefined) return [];
  const links = archive.links.filter((link) => {
    if (link.conversation !== request.conversation) return false;
    if (name !== "history_read") return true;
    return (
      link.entry === request.entry &&
      (!request.call || link.call === request.call) &&
      (!request.observation || link.observation === request.observation)
    );
  });
  if (links.some((link) => !link.claims.length)) return [];
  return links.flatMap((link) => link.claims);
}

function historyClaims(input: HistoryTarget & { doc: History["doc"] }) {
  const ids = new Set(targets(input));
  const claims = input.doc.claims.filter((c) => ids.has(c.id));
  // An empty attribution keeps the consultation broad if a historical ID disappeared.
  return claims.length === ids.size ? claims : [];
}

type Bind = NonNullable<Parameters<typeof historyTools>[2]>;
function binding(job: ReviewJob, histories: Parameters<typeof historyTools>[0]): Bind {
  return Effect.fnUntraced(function* (api, context, name, raw, output) {
    const saved = yield* durable(() => api.snapshot(document, context));
    const doc = yield* readState(saved?.state);
    if (!matches(job, doc) || doc.phase !== "open" || api.now() >= job.lease.deadlineMs)
      return yield* problem("Inactive coordinator");
    const request = yield* Schema.decodeUnknownEffect(Schema.JsonObject)(raw).pipe(
      Effect.mapError(() => problem("Invalid history request")),
    );
    const target = (yield* histories).find((h) => h.doc.run === request.run);
    const text = output.output?.find((block) => block.type === "text")?.text;
    if (!target || !text) return yield* problem("History unavailable");
    const { manifest, seal } = target.archive;
    const data = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.JsonObject))(
      text,
    ).pipe(Effect.mapError(() => problem("Invalid history output")));
    yield* retain(
      { job, api, context, doc, batch: undefined },
      {
        claims: historyClaims({ history: target, request, name, doc }),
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
  if (!previous || previous.report.run !== job.lease.previous || !availableHistory(previous))
    return [];
  if (job.store.verifiedProof && !job.store.verifiedProof(previous)) return [];
  const coordinator = Option.getOrNull(yield* Effect.serviceOption(Coordinator));
  if (coordinator?.verifier.trust !== previous.seal.trust) return [];
  const histories = yield* Effect.cached(
    Effect.suspend(() => job.store.read(previous.report.run)).pipe(
      Effect.flatMap((a) =>
        a.manifest === previous.manifest &&
        a.seal.trust === previous.seal.trust &&
        a.report.run === previous.report.run
          ? load(a)
          : Effect.fail(problem("Wrong previous run")),
      ),
      Effect.flatMap((first) =>
        origins(
          job.store,
          first,
          first.doc.claims.map((c) => c.id),
        ),
      ),
      Effect.map((value) => value.histories),
      Scope.provide(yield* Effect.scope),
    ),
  );
  return historyTools(histories, null, binding(job, histories)).list;
});
