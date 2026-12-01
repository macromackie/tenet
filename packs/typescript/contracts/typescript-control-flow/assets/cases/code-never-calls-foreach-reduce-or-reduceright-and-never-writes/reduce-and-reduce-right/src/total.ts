export function total(rows: readonly number[], words: readonly string[]): string {
  const sum = rows.reduce((left, right) => left + right, 0);
  const text = words?.reduceRight((left, word) => `${left}${word}`, '');

  return `${sum}${text}`;
}
