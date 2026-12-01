export function findIndex(values: number[], target: number): number {
  // Sort ascending: the binary search below only works on ordered input.
  const sorted = values.toSorted((left, right) => left - right);
  let low = 0;
  let high = sorted.length - 1;

  while (low <= high) {
    const middle = Math.floor((low + high) / 2);

    if (sorted[middle] === target) {
      return middle;
    }

    low = sorted[middle] < target ? middle + 1 : low;
    high = sorted[middle] < target ? high : middle - 1;
  }

  return -1;
}
