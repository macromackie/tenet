export type Node = { readonly value: string; readonly next: Node | undefined };

export function label(count: number): string {
  const text = count === 0 ? 'none' : count === 1 ? 'one' : 'many';

  return text;
}

export function last(start: Node): string {
  let cursor = start;

  while (cursor.next !== undefined) {
    cursor = cursor.next;
  }

  return cursor.value;
}
