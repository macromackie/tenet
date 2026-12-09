/** Shared types for Effect `Tracer`-backed job telemetry and optional Chrome trace export. */
import type { Option, Tracer } from 'effect';
import type { StageTiming } from '../../protocol/index.mts';

/** Canonical traced stage names across Tenet jobs. */
export type StageName =
  | 'cases'
  | 'check'
  | 'draft'
  | 'exam_reading'
  | 'exam_script'
  | 'find'
  | 'fix'
  | 'judge'
  | 'model'
  | 'sandbox'
  | 'shadow'
  | 'sharpen'
  | 'survey'
  | 'validate';

/** Scalar attributes attached to an Effect span. */
export type TraceAttributes = Readonly<Record<string, boolean | number | string>>;

/** Active tracer and optional parent span propagated across async boundaries. */
export type ActiveTrace = Readonly<{
  parent: Option.Option<Tracer.AnySpan>;
  tracer: Tracer.Tracer;
}>;

/** Snapshot of one Effect `NativeSpan` for stage rollups and trace file export. */
export type RecordedSpan = Readonly<{
  attributes: ReadonlyMap<string, unknown>;
  durationMs: number;
  endNs: bigint;
  isError: boolean;
  isFinished: boolean;
  name: string;
  parentSpanId?: string;
  spanId: string;
  startNs: bigint;
  traceId: string;
}>;

/** Input of `TraceCollector.run`. */
export type RunCollectedInput<Output> = Readonly<{ run: () => Promise<Output> }>;

/** Collector bound to one job invocation via Effect `Tracer.make`. */
export type TraceCollector = Readonly<{
  readSpans: () => readonly RecordedSpan[];
  run: <Output>(input: RunCollectedInput<Output>) => Promise<Output>;
  summarizeStages: () => readonly StageTiming[];
}>;
