export function priceOf(isReady: boolean, total: number): number {
  return isReady && total || 0;
}
