/** An `ask` request on a test project. */
import type { Payloads, Request } from '../../../protocol/index.mts';
import { type BuildCommonInput, buildCommon } from './build-request.mts';

/** Builds an `ask` request. */
export function buildAskRequest(input: BuildCommonInput<Payloads['ask']>): Request<'ask'> {
  const common = buildCommon(input);

  return { ...common, job: 'ask', payload: input.payload };
}
