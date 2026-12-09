/** Building a `protocol` failure for a worker event that broke a protocol rule. */
import type { Failure } from '../../report/index.mts';
import { REPORT_BUG } from './constants.mts';

/** Input of `buildProtocolFailure`. */
type BuildProtocolFailureInput = Readonly<{ message: string }>;

/** Builds a `protocol` failure for a worker event that broke a protocol rule. */
export function buildProtocolFailure({ message }: BuildProtocolFailureInput): Failure {
  return { code: 'protocol', help: REPORT_BUG, message };
}
