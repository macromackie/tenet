export function readFirst<Item>(items: readonly Item[]): Item | undefined {
  return items[0];
}

export const point = { x: 1 };
export const horizontal = point.x;
