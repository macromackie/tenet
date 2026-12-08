/** A tool call that cannot be carried out. The runtime returns its message to the model as a tool error. */
import { Data } from 'effect';

/** A tool failure, with a message that says what is wrong. */
export class ToolError extends Data.TaggedError('ToolError')<{ readonly message: string }> {}
