import { Array as Arr, Order } from 'effect';

export function rankScores(scores: readonly number[]): readonly number[] {
  return Arr.sort(scores, Order.number);
}
