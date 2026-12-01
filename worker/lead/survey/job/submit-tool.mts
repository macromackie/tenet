/** The submit tool of one lead job, which keeps every submission the lead accepts. */

import { Option } from 'effect';
import type { Tool } from '../../../protocol/index.mts';

/** What the submit tool tells the model when its submission is accepted. */
const ACCEPTED = 'accepted';

/** The name of the submit tool of every lead job. */
const SUBMIT_NAME = 'submit';

/** Input of the function that checks a submission. */
export type AcceptInput = { readonly value: unknown };

/**
 * Input of the submit tool. `accept` decodes and checks the submitted arguments and throws `SubmissionRejected` with
 * a message the model can act on. `parameters` is the JSON Schema of the tool.
 */
export type SubmitToolInput<Value> = {
  readonly accept: (input: AcceptInput) => Value;
  readonly description: string;
  readonly parameters: Readonly<Record<string, unknown>>;
};

type ExecuteInput = { readonly arguments: unknown };

/** A rejected submission reaches the model as a tool error, and the job goes on. An accepted one ends the job. */
export class SubmitTool<Value> {
  readonly #tool: Tool;
  readonly #accepted: Value[] = [];

  constructor({ accept, description, parameters }: SubmitToolInput<Value>) {
    const accepted = this.#accepted;

    async function execute({ arguments: value }: ExecuteInput): Promise<string> {
      const taken = accept({ value });

      accepted.push(taken);

      return await Promise.resolve(ACCEPTED);
    }

    this.#tool = { description, execute, name: SUBMIT_NAME, parameters };
  }

  /** The tool the agent runtime offers the model. */
  get tool(): Tool {
    return this.#tool;
  }

  /** The last accepted submission, or none. */
  readLast(): Option.Option<Value> {
    const last = this.#accepted.at(-1);

    return Option.fromUndefinedOr(last);
  }
}
