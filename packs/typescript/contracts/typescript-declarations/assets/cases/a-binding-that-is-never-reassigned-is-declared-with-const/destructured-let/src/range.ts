export function width(range: { readonly low: number; readonly high: number }): number {
  let { low, high } = range;

  return high - low;
}
