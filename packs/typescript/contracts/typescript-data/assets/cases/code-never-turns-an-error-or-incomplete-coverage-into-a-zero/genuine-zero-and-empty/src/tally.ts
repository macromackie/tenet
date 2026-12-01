export function tally(words: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();

  for (const word of words) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }

  return counts;
}

export function lines(text: string): string[] {
  if (text === '') {
    return [];
  }

  return text.split('\n');
}

export function read(text: string): unknown {
  return JSON.parse(text);
}
