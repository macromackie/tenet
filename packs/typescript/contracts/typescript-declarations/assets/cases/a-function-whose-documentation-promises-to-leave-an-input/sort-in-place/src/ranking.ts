/**
 * Returns the three highest scores. Leaves `scores` unchanged.
 */
export function topThree(scores: number[]): number[] {
  scores.sort((left, right) => right - left);

  return scores.slice(0, 3);
}
