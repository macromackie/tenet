/** Collecting Effect `NativeSpan` records for one job and summarizing per-stage timings. */
import { Exit, Option, Tracer } from 'effect';
import type { StageTiming } from '../../protocol/index.mts';
import { TRACE_STORAGE } from './trace-storage.mts';
import type { RecordedSpan, RunCollectedInput, TraceCollector } from './types.mts';

const NS_PER_MS = 1_000_000;
const NS_PER_MS_BIGINT = 1_000_000n;

type SnapshotSpanInput = Readonly<{ nowNs: bigint; span: Tracer.NativeSpan }>;
type ReadEndNsInput = Readonly<{ nowNs: bigint; status: Tracer.SpanStatus }>;
type ReadErrorDeltaInput = Readonly<{ isError: boolean }>;
type ReadDurationInput = Readonly<{ endNs: bigint; startNs: bigint }>;
type StageBucket = Readonly<{ calls: number; durationMs: number; errors: number }>;
type ReadStageTimingInput = Readonly<{ buckets: ReadonlyMap<string, StageBucket>; stage: string }>;
type SummarizeInput = Readonly<{ spans: readonly RecordedSpan[] }>;
type MergeBucketInput = Readonly<{ existing: Option.Option<StageBucket>; span: RecordedSpan }>;

function readEndNs({ nowNs, status }: ReadEndNsInput): bigint {
  if (status._tag === 'Ended') {
    return status.endTime;
  }

  return nowNs;
}

function readErrorDelta({ isError }: ReadErrorDeltaInput): number {
  if (isError) {
    return 1;
  }

  return 0;
}

function readDurationMs({ endNs, startNs }: ReadDurationInput): number {
  const rawMs = Number(endNs - startNs) / NS_PER_MS;
  const rounded = Math.round(rawMs);

  return Math.max(0, rounded);
}

function buildRecordedSpan({ nowNs, span }: SnapshotSpanInput): RecordedSpan {
  const { status } = span;
  const isFinished = status._tag === 'Ended';
  const endNs = readEndNs({ nowNs, status });
  const isError = isFinished && Exit.isFailure(status.exit);
  const durationMs = readDurationMs({ endNs, startNs: status.startTime });
  const attributes = new Map(span.attributes);

  const base: RecordedSpan = {
    attributes,
    durationMs,
    endNs,
    isError,
    isFinished,
    name: span.name,
    spanId: span.spanId,
    startNs: status.startTime,
    traceId: span.traceId,
  };

  if (Option.isSome(span.parent)) {
    return { ...base, parentSpanId: span.parent.value.spanId };
  }

  return base;
}

function mergeStageBucket({ existing, span }: MergeBucketInput): StageBucket {
  const errorDelta = readErrorDelta({ isError: span.isError });

  if (Option.isNone(existing)) {
    return { calls: 1, durationMs: span.durationMs, errors: errorDelta };
  }

  const prior = existing.value;

  return {
    calls: prior.calls + 1,
    durationMs: prior.durationMs + span.durationMs,
    errors: prior.errors + errorDelta,
  };
}

function readStageTiming({ buckets, stage }: ReadStageTimingInput): StageTiming {
  const bucket = buckets.get(stage) ?? { calls: 0, durationMs: 0, errors: 0 };

  return {
    calls: bucket.calls,
    duration_ms: bucket.durationMs,
    errors: bucket.errors,
    stage,
  };
}

function summarizeRecordedSpans({ spans }: SummarizeInput): readonly StageTiming[] {
  const buckets = new Map<string, StageBucket>();

  for (const span of spans) {
    const current = buckets.get(span.name);
    const existing = Option.fromUndefinedOr(current);
    const merged = mergeStageBucket({ existing, span });

    buckets.set(span.name, merged);
  }

  const names = [...buckets.keys()].toSorted();

  return names.map((stage) => readStageTiming({ buckets, stage }));
}

/** Creates an Effect `Tracer`-backed collector capturing every span started inside `run`. */
export function createTraceCollector(): TraceCollector {
  const nativeSpans: Tracer.NativeSpan[] = [];

  function openSpan(options: Parameters<Tracer.Tracer['span']>[0]): Tracer.Span {
    const span = new Tracer.NativeSpan(options);

    nativeSpans.push(span);

    return span;
  }

  const tracer = Tracer.make({ span: openSpan });

  function readSpans(): readonly RecordedSpan[] {
    const nowMs = Date.now();
    const nowNs = BigInt(nowMs) * NS_PER_MS_BIGINT;

    return nativeSpans.map((span) => buildRecordedSpan({ nowNs, span }));
  }

  function summarizeStages(): readonly StageTiming[] {
    const spans = readSpans();

    return summarizeRecordedSpans({ spans });
  }

  async function run<Output>({ run: runBody }: RunCollectedInput<Output>): Promise<Output> {
    const rootContext = { parent: Option.none<Tracer.AnySpan>(), tracer };

    return await TRACE_STORAGE.run(rootContext, runBody);
  }

  return { readSpans, run, summarizeStages };
}
