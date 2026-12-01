/** The submit tool of the second reader. */

import { Result } from 'effect';
import type { Clause, Tool } from '../protocol/index.mts';
import { buildRejection } from './tool-refused.mts';
import { decodeVerdictSubmission, VERDICT_PARAMETERS, VERDICT_TOOL } from './verdict-submission.mts';

/** Input of `buildVerdictSubmit`. */
type BuildVerdictSubmitInput = { readonly clause: Clause };

type ExecuteInput = { readonly arguments: unknown };

/** The sources whose clause wins by definition, so the code can never be the one that is right. */
const BINDING_SOURCES: ReadonlySet<Clause['source']['type']> = new Set(['pack', 'stated']);

/**
 * Builds the `submit_verdict` tool. Its call is refused when the arguments do not decode, when `why` is blank, or
 * when it answers `intended` for a stated or pack clause, which wins by definition.
 */
export function buildVerdictSubmit({ clause }: BuildVerdictSubmitInput): Tool {
  const binding = BINDING_SOURCES.has(clause.source.type);

  async function execute({ arguments: toolArguments }: ExecuteInput): Promise<unknown> {
    const decoded = decodeVerdictSubmission(toolArguments);

    if (Result.isFailure(decoded)) {
      throw buildRejection({ problems: [decoded.failure.message], tool: VERDICT_TOOL });
    }

    const { verdict, why } = decoded.success;

    if (why.trim() === '') {
      throw buildRejection({ problems: ['why is blank; name the evidence that decided the verdict'], tool: VERDICT_TOOL });
    }

    if (binding && verdict === 'intended') {
      const problem = `this clause is ${clause.source.type}, so it wins by definition and cannot be the wrong side; answer bug if the evidence shows a real violation, and unclear otherwise`;

      throw buildRejection({ problems: [problem], tool: VERDICT_TOOL });
    }

    return await Promise.resolve(`accepted the verdict ${verdict}`);
  }

  return {
    description: 'Submit your verdict on this candidate bug. A refused call says what to fix.',
    execute,
    name: VERDICT_TOOL,
    parameters: VERDICT_PARAMETERS,
  };
}
