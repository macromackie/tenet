/** A `check` request on a test project. */
import type { Payloads, Request } from '../../../protocol/index.mts';
import { type BuildCommonInput, buildCommon } from './build-request.mts';

/** Builds a `check` request. */
export function buildCheckRequest(input: BuildCommonInput<Payloads['check']>): Request<'check'> {
  const common = buildCommon(input);

  return { ...common, job: 'check', payload: input.payload };
}
