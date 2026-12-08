/** The dollar cost of one model turn. */
import { calculateCost, type AssistantMessage, type Model } from '@earendil-works/pi-ai';
import { Option } from 'effect';

/** Input of `readTurnCost`. */
type ReadTurnCostInput = {
  readonly message: AssistantMessage;
  readonly model: Model<string>;
  readonly reported: Option.Option<number>;
};

/**
 * Reads what a turn cost: the provider's reported dollars, or the model's listed price for the turn's tokens when the
 * provider reported none.
 */
export function readTurnCost({ message, model, reported }: ReadTurnCostInput): number {
  if (Option.isSome(reported)) {
    return reported.value;
  }

  const listed = calculateCost(model, message.usage);

  return listed.total;
}
