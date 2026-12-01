const note = 'var is not used; null is a value';
const variable = 'let';

export function scan(items: readonly string[], table: Record<string, number>): number {
  let count = 0;

  for (let item of items) {
    count += item.length;
  }

  for (let key in table) {
    count += table[key] ?? 0;
  }

  let [first, second] = [note.length, variable.length];

  return count + first + second;
}
