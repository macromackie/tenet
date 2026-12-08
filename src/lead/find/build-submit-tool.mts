import { Data, Result, Schema } from 'effect';
import type { Tool } from '../../protocol/index.mts';

/** Input of `buildSubmitTool`. */
type BuildSubmitToolInput<Value> = {
  readonly description: string;
  readonly name: string;
  readonly schema: Schema.Codec<Value, unknown>;
};

/** A submission that does not match its schema. The agent runtime returns `message` to the model as a tool error. */
class SubmissionRefused extends Data.TaggedError('SubmissionRefused')<{ readonly message: string }> {}

/**
 * Builds the tool that ends an agent job. Its parameters are the JSON Schema of `schema` with excess properties
 * refused. A call whose arguments do not decode throws `SubmissionRefused`, which the runtime returns to the model.
 */
export function buildSubmitTool<Value>({ description, name, schema }: BuildSubmitToolInput<Value>): Tool {
  const document = Schema.toJsonSchemaDocument(schema, { onExcessProperty: 'error' });
  const decode = Schema.decodeUnknownResult(schema, { onExcessProperty: 'error' });
  const parameters = { ...document.schema, $defs: document.definitions };

  async function execute(input: { readonly arguments: unknown }): Promise<unknown> {
    const decoded = decode(input.arguments);

    if (Result.isFailure(decoded)) {
      throw new SubmissionRefused({ message: `the submission does not match its schema: ${decoded.failure.message}` });
    }

    return await Promise.resolve(decoded.success);
  }

  return { description, execute, name, parameters };
}
