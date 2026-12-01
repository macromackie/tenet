export function rows(values: readonly number[], log: (rows: number[]) => void): () => number[] {
  log(values.map((value) => value + 1));

  const next = values
    .map((value) => value * 2)
    .filter((value) => value > 2);

  return () => next.concat(values.map((value) => value - 1));
}
