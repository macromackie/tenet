/** Running one async operation inside an Effect `Tracer` span linked to the current async parent span. */
import { Effect, Option } from 'effect';
import { TRACE_STORAGE } from './trace-storage.mts';
import type { ActiveTrace, StageName, TraceAttributes } from './types.mts';

/** Input of `runTraced`. */
type RunTracedInput<Output> = Readonly<{
  attributes?: TraceAttributes;
  name: StageName;
  run: () => Promise<Output>;
}>;

type SpanOptions = Readonly<{
  attributes?: TraceAttributes;
  parent?: ActiveTrace['parent'] extends Option.Option<infer Span> ? Span : never;
}>;

type BuildSpanOptionsInput = Readonly<{
  active: ActiveTrace;
  attributes: Option.Option<TraceAttributes>;
}>;

type WrapSpanInput<Output, Failure> = Readonly<{
  body: Effect.Effect<Output, Failure>;
  options: SpanOptions;
}>;

type StageWrapper = <Output, Failure>(input: WrapSpanInput<Output, Failure>) => Effect.Effect<Output, Failure>;

function buildSpanOptions({ active, attributes }: BuildSpanOptionsInput): SpanOptions {
  if (Option.isSome(active.parent) && Option.isSome(attributes)) {
    return { attributes: attributes.value, parent: active.parent.value };
  }

  if (Option.isSome(active.parent)) {
    return { parent: active.parent.value };
  }

  if (Option.isSome(attributes)) {
    return { attributes: attributes.value };
  }

  return {};
}

function wrapCases<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'cases', options);
}

function wrapCheck<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'check', options);
}

function wrapDraft<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'draft', options);
}

function wrapExamReading<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'exam_reading', options);
}

function wrapExamScript<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'exam_script', options);
}

function wrapFind<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'find', options);
}

function wrapFix<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'fix', options);
}

function wrapJudge<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'judge', options);
}

function wrapModel<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'model', options);
}

function wrapSandbox<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'sandbox', options);
}

function wrapSharpen<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'sharpen', options);
}

function wrapSurvey<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'survey', options);
}

function wrapValidate<Output, Failure>({ body, options }: WrapSpanInput<Output, Failure>): Effect.Effect<Output, Failure> {
  return Effect.withSpan(body, 'validate', options);
}

const STAGE_WRAPPERS = {
  cases: wrapCases,
  check: wrapCheck,
  draft: wrapDraft,
  exam_reading: wrapExamReading,
  exam_script: wrapExamScript,
  find: wrapFind,
  fix: wrapFix,
  judge: wrapJudge,
  model: wrapModel,
  sandbox: wrapSandbox,
  sharpen: wrapSharpen,
  survey: wrapSurvey,
  validate: wrapValidate,
} as const satisfies Readonly<Record<StageName, StageWrapper>>;

/**
 * Executes `run` inside an Effect `withSpan` using the active job `Tracer`, propagating the new child span across
 * nested `async`/`await` calls via `TRACE_STORAGE`. When no trace collector is active, executes `run` directly.
 */
export async function runTraced<Output>({ attributes, name, run }: RunTracedInput<Output>): Promise<Output> {
  const active = TRACE_STORAGE.getStore();

  if (active === undefined) {
    return await run();
  }

  const attributesOption = Option.fromUndefinedOr(attributes);
  const options = buildSpanOptions({ active, attributes: attributesOption });

  const body = Effect.flatMap(Effect.currentSpan, (span) => {
    const childTrace: ActiveTrace = { parent: Option.some(span), tracer: active.tracer };

    return Effect.promise(async () => await TRACE_STORAGE.run(childTrace, run));
  });

  const wrap = STAGE_WRAPPERS[name];
  const spanned = wrap({ body, options });
  const traced = Effect.withTracer(spanned, active.tracer);

  return await Effect.runPromise(traced);
}
