export function checkout(total: number): string {
  // 1. Reject an empty cart.
  if (total <= 0) {
    return 'empty';
  }

  // 2) Charge the card.
  return 'charged';
}
