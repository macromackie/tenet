/** Running an in-process job on one request, served from recordings with the network unreachable. */
import { env } from 'node:process';
import { Option } from 'effect';
import { type EngineEnvironment, runInProcessJob } from 'tenet/engine';
import type { Event, Request } from 'tenet/protocol';
import { type CheckedRun, readDone } from './read-done.mts';
import { DEAD } from './replay-fixture.mts';

/** Input of `replayRequest`. `replay` is the recordings folder the agent serves every turn from. */
type ReplayRequestInput = { readonly replay: string; readonly request: Request };

const ISOLATED_ENV_KEYS = ['HTTPS_PROXY', 'HTTP_PROXY', 'OPENROUTER_API_KEY', 'OPENROUTER_BASE_URL'] as const;

type IsolatedEnvKey = (typeof ISOLATED_ENV_KEYS)[number];
type SetEnvInput = { readonly key: IsolatedEnvKey; readonly value: Option.Option<string> };
type EnvSnapshot = ReadonlyMap<IsolatedEnvKey, Option.Option<string>>;

function setEnv({ key, value }: SetEnvInput): void {
  if (Option.isNone(value)) {
    Reflect.deleteProperty(env, key);

    return;
  }

  Reflect.set(env, key, value.value);
}

function captureIsolatedEnv(): EnvSnapshot {
  const entries = ISOLATED_ENV_KEYS.map((key) => [key, Option.fromUndefinedOr(env[key])] as const);

  return new Map(entries);
}

function restoreIsolatedEnv(previous: EnvSnapshot): void {
  for (const [key, value] of previous) {
    setEnv({ key, value });
  }
}

function applyDeadNetworkEnv(): void {
  const deadProxy = Option.some(DEAD);
  const noKey = Option.none<string>();
  const deadApi = Option.some(`${DEAD}/api/v1`);

  setEnv({ key: 'HTTPS_PROXY', value: deadProxy });
  setEnv({ key: 'HTTP_PROXY', value: deadProxy });
  setEnv({ key: 'OPENROUTER_API_KEY', value: noKey });
  setEnv({ key: 'OPENROUTER_BASE_URL', value: deadApi });
}

/** The events and the `done` of running the request in-process, with every proxy and the model endpoint pointed nowhere. */
export async function replayRequest({ replay, request }: ReplayRequestInput): Promise<CheckedRun> {
  const previous = captureIsolatedEnv();
  const events: Event[] = [];
  const controller = new AbortController();
  const environment: EngineEnvironment = { hasModelKey: false, isAttended: false, models: {}, replay, today: '2026-01-01' };

  function emit(event: Event): void {
    events.push(event);
  }

  try {
    applyDeadNetworkEnv();

    await runInProcessJob({ allowModel: true, emit, environment, request, signal: controller.signal });
  } finally {
    restoreIsolatedEnv(previous);
  }

  return readDone({ events });
}
