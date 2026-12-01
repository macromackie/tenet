export type Limits = { readonly retries: number };

export const DOUBLED = [1, 2, 3].map((value) => value * 2);
export const KEYS = Object.keys({ a: 1, b: 2 });
export const LIMITS = { retries: 3 } as const satisfies Limits;

export function defaults(): { retries: number } {
  const local = { retries: 3 };

  return local;
}
