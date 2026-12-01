export type Counter = { readonly increment: () => number; readonly read: () => number };

export function createCounter(): Counter {
  let count = 0;

  return {
    increment: () => {
      count += 1;

      return count;
    },
    read: () => count,
  };
}

export class LimitError extends Error {}
