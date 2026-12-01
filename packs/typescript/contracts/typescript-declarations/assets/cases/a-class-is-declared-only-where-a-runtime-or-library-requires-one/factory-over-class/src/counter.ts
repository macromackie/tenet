export type Counter = { readonly increment: () => number; readonly read: () => number };

export function createCounter(): Counter {
  const state = { count: 0 };

  function increment(): number {
    state.count += 1;

    return state.count;
  }

  return { increment, read: () => state.count };
}

export class CounterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CounterError';
  }
}
