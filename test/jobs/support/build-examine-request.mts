/** An `examine` request on a test project. */
import type { Payloads, Request } from 'tenet/protocol';
import { type BuildCommonInput, buildCommon } from './build-request.mts';

/** Builds an `examine` request. */
export function buildExamineRequest(input: BuildCommonInput<Payloads['examine']>): Request<'examine'> {
  const common = buildCommon(input);

  return { ...common, job: 'examine', payload: input.payload };
}
