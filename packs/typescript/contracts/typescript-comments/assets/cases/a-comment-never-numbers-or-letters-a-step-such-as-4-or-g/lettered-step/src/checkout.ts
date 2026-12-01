export function checkout(total: number): string {
  if (total <= 0) {
    return 'empty';
  }

  /* (b) Charge the card. */
  return 'charged';
}
