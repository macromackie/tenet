/** The defect of a fix loop that asks for a keeper no contract of the run has. */
import { Data } from 'effect';

/** No keeper was assigned for the named contract. Every contract of the run has one, so this is a bug. */
export class KeeperMissing extends Data.TaggedError('KeeperMissing')<{ readonly contract: string; readonly message: string }> {}
