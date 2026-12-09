/** Running one async operation inside an Effect `Tracer` span linked to the current async parent span. */
import { Effect, Option } from 'effect';
import { TRACE_STORAGE } from './trace-storage.mts';
import type { ActiveTrace, StageName, TraceAttributes } from './types.mts';

/** Input of `runTraced`. */
type RunTracedInput<Output> = Readonly<{
  attributes?: TraceAttributes;
  name: StageName;
  readAttributes?: (output: Output) => TraceAttributes;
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

/**
 * Executes `run` inside an Effect `withSpan` using the active job `Tracer`, propagating the new child span across
 * nested `async`/`await` calls via `TRACE_STORAGE`. When `readAttributes` is provided, attaches derived post-run
 * attributes to the active span before it closes. When no trace collector is active, executes `run` directly.
 */
export async function runTraced<Output>({ attributes, name, readAttributes, run }: RunTracedInput<Output>): Promise<Output> {
  const active = TRACE_STORAGE.getStore();

  if (active === undefined) {
    return await run();
  }

  const attributesOption = Option.fromUndefinedOr(attributes);
  const options = buildSpanOptions({ active, attributes: attributesOption });

  const body = Effect.flatMap(Effect.currentSpan, (span) => {
    const childTrace: ActiveTrace = { parent: Option.some(span), tracer: active.tracer };

    return Effect.promise(async () => {
      const output = await TRACE_STORAGE.run(childTrace, run);

      if (readAttributes !== undefined) {
        const extra = readAttributes(output);

        for (const [key, value] of Object.entries(extra)) {
          span.attribute(key, value);
        }
      }

      return output;
    });
  });

  // ast-grep-ignore: literal-effect-span-names-typescript -- StageName is a closed string literal union of canonical stage names.
  const spanned = Effect.withSpan(body, name, options);
  const traced = Effect.withTracer(spanned, active.tracer);

  return await Effect.runPromise(traced);
}
