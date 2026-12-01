export function tally(words: readonly string[], counts: Record<string, number>): void {
  for (const word of words) {
    counts[word] = (counts[word] ?? 0) + 1;
  }
}
