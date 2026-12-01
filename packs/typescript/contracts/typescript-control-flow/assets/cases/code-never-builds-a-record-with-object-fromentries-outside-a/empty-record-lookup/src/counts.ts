export function count(words: readonly string[]): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const word of words) {
    counts[word] = (counts[word] ?? 0) + 1;
  }

  return counts;
}
