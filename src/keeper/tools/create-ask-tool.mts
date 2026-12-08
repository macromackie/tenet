/** The keeper's `ask` tool: asks another contract's keeper a question. */
import { Option, Schema } from 'effect';
import { ToolError } from '../../agent/index.mts';
import type { Answer, AgentFailure, Tool } from '../../protocol/index.mts';

const AskArguments = Schema.Struct({ contract: Schema.String, question: Schema.String });

const decodeArguments = Schema.decodeUnknownOption(AskArguments, { onExcessProperty: 'error' });

/** Asks the keeper of `contract` and returns its answer. The answering keeper has no `ask` of its own. */
export type QueryKeeper = (input: { readonly contract: string; readonly question: string }) => Promise<Answer | AgentFailure>;

/** Input of `createAskTool`. */
type CreateAskToolInput = { readonly neighbors: readonly string[]; readonly queryKeeper: QueryKeeper };

/** Creates the `ask` tool. Only the named neighbors can be asked. */
export function createAskTool({ neighbors, queryKeeper }: CreateAskToolInput): Tool {
  const parameters = {
    additionalProperties: false,
    properties: {
      contract: { description: 'The contract whose keeper you ask.', enum: neighbors, type: 'string' },
      question: { description: 'One question that stands on its own.', type: 'string' },
    },
    required: ['contract', 'question'],
    type: 'object',
  };

  async function execute(input: { readonly arguments: unknown }): Promise<unknown> {
    const call = decodeArguments(input.arguments);

    if (Option.isNone(call) || !neighbors.includes(call.value.contract)) {
      throw new ToolError({ message: 'ask one of the listed contracts' });
    }

    return await queryKeeper(call.value);
  }

  return { description: "Asks another contract's keeper a question instead of reading its source.", execute, name: 'ask', parameters };
}
