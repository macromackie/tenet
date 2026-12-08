/** Exporting collected Effect spans as a Chrome Trace / Perfetto JSON file. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { RecordedSpan } from './types.mts';

const NS_PER_US = 1_000;
const JSON_INDENT = 2;

/** Input of `writeTraceFile`. */
type WriteTraceFileInput = Readonly<{
  path: string;
  spans: readonly RecordedSpan[];
}>;

type ChromeTraceEvent = Readonly<{
  args: Readonly<Record<string, unknown>>;
  cat: string;
  dur: number;
  name: string;
  ph: 'X';
  pid: number;
  tid: string;
  ts: number;
}>;

type BuildEventInput = Readonly<{ originNs: bigint; span: RecordedSpan }>;
type ReadMicrosInput = Readonly<{ deltaNs: bigint; minimum: number }>;

function readOriginNs(spans: readonly RecordedSpan[]): bigint {
  const first = spans[0];

  if (first === undefined) {
    return 0n;
  }

  let earliest = first.startNs;

  for (const span of spans) {
    if (span.startNs < earliest) {
      earliest = span.startNs;
    }
  }

  return earliest;
}

function readMicros({ deltaNs, minimum }: ReadMicrosInput): number {
  const raw = Number(deltaNs) / NS_PER_US;
  const rounded = Math.round(raw);

  return Math.max(minimum, rounded);
}

function buildChromeEvent({ originNs, span }: BuildEventInput): ChromeTraceEvent {
  const ts = readMicros({ deltaNs: span.startNs - originNs, minimum: 0 });
  const dur = readMicros({ deltaNs: span.endNs - span.startNs, minimum: 1 });

  const args: Record<string, unknown> = {
    finished: span.isFinished,
    span_id: span.spanId,
    trace_id: span.traceId,
  };

  for (const [key, value] of span.attributes) {
    Reflect.set(args, key, value);
  }

  if (span.parentSpanId !== undefined) {
    Reflect.set(args, 'parent_span_id', span.parentSpanId);
  }

  if (span.isError) {
    Reflect.set(args, 'error', true);
  }

  return { args, cat: 'tenet', dur, name: span.name, ph: 'X', pid: 1, tid: span.name, ts };
}

/** Writes `spans` in Chrome Trace Event format so runs can be inspected in Perfetto or Chrome DevTools. */
export async function writeTraceFile({ path, spans }: WriteTraceFileInput): Promise<void> {
  const originNs = readOriginNs(spans);
  const traceEvents = spans.map((span) => buildChromeEvent({ originNs, span }));
  const payload = `${JSON.stringify({ traceEvents }, null, JSON_INDENT)}\n`;
  const folder = dirname(path);

  await mkdir(folder, { recursive: true });
  await writeFile(path, payload, 'utf-8');
}
