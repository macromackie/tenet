/** Running the real worker on one request, served from recordings with the network unreachable. */
import type { Request } from '../../protocol/index.mts';
import { type CheckedRun, readDone } from './read-done.mts';
import { DEAD } from './replay-fixture.mts';
import { runWorkerProcess } from './run-worker-process.mts';

/** Input of `replayRequest`. `replay` is the recordings file the worker serves every agent turn from. */
export type ReplayRequestInput = { readonly replay: string; readonly request: Request };

/** The events and the `done` of the worker on the request, with every proxy and the model endpoint pointed nowhere. */
export async function replayRequest({ replay, request }: ReplayRequestInput): Promise<CheckedRun> {
  const line = JSON.stringify(request);
  const env = { HTTPS_PROXY: DEAD, HTTP_PROXY: DEAD, OPENROUTER_BASE_URL: `${DEAD}/api/v1`, TENET_REPLAY: replay };
  const run = await runWorkerProcess({ close: 'at-exit', env, input: `${line}\n`, shouldSwap: false });

  return readDone({ run });
}
