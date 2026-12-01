export function priceOf(isReady: boolean, total: number): number {
  if (isReady) {
    return total;
  }

  return 0;
}

const LABELS: Record<string, string> = { open: 'Open', paid: 'Paid' };

export function labelOf(status: string): string {
  return LABELS[status] ?? 'Unknown';
}
