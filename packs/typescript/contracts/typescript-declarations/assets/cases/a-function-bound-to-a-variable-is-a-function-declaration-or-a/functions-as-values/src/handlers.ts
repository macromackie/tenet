export const result = [1, 2, 3].map((value) => value + 1);
export const table = { run: () => 1, stop: () => 2 };
export const queue = [() => 1, () => 2];
export const answer = (() => 42)();

export function register(name: string): () => string {
  const label = name.trim();

  return () => label;
}
