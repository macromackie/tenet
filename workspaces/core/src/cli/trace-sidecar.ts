import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import { join } from "node:path";
import { Effect, Schema as S, Tracer } from "effect";
import { CheckReport } from "../check/index.ts";
import { ioError } from "./io.ts";

const publication = S.Literals([
  "tenet.check.publish",
  "tenet.storage.preparePublication",
  "tenet.storage.publishArchive",
]);
const isPublication = S.is(publication);
const time = S.Natural.check(S.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER));
const PublicationSpan = S.Struct({
  id: S.NonEmptyString,
  parent: S.NullOr(S.NonEmptyString),
  name: publication,
  startedMs: time,
  endedMs: time,
}).check(S.makeFilter((s) => s.startedMs <= s.endedMs));

export const TraceSidecar = S.Struct({
  run: CheckReport.fields.run,
  startedMs: time,
  finishedMs: time,
  elapsedMs: S.optionalKey(time),
  eventLoopLag: S.optionalKey(
    S.Struct({
      intervalMs: time,
      samples: time,
      maxMs: time,
      over50Ms: time,
    }),
  ),
  droppedPublicationSpans: S.optionalKey(time),
  spans: S.NonEmptyArray(PublicationSpan).check(S.isMaxLength(3)),
}).check(
  S.makeFilter(({ startedMs, finishedMs, spans }) => {
    const ids = new Set(spans.map((s) => s.id));
    const names = new Set(spans.map((s) => s.name));
    return (
      startedMs <= finishedMs &&
      ids.size === spans.length &&
      names.size === spans.length &&
      spans.every((s) => s.parent === null || (s.parent !== s.id && ids.has(s.parent)))
    );
  }),
);
export type TraceSidecar = typeof TraceSidecar.Type;

const json = S.fromJsonString(TraceSidecar);
const encode = S.encodeSync(json);
const decode = S.decodeUnknownSync(json, { onExcessProperty: "error" });

function trusted(path: string, mask: number) {
  const info = fs.lstatSync(path);
  assert(info.isDirectory() && info.uid === process.getuid?.() && !(info.mode & mask));
}
function location(root: string, run: string, create: boolean) {
  assert(S.is(CheckReport.fields.run)(run));
  const metadata = join(root, ".tenet");
  trusted(metadata, 0o022);
  const base = join(metadata, "v2");
  trusted(base, 0o077);
  const dir = join(base, "traces");
  if (create && !fs.lstatSync(dir, { throwIfNoEntry: false })) fs.mkdirSync(dir, { mode: 0o700 });
  trusted(dir, 0o077);
  return join(dir, run + ".json");
}

export function readTraceSidecar(root: string, run: string) {
  return Effect.try({
    try: () => {
      const path = location(root, run, false);
      const info = fs.lstatSync(path);
      assert(info.isFile() && info.nlink === 1 && info.size <= 8192);
      assert(info.uid === process.getuid?.() && !(info.mode & 0o077));
      const raw = fs.readFileSync(path, { flag: fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW });
      const trace = decode(new TextDecoder("utf-8", { fatal: true }).decode(raw));
      return trace.run === run ? trace : null;
    },
    catch: ioError,
  }).pipe(Effect.orElseSucceed(() => null));
}

function writeTraceSidecar(root: string, data: TraceSidecar) {
  const open = Effect.try({
    try: () => {
      const path = location(root, data.run, true);
      const temp = path + "." + crypto.randomUUID() + ".tmp";
      return { path, temp, fd: fs.openSync(temp, "wx", 0o600) };
    },
    catch: ioError,
  });
  return Effect.acquireUseRelease(
    open,
    ({ fd, temp, path }) =>
      Effect.try({
        try: () => {
          fs.writeFileSync(fd, encode(data));
          fs.renameSync(temp, path);
        },
        catch: ioError,
      }),
    ({ fd, temp }, exit) =>
      Effect.try(() => fs.closeSync(fd)).pipe(
        Effect.ignore,
        Effect.andThen(
          exit._tag === "Failure"
            ? Effect.try(() => fs.unlinkSync(temp)).pipe(Effect.ignore)
            : Effect.void,
        ),
      ),
  ).pipe(Effect.ignore);
}

function spans(observed: Tracer.Span[]) {
  const result: (typeof PublicationSpan.Type)[] = [];
  const ids = new Set<string>();
  for (const span of observed) {
    const { status, name, spanId } = span;
    if (status._tag !== "Ended" || !isPublication(name)) continue;
    let parent = span.parent;
    while (parent._tag === "Some" && !ids.has(parent.value.spanId) && parent.value._tag === "Span")
      parent = parent.value.parent;
    const id = parent._tag === "Some" ? parent.value.spanId : null;
    result.push({
      id: spanId,
      name,
      parent: id && ids.has(id) ? id : null,
      startedMs: Number(status.startTime / 1_000_000n),
      endedMs: Number(status.endTime / 1_000_000n),
    });
    ids.add(spanId);
  }
  return result;
}

function monitor() {
  const intervalMs = 10;
  const start = performance.now();
  let previous = start,
    samples = 0,
    maxMs = 0,
    over50Ms = 0;
  function tick() {
    const now = performance.now();
    const delay = now - previous - intervalMs;
    previous = now;
    samples++;
    maxMs = Math.max(maxMs, Math.round(delay));
    if (delay >= 50) over50Ms++;
  }
  const timer = setInterval(tick, intervalMs);
  function snapshot() {
    if (performance.now() - previous >= intervalMs) tick();
    return {
      elapsedMs: Math.round(performance.now() - start),
      eventLoopLag: { intervalMs, samples, maxMs, over50Ms },
    };
  }
  return { snapshot, stop: () => clearInterval(timer) };
}

export function tracePublication(root: string, startedMs: number) {
  return <E, R>(work: Effect.Effect<CheckReport, E, R>) =>
    Effect.gen(function* () {
      const parent = yield* Effect.tracer;
      const observed = new Map<string, Tracer.Span>();
      let droppedPublicationSpans = 0;
      const lag = yield* Effect.acquireRelease(Effect.sync(monitor), (clock) =>
        Effect.sync(clock.stop),
      );
      const tracer = Tracer.make({
        context: parent.context,
        span(options) {
          const span = parent.span(options);
          if (isPublication(span.name)) {
            if (observed.has(span.name)) droppedPublicationSpans++;
            observed.set(span.name, span);
          }
          return span;
        },
      });
      const report = yield* work.pipe(Effect.withTracer(tracer));
      const finishedMs = Date.now();
      // Joining an existing run must preserve the publisher's timing.
      const [first, ...rest] = spans([...observed.values()]);
      if (first)
        yield* writeTraceSidecar(root, {
          run: report.run,
          startedMs,
          finishedMs,
          ...lag.snapshot(),
          droppedPublicationSpans,
          spans: [first, ...rest],
        });
      return report;
    }).pipe(Effect.scoped);
}
