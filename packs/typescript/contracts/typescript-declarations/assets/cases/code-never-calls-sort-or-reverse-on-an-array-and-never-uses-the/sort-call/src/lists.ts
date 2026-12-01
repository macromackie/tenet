export function ranked(scores: number[]): number[] {
  return scores.sort((left, right) => right - left);
}
