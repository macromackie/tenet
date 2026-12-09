/** Tests for Effect `Tracer`-backed span collection, stage rollups, and Chrome trace export. */
import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { Data, Duration, Effect, Result, Schema } from 'effect';
import { createTraceCollector, runTraced, writeTraceFile } from 'tenet/jobs';

class BoomError extends Data.TaggedError('BoomError')<{ readonly message: string }> {}

const SLEEP_MS = 10;

const TraceArgs = Schema.Struct({
  error: Schema.Boolean,
  finished: Schema.Boolean,
  span_id: Schema.String,
  trace_id: Schema.String,
});

const TraceEvent = Schema.Struct({
  args: TraceArgs,
  cat: Schema.String,
  dur: Schema.Int,
  name: Schema.String,
  ph: Schema.String,
  pid: Schema.Int,
  tid: Schema.String,
  ts: Schema.Int,
});

const TraceEvents = Schema.Array(TraceEvent);
const TraceFile = Schema.Struct({ traceEvents: TraceEvents });
const decodeTraceFile = Schema.decodeUnknownResult(TraceFile, { onExcessProperty: 'error' });

async function pauseBriefly(): Promise<void> {
  const delay = Duration.millis(SLEEP_MS);
  const pause = Effect.sleep(delay);

  await Effect.runPromise(pause);
}

async function runModelSpan(item: string): Promise<void> {
  await runTraced({ attributes: { item }, name: 'model', run: pauseBriefly });
}

async function runConcurrentModels(): Promise<void> {
  const items = ['a', 'b'];
  const work = Effect.forEach(items, (item) => Effect.promise(async () => await runModelSpan(item)), { concurrency: 2, discard: true });

  await Effect.runPromise(work);
}

async function runTracedDraft(): Promise<void> {
  await runTraced({ attributes: { piece: 'src/core.ts' }, name: 'draft', run: runConcurrentModels });
}

async function checkParentChildSpans(): Promise<void> {
  const collector = createTraceCollector();

  await collector.run({ run: runTracedDraft });

  const spans = collector.readSpans();
  const draft = spans.find((span) => span.name === 'draft');
  const models = spans.filter((span) => span.name === 'model');

  assert.ok(draft !== undefined);
  assert.equal(models.length, 2);

  for (const modelSpan of models) {
    assert.equal(modelSpan.parentSpanId === draft.spanId && modelSpan.traceId === draft.traceId, true);
  }
}

async function checkStageRollup(): Promise<void> {
  const collector = createTraceCollector();

  await collector.run({ run: runTracedDraft });

  const stages = collector.summarizeStages();
  const draftStage = stages.find((stage) => stage.stage === 'draft');
  const modelStage = stages.find((stage) => stage.stage === 'model');

  assert.ok(draftStage !== undefined && modelStage !== undefined);
  assert.equal(draftStage.calls, 1);
  assert.equal(modelStage.calls, 2);
}

async function failSandbox(): Promise<void> {
  await Promise.resolve();

  throw new BoomError({ message: 'boom' });
}

async function runFailingSandbox(): Promise<void> {
  await runTraced({ name: 'sandbox', run: failSandbox });
}

async function verifyTraceFile(tracePath: string): Promise<void> {
  const raw = await readFile(tracePath, 'utf-8');
  const parsed: unknown = JSON.parse(raw);
  const decoded = decodeTraceFile(parsed);
  const isDecoded = Result.isSuccess(decoded);

  assert.equal(isDecoded, true);

  if (Result.isSuccess(decoded)) {
    const [event] = decoded.success.traceEvents;

    assert.equal(event?.name === 'sandbox' && event.ph === 'X' && event.args.error, true);
  }
}

async function verifySandboxFailureTrace(folder: string): Promise<void> {
  const collector = createTraceCollector();
  const running = collector.run({ run: runFailingSandbox });

  await assert.rejects(running, /boom/v);

  const [stage] = collector.summarizeStages();

  assert.equal(stage?.stage === 'sandbox' && stage.errors === 1, true);

  const tracePath = join(folder, 'trace.json');
  const spans = collector.readSpans();

  await writeTraceFile({ path: tracePath, spans });
  await verifyTraceFile(tracePath);
}

async function checkErrorAndChromeTrace(): Promise<void> {
  const rootTmp = tmpdir();
  const prefix = join(rootTmp, 'tenet-trace-');
  const folder = await mkdtemp(prefix);

  try {
    await verifySandboxFailureTrace(folder);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}

async function resolveZero(): Promise<number> {
  return await Promise.resolve(0);
}

function readShadowAttrs(count: number): Readonly<{ candidates: number; skip_reason: string; skipped: boolean }> {
  return { candidates: count, skip_reason: 'not a function', skipped: true };
}

async function runTracedShadow(): Promise<void> {
  await runTraced({
    attributes: { contract: 'demo' },
    name: 'shadow',
    readAttributes: readShadowAttrs,
    run: resolveZero,
  });
}

async function checkShadowStageAndAnnotate(): Promise<void> {
  const collector = createTraceCollector();

  await collector.run({ run: runTracedShadow });

  const [span] = collector.readSpans();

  assert.ok(span !== undefined);

  const contract = span.attributes.get('contract');
  const skipReason = span.attributes.get('skip_reason');
  const skipped = span.attributes.get('skipped');

  assert.deepEqual([span.name, contract, skipReason, skipped], ['shadow', 'demo', 'not a function', true]);
}

void describe('jobs trace collector', () => {
  void it('links parent-child Effect spans across async boundaries and concurrent fibers', async () => await checkParentChildSpans());
  void it('rolls up stage counts across nested spans', async () => await checkStageRollup());
  void it('records error counts and writes Chrome Trace JSON via writeTraceFile', async () => await checkErrorAndChromeTrace());
  void it('supports shadow spans and post-run span annotation', async () => await checkShadowStageAndAnnotate());
});
