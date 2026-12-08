/** Live OpenRouter requests send `reasoning: { effort: 'none' }` only when the endpoint lists optional reasoning with `none`. */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { Option, Schema } from 'effect';
import { buildJob, type FakeTurn, makeTempFolder, type PlanTurnInput, runJobs, startFakeProvider, TEST_PRICES } from './support/index.mts';

const MODELS = ['vendor/optional-none', 'vendor/mandatory', 'vendor/plain'] as const;

const REASONING_BY_MODEL = {
  'vendor/mandatory': { default_enabled: true, mandatory: true, supported_efforts: ['high', 'low'] },
  'vendor/optional-none': { default_enabled: true, mandatory: false, supported_efforts: ['high', 'none'] },
  'vendor/plain': null,
} as const;

const OtherFields = Schema.Record(Schema.String, Schema.Unknown);
const OptionalReasoningField = Schema.OptionFromOptionalKey(Schema.Unknown);
const ReasoningStruct = Schema.Struct({ reasoning: OptionalReasoningField });
const RequestBody = Schema.StructWithRest(ReasoningStruct, [OtherFields]);
const RequestBodyJson = Schema.fromJsonString(RequestBody);
const decodeBody = Schema.decodeUnknownOption(RequestBodyJson, { onExcessProperty: 'error' });

/** Input of `captureReasoning`. */
type CaptureReasoningInput = { readonly model: (typeof MODELS)[number] };

/** Input of `runSingleTurn`. */
type RunSingleTurnInput = { readonly baseUrl: string; readonly model: (typeof MODELS)[number]; readonly stateDirectory: string };

/** Runs one live job against the local fake provider. */
async function runSingleTurn({ baseUrl, model, stateDirectory }: RunSingleTurnInput): Promise<void> {
  const job = buildJob({ model });
  const key = Option.some('test-key');
  const record = Option.none();
  const replay = Option.none();

  await runJobs({ baseUrl, budgetUsd: 1, jobs: [job], key, record, replay, stateDirectory });
}

/** Runs one live turn against the local fake provider and returns the `reasoning` field sent over HTTP, if any. */
async function captureReasoning({ model }: CaptureReasoningInput): Promise<Option.Option<unknown>> {
  const bodies: string[] = [];

  function planTurn({ body }: PlanTurnInput): FakeTurn {
    bodies.push(body);

    return { text: 'done' };
  }

  const fake = await startFakeProvider({
    models: MODELS,
    planTurn,
    prices: TEST_PRICES,
    reasoningByModel: REASONING_BY_MODEL,
    turns: [{ text: 'done' }],
  });

  const stateDirectory = await makeTempFolder();

  try {
    await runSingleTurn({ baseUrl: fake.baseUrl, model, stateDirectory });
  } finally {
    await fake.close();
  }

  const firstBody = Option.fromUndefinedOr(bodies[0]);
  const parsed = Option.flatMap(firstBody, (raw) => decodeBody(raw));

  return Option.flatMap(parsed, (body) => body.reasoning);
}

async function checkWireReasoningPayload(): Promise<void> {
  const optional = await captureReasoning({ model: 'vendor/optional-none' });
  const mandatory = await captureReasoning({ model: 'vendor/mandatory' });
  const plain = await captureReasoning({ model: 'vendor/plain' });

  const actual = {
    mandatory: Option.getOrUndefined(mandatory),
    optional: Option.getOrUndefined(optional),
    plain: Option.getOrUndefined(plain),
  };

  assert.deepEqual(actual, { mandatory: undefined, optional: { effort: 'none' }, plain: undefined });
}

void describe('live model reasoning metadata', () => {
  void it('sends reasoning effort none only when the endpoint lists non-mandatory reasoning supporting none', async () => await checkWireReasoningPayload());
});
